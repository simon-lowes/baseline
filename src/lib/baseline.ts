/**
 * Baseline
 *
 * "Know your baseline, spot the changes": a person's usual level for a tracker,
 * and how a given level sits against it. Pure functions, no I/O.
 */

import type { PainEntry } from '@/types/pain-entry'

const DAY_MS = 24 * 60 * 60 * 1000

/** Entries needed before a usual level is worth showing. */
export const MIN_ENTRIES_FOR_BASELINE = 5

/**
 * The usual level: the mean of every entry in the last `days` days, to one decimal.
 * Returns null until there are enough entries for the number to mean something.
 */
export function computeBaseline(
  entries: Pick<PainEntry, 'timestamp' | 'intensity'>[],
  now: number = Date.now(),
  days = 90,
): number | null {
  const since = now - days * DAY_MS
  const recent = entries.filter((e) => e.timestamp >= since && e.timestamp <= now)
  if (recent.length < MIN_ENTRIES_FOR_BASELINE) return null
  const mean = recent.reduce((sum, e) => sum + e.intensity, 0) / recent.length
  return Math.round(mean * 10) / 10
}

/** The most recent entry made on the same calendar day as `now`, if any. */
export function latestEntryToday<T extends Pick<PainEntry, 'timestamp'>>(
  entries: T[],
  now: number = Date.now(),
): T | null {
  const start = new Date(now)
  start.setHours(0, 0, 0, 0)
  let latest: T | null = null
  for (const e of entries) {
    if (e.timestamp >= start.getTime() && e.timestamp <= now && (!latest || e.timestamp > latest.timestamp)) {
      latest = e
    }
  }
  return latest
}

/**
 * How a level sits against the usual, in plain words:
 * "1.2 above your usual 4.8", "0.8 below your usual 4.8", "about your usual 4.8".
 * Above and below are neutral here: for some trackers higher is better.
 */
export function describeAgainstBaseline(level: number, baseline: number): string {
  const diff = Math.round((level - baseline) * 10) / 10
  if (Math.abs(diff) < 0.3) return `about your usual ${baseline.toFixed(1)}`
  return `${Math.abs(diff).toFixed(1)} ${diff > 0 ? 'above' : 'below'} your usual ${baseline.toFixed(1)}`
}
