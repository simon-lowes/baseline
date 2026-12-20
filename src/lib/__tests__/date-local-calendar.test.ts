/**
 * Unit tests for local calendar date parsing, PDF report date range formatting,
 * analytics date grouping, and DST boundary safety (M-2).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  formatDateFull,
  formatRelativeDateTime,
  getLocalDateString,
  parseLocalDateString,
} from '@/lib/date-utils';
import { formatReportDateRange } from '@/lib/export/pdf-report';
import { groupHeatmapByWeek } from '@/lib/analytics-utils';
import { generateTimelineData } from '@/lib/interlink-utils';
import type { PainEntry } from '@/types/pain-entry';

describe('local calendar date handling without UTC off-by-one (M-2)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('parseLocalDateString creates local midnight matching the exact YYYY-MM-DD calendar date', () => {
    for (const [dateStr, y, m, d] of [
      ['2025-01-01', 2025, 0, 1],
      ['2024-02-29', 2024, 1, 29],
      ['2025-12-31', 2025, 11, 31],
    ] as const) {
      const parsed = parseLocalDateString(dateStr);
      expect(parsed.getFullYear()).toBe(y);
      expect(parsed.getMonth()).toBe(m);
      expect(parsed.getDate()).toBe(d);
      expect(parsed.getHours()).toBe(0);
      expect(parsed.getMinutes()).toBe(0);
      expect(getLocalDateString(parsed.getTime())).toBe(dateStr);
    }
  });

  it('formatReportDateRange preserves exact calendar dates across year/month boundaries', () => {
    expect(formatReportDateRange('2025-01-01', '2025-01-31')).toBe(
      'January 1, 2025 - January 31, 2025'
    );
    expect(formatReportDateRange('2024-12-31', '2025-01-01')).toBe(
      'December 31, 2024 - January 1, 2025'
    );
  });

  it('formatDateFull with parseLocalDateString formats exact calendar day for drill-down modals', () => {
    // 2025-01-15 is a Wednesday regardless of local timezone offset
    const formatted = formatDateFull(parseLocalDateString('2025-01-15').getTime());
    expect(formatted).toContain('Wednesday');
    expect(formatted).toContain('15');
    expect(formatted).toContain('January');
    expect(formatted).toContain('2025');
  });

  it('groupHeatmapByWeek aligns first week padding using local weekday', () => {
    // 2025-01-15 is a Wednesday (getDay() === 3 -> 3 padding cells: Sun, Mon, Tue)
    const weeks = groupHeatmapByWeek([
      { date: '2025-01-15', count: 2, avgIntensity: 5, level: 2 },
      { date: '2025-01-16', count: 1, avgIntensity: 3, level: 1 },
    ]);

    expect(weeks).toHaveLength(1);
    expect(weeks[0].slice(0, 3).every((d) => d.date === '')).toBe(true);
    expect(weeks[0][3].date).toBe('2025-01-15');
    expect(weeks[0][4].date).toBe('2025-01-16');
  });

  it('generateTimelineData produces exact local date boundaries without UTC shift', () => {
    const entries: PainEntry[] = [
      {
        id: 'e1',
        user_id: 'u1',
        tracker_id: 't1',
        timestamp: new Date(2025, 0, 10, 23, 30).getTime(),
        intensity: 6,
        locations: [],
        notes: '',
        triggers: [],
        hashtags: [],
      },
      {
        id: 'e2',
        user_id: 'u1',
        tracker_id: 't1',
        timestamp: new Date(2025, 0, 12, 0, 15).getTime(),
        intensity: 4,
        locations: [],
        notes: '',
        triggers: [],
        hashtags: [],
      },
    ];

    const timeline = generateTimelineData(entries, [
      {
        trackerId: 't1',
        trackerName: 'Pain',
        fieldId: 'intensity',
        fieldLabel: 'Intensity',
        fieldType: 'intensity',
        min: 1,
        max: 10,
      },
    ]);

    expect(timeline.map((p) => p.date)).toEqual([
      '2025-01-10',
      '2025-01-11',
      '2025-01-12',
    ]);
  });

  it('formatRelativeDateTime handles 23-hour spring-forward DST boundary without mislabeling Yesterday as Today', () => {
    // Simulate "today" as 2025-03-31 09:00 local (after UK/EU spring-forward) and
    // verify yesterday (2025-03-30 14:30 local) is labeled "Yesterday at 14:30"
    // even when local midnights are only 23 hours apart.
    const today = new Date(2025, 2, 31, 9, 0, 0);
    vi.useFakeTimers();
    vi.setSystemTime(today);

    const yesterday = new Date(2025, 2, 30, 14, 30, 0);
    expect(formatRelativeDateTime(yesterday.getTime())).toBe('Yesterday at 14:30');

    // Also test US spring-forward boundary (2025-03-09 -> 2025-03-10)
    vi.setSystemTime(new Date(2025, 2, 10, 9, 0, 0));
    const usYesterday = new Date(2025, 2, 9, 11, 15, 0);
    expect(formatRelativeDateTime(usYesterday.getTime())).toBe('Yesterday at 11:15');
  });

  it('pdf-report.ts and AnalyticsDashboard.tsx do not parse YYYY-MM-DD with bare new Date() or use UTC toISOString() for local filenames', () => {
    const ROOT = resolve(__dirname, '..', '..', '..');
    const pdfReport = readFileSync(resolve(ROOT, 'src/lib/export/pdf-report.ts'), 'utf-8');
    const dashboard = readFileSync(
      resolve(ROOT, 'src/components/analytics/AnalyticsDashboard.tsx'),
      'utf-8'
    );

    expect(pdfReport).not.toContain('new Date(stats.dateRange.start)');
    expect(pdfReport).not.toContain('new Date(stats.dateRange.end)');
    expect(pdfReport).toContain('parseLocalDateString');

    expect(dashboard).not.toContain('new Date(date).getTime()');
    expect(dashboard).not.toContain("toISOString().split('T')[0]");
    expect(dashboard).toContain('parseLocalDateString(date)');
    expect(dashboard).toContain('getLocalDateString(Date.now())');
  });
});
