/**
 * Unit tests for paginated fetching beyond PostgREST's 1,000-row cap (H-4).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { DbPort, SelectOptions } from '@/ports/DbPort';
import type { PainEntry } from '@/types/pain-entry';
import {
  DEFAULT_PAGE_SIZE,
  fetchAllRows,
  fetchAllTrackerEntries,
} from '@/lib/paginatedFetch';

function makeEntries(count: number, trackerId = 'tracker-1'): PainEntry[] {
  const baseTs = 1_700_000_000_000;
  return Array.from({ length: count }, (_, idx) => ({
    id: `entry-${String(count - idx).padStart(5, '0')}`,
    user_id: 'user-1',
    tracker_id: trackerId,
    timestamp: baseTs - idx * 60_000,
    intensity: (idx % 10) + 1,
    locations: ['lower_back'],
    notes: `Entry ${idx}`,
    triggers: [],
    hashtags: [],
  }));
}

function createPaginatedMockDb<T>(rows: T[]) {
  const calls: Array<{ table: string; options?: SelectOptions }> = [];
  const select = vi.fn(async (table: string, options?: SelectOptions) => {
    calls.push({ table, options });
    const offset = options?.offset ?? 0;
    const limit = options?.limit ?? DEFAULT_PAGE_SIZE;
    return {
      data: rows.slice(offset, offset + limit) as unknown as T[],
      error: null,
    };
  });

  const dbClient: Pick<DbPort, 'select'> = {
    select: select as unknown as DbPort['select'],
  };

  return { dbClient, calls, select };
}

describe('paginatedFetch (H-4)', () => {
  it('fetches 2,500 tracker_entries across 3 pages of 1,000 rows with deterministic ordering', async () => {
    const entries = makeEntries(2500);
    const { dbClient, calls } = createPaginatedMockDb(entries);

    const result = await fetchAllTrackerEntries(dbClient);

    expect(result.error).toBeNull();
    expect(result.data).toHaveLength(2500);
    expect(result.data?.[0].id).toBe(entries[0].id);
    expect(result.data?.[2499].id).toBe(entries[2499].id);

    expect(calls).toHaveLength(3);
    expect(calls[0]).toEqual({
      table: 'tracker_entries',
      options: {
        columns: undefined,
        where: undefined,
        orderBy: [
          { column: 'timestamp', ascending: false },
          { column: 'id', ascending: false },
        ],
        limit: 1000,
        offset: 0,
      },
    });
    expect(calls[1].options?.offset).toBe(1000);
    expect(calls[1].options?.limit).toBe(1000);
    expect(calls[2].options?.offset).toBe(2000);
    expect(calls[2].options?.limit).toBe(1000);
  });

  it('handles exact page-size multiples (1,000 rows) by fetching a terminating empty page', async () => {
    const entries = makeEntries(1000);
    const { dbClient, calls } = createPaginatedMockDb(entries);

    const result = await fetchAllTrackerEntries(dbClient);

    expect(result.error).toBeNull();
    expect(result.data).toHaveLength(1000);
    expect(calls).toHaveLength(2);
    expect(calls[0].options?.offset).toBe(0);
    expect(calls[1].options?.offset).toBe(1000);
  });

  it('handles empty tables in a single query', async () => {
    const { dbClient, calls } = createPaginatedMockDb<PainEntry>([]);

    const result = await fetchAllTrackerEntries(dbClient);

    expect(result.error).toBeNull();
    expect(result.data).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it('scopes queries by trackerId when provided', async () => {
    const entries = makeEntries(1200, 'tracker-42');
    const { dbClient, calls } = createPaginatedMockDb(entries);

    const result = await fetchAllTrackerEntries(dbClient, { trackerId: 'tracker-42' });

    expect(result.error).toBeNull();
    expect(result.data).toHaveLength(1200);
    expect(calls).toHaveLength(2);
    expect(calls[0].options?.where).toEqual({ tracker_id: 'tracker-42' });
    expect(calls[1].options?.where).toEqual({ tracker_id: 'tracker-42' });
  });

  it('returns error instead of silently returning truncated data if a later page fails', async () => {
    const page1 = makeEntries(1000);
    const select = vi
      .fn()
      .mockResolvedValueOnce({ data: page1, error: null })
      .mockResolvedValueOnce({ data: null, error: new Error('Network timeout on page 2') });

    const result = await fetchAllRows<PainEntry>(
      { select: select as unknown as DbPort['select'] },
      'tracker_entries'
    );

    expect(result.data).toBeNull();
    expect(result.error?.message).toBe('Network timeout on page 2');
    expect(select).toHaveBeenCalledTimes(2);
  });

  it('deduplicates rows shifted across page boundaries by concurrent writes', async () => {
    const entries = makeEntries(5);
    const page1 = [entries[0], entries[1], entries[2]];
    // Simulate a concurrent insert pushing entries[2] onto page 2
    const page2 = [entries[2], entries[3], entries[4]];
    const page3: PainEntry[] = [];

    const select = vi
      .fn()
      .mockResolvedValueOnce({ data: page1, error: null })
      .mockResolvedValueOnce({ data: page2, error: null })
      .mockResolvedValueOnce({ data: page3, error: null });

    const result = await fetchAllTrackerEntries(
      { select: select as unknown as DbPort['select'] },
      { pageSize: 3 }
    );

    expect(result.error).toBeNull();
    expect(result.data?.map((e) => e.id)).toEqual(entries.map((e) => e.id));
  });
});

describe('supabaseDb.select multi-column order & range pagination', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.doUnmock('@/adapters/supabase/supabaseClient');
  });

  it('applies multiple .order() clauses and .range(from, to) when paginating', async () => {
    const orderMock = vi.fn();
    const rangeMock = vi.fn();
    const eqMock = vi.fn();

    const queryBuilder = {
      select: vi.fn(),
      eq: eqMock,
      order: orderMock,
      limit: vi.fn(),
      range: rangeMock,
    };

    queryBuilder.select.mockReturnValue(queryBuilder);
    eqMock.mockReturnValue(queryBuilder);
    orderMock.mockReturnValue(queryBuilder);
    rangeMock.mockResolvedValue({ data: [], error: null });

    vi.doMock('@/adapters/supabase/supabaseClient', () => ({
      supabaseClient: {
        from: vi.fn(() => queryBuilder),
      },
    }));

    const { supabaseDb } = await import('@/adapters/supabase/supabaseDb');
    await supabaseDb.select('tracker_entries', {
      where: { tracker_id: 't-1' },
      orderBy: [
        { column: 'timestamp', ascending: false },
        { column: 'id', ascending: false },
      ],
      limit: 1000,
      offset: 2000,
    });

    expect(eqMock).toHaveBeenCalledWith('tracker_id', 't-1');
    expect(orderMock).toHaveBeenNthCalledWith(1, 'timestamp', { ascending: false });
    expect(orderMock).toHaveBeenNthCalledWith(2, 'id', { ascending: false });
    expect(rangeMock).toHaveBeenCalledWith(2000, 2999);
    expect(queryBuilder.limit).not.toHaveBeenCalled();
  });
});

describe('call sites use paginated fetchAllTrackerEntries', () => {
  const ROOT = resolve(__dirname, '..', '..', '..');

  for (const relPath of [
    'src/components/settings/DataExportSection.tsx',
    'src/components/settings/DeleteAccountDialog.tsx',
    'src/components/Dashboard.tsx',
    'src/App.tsx',
  ]) {
    it(`${relPath} uses fetchAllTrackerEntries instead of unpaginated db.select`, () => {
      const content = readFileSync(resolve(ROOT, relPath), 'utf-8');
      expect(content).toContain('fetchAllTrackerEntries');
      expect(content).not.toMatch(/db\.select(?:<[^>]+>)?\(\s*['"]tracker_entries['"]/);
    });
  }
});
