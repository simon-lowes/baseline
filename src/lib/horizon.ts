/**
 * Horizon
 *
 * The maths behind the horizon home view: a tracker's recent days drawn as a
 * tide that rises above and falls below the person's usual level. Pure
 * functions, no DOM, so the drawing can be tested without a browser.
 */

import type { PainEntry } from '@/types/pain-entry'

/** A difference smaller than this reads as "about your usual". Matches baseline.ts. */
export const ABOUT_USUAL = 0.3
/** A difference smaller than this (and at least ABOUT_USUAL) reads as "a little". */
export const A_LITTLE = 1.5

export interface DayLevel {
  /** Local midnight at the start of the day. */
  date: Date
  /**
   * That day's level, or null when nothing was logged. Past days use the mean of
   * the day's entries, to one decimal. Today uses the latest entry, because today
   * is still happening and "now" is what the person is comparing.
   */
  level: number | null
  /** Number of entries that day. */
  count: number
  isToday: boolean
}

/** One value per calendar day for the last `days` days, oldest first, today last. */
export function dailyLevels(
  entries: Pick<PainEntry, 'timestamp' | 'intensity'>[],
  now: number = Date.now(),
  days = 14,
): DayLevel[] {
  const today = new Date(now)
  today.setHours(0, 0, 0, 0)

  const out: DayLevel[] = []
  for (let i = days - 1; i >= 0; i--) {
    // Step by calendar day, not by 24 hours, so daylight-saving changes cannot skip a day.
    const start = new Date(today)
    start.setDate(today.getDate() - i)
    const end = new Date(start)
    end.setDate(start.getDate() + 1)

    let sum = 0
    let count = 0
    let latest: Pick<PainEntry, 'timestamp' | 'intensity'> | null = null
    for (const e of entries) {
      if (e.timestamp >= start.getTime() && e.timestamp < end.getTime() && e.timestamp <= now) {
        sum += e.intensity
        count++
        if (!latest || e.timestamp > latest.timestamp) latest = e
      }
    }
    const isToday = i === 0
    let level: number | null = null
    if (count) level = isToday && latest ? latest.intensity : Math.round((sum / count) * 10) / 10
    out.push({ date: start, level, count, isToday })
  }
  return out
}

export interface HorizonSummary {
  above: number
  below: number
  about: number
  missing: number
  highest: DayLevel | null
  lowest: DayLevel | null
}

/** How many days sat above, below and about the usual, and the extremes. */
export function summariseHorizon(levels: DayLevel[], baseline: number | null): HorizonSummary {
  const s: HorizonSummary = { above: 0, below: 0, about: 0, missing: 0, highest: null, lowest: null }
  for (const d of levels) {
    if (d.level === null) {
      s.missing++
      continue
    }
    if (!s.highest || d.level > (s.highest.level as number)) s.highest = d
    if (!s.lowest || d.level < (s.lowest.level as number)) s.lowest = d
    if (baseline === null) continue
    const diff = d.level - baseline
    if (Math.abs(diff) < ABOUT_USUAL) s.about++
    else if (diff > 0) s.above++
    else s.below++
  }
  return s
}

/**
 * The headline for today, in plain words. Above and below are neutral: for some
 * trackers a higher level is the better day.
 */
export function horizonHeadline(todayLevel: number | null, baseline: number | null): string {
  if (baseline === null) return 'Your horizon appears after five entries.'
  if (todayLevel === null) return 'Nothing logged yet today.'
  const diff = todayLevel - baseline
  const size = Math.abs(diff)
  if (size < ABOUT_USUAL) return 'About your usual today.'
  const direction = diff > 0 ? 'above' : 'below'
  return size < A_LITTLE ? `A little ${direction} your usual today.` : `Well ${direction} your usual today.`
}

export interface HorizonBox {
  width: number
  height: number
  padTop: number
  padRight: number
  padBottom: number
  padLeft: number
}

export interface HorizonPoint {
  /** Index into the levels array. */
  index: number
  x: number
  y: number
  level: number
}

export interface HorizonGeometry {
  /** One x per day, including days with no entry. */
  xs: number[]
  /** Points for days that have a level. */
  points: HorizonPoint[]
  /** Runs of consecutive days with a level; a day with no entry breaks the line. */
  segments: HorizonPoint[][]
  /** SVG path for the tide line. */
  linePath: string
  /** SVG path for the area between the line and the usual level; empty without a baseline. */
  areaPath: string
  /** y of the usual level, or null without a baseline. */
  baselineY: number | null
  yFor: (level: number) => number
}

const MIN_LEVEL = 1
const MAX_LEVEL = 10
const r = (n: number) => Math.round(n * 10) / 10

/** A smooth run through the points whose curve never overshoots a point vertically. */
function curveThrough(points: HorizonPoint[]): string {
  let d = `M${r(points[0].x)},${r(points[0].y)}`
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]
    const b = points[i]
    const mid = r((a.x + b.x) / 2)
    d += ` C${mid},${r(a.y)} ${mid},${r(b.y)} ${r(b.x)},${r(b.y)}`
  }
  return d
}

/** Lay the days out in a box on the fixed 1 to 10 scale and build the paths to draw. */
export function buildHorizonGeometry(
  levels: DayLevel[],
  baseline: number | null,
  box: HorizonBox,
): HorizonGeometry {
  const innerW = Math.max(1, box.width - box.padLeft - box.padRight)
  const innerH = Math.max(1, box.height - box.padTop - box.padBottom)
  const step = levels.length > 1 ? innerW / (levels.length - 1) : 0

  const yFor = (level: number) => {
    const clamped = Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, level))
    return box.padTop + innerH * (1 - (clamped - MIN_LEVEL) / (MAX_LEVEL - MIN_LEVEL))
  }

  const xs = levels.map((_, i) => box.padLeft + (levels.length > 1 ? i * step : innerW / 2))
  const points: HorizonPoint[] = []
  const segments: HorizonPoint[][] = []
  let run: HorizonPoint[] = []
  levels.forEach((d, index) => {
    if (d.level === null) {
      if (run.length) segments.push(run)
      run = []
      return
    }
    const p = { index, x: xs[index], y: yFor(d.level), level: d.level }
    points.push(p)
    run.push(p)
  })
  if (run.length) segments.push(run)

  const baselineY = baseline === null ? null : yFor(baseline)
  const drawable = segments.filter((s) => s.length > 1)
  const linePath = drawable.map(curveThrough).join(' ')
  const areaPath = baselineY === null
    ? ''
    : drawable
        .map((s) => `${curveThrough(s)} L${r(s[s.length - 1].x)},${r(baselineY)} L${r(s[0].x)},${r(baselineY)} Z`)
        .join(' ')

  return { xs, points, segments, linePath, areaPath, baselineY, yFor }
}
