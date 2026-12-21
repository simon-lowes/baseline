/**
 * Paginated Database Fetch Helpers
 *
 * PostgREST enforces a default max_rows cap of 1,000 rows per request.
 * These helpers transparently paginate using deterministic ordering and
 * offset/limit ranges (`offset` -> `offset + pageSize - 1`) so exports,
 * pre-deletion backups, and analytics never silently truncate at 1,000 rows.
 */

import type { DbPort, DbResult, OrderByOption, SelectOptions } from '@/ports/DbPort';
import type { PainEntry } from '@/types/pain-entry';

export const DEFAULT_PAGE_SIZE = 1000;
const MAX_PAGES = 1000; // Defensive cap (1,000,000 rows at default page size)

export interface FetchAllRowsOptions {
  columns?: SelectOptions['columns'];
  where?: SelectOptions['where'];
  orderBy?: OrderByOption | OrderByOption[];
  pageSize?: number;
}

/**
 * Fetch every matching row from `table` across multiple `PAGE_SIZE` pages.
 * Stops once a page returns fewer rows than `pageSize`.
 * If any page fails, returns `{ data: null, error }` instead of silently
 * returning truncated results.
 */
export async function fetchAllRows<T>(
  dbClient: Pick<DbPort, 'select'>,
  table: string,
  options: FetchAllRowsOptions = {}
): Promise<DbResult<T[]>> {
  const pageSize = Math.max(1, Math.floor(options.pageSize ?? DEFAULT_PAGE_SIZE));
  const allRows: T[] = [];
  let offset = 0;

  for (let page = 0; page < MAX_PAGES; page++) {
    const { data, error } = await dbClient.select<T>(table, {
      columns: options.columns,
      where: options.where,
      orderBy: options.orderBy,
      limit: pageSize,
      offset,
    });

    if (error) {
      return { data: null, error };
    }

    const pageRows = data ?? [];
    allRows.push(...pageRows);

    if (pageRows.length < pageSize) {
      break;
    }

    offset += pageRows.length;
  }

  return { data: allRows, error: null };
}

export interface FetchAllTrackerEntriesOptions {
  trackerId?: string;
  pageSize?: number;
}

/**
 * Fetch all `tracker_entries` (optionally scoped to one tracker) using
 * deterministic ordering (`timestamp DESC, id DESC`) across pages of 1,000 rows.
 * Deduplicates by `id` in case a concurrent insert shifts page boundaries.
 */
export async function fetchAllTrackerEntries(
  dbClient: Pick<DbPort, 'select'>,
  options: FetchAllTrackerEntriesOptions = {}
): Promise<DbResult<PainEntry[]>> {
  const result = await fetchAllRows<PainEntry>(dbClient, 'tracker_entries', {
    where: options.trackerId ? { tracker_id: options.trackerId } : undefined,
    orderBy: [
      { column: 'timestamp', ascending: false },
      { column: 'id', ascending: false },
    ],
    pageSize: options.pageSize,
  });

  if (result.error || !result.data) {
    return result;
  }

  const seenIds = new Set<string>();
  const deduped: PainEntry[] = [];
  for (const entry of result.data) {
    if (!seenIds.has(entry.id)) {
      seenIds.add(entry.id);
      deduped.push(entry);
    }
  }

  return { data: deduped, error: null };
}
