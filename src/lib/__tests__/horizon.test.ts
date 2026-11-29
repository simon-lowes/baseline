import { describe, it, expect } from 'vitest'
import {
  buildHorizonGeometry,
  dailyLevels,
  horizonHeadline,
  summariseHorizon,
  type HorizonBox,
} from '../horizon'

const NOW = new Date(2026, 10, 28, 19, 40).getTime() // Sat 28 Nov 2026, 19:40 local

/** An entry `daysAgo` days before NOW's date, at the given local hour. */
const entry = (daysAgo: number, intensity: number, hour = 12) => {
  const d = new Date(NOW)
  d.setDate(d.getDate() - daysAgo)
  d.setHours(hour, 0, 0, 0)
  return { timestamp: d.getTime(), intensity }
}

const BOX: HorizonBox = { width: 700, height: 280, padTop: 30, padRight: 28, padBottom: 34, padLeft: 64 }

describe('dailyLevels', () => {
  it('returns one day per calendar day, oldest first, ending today', () => {
    const levels = dailyLevels([], NOW, 14)
    expect(levels).toHaveLength(14)
    expect(levels[13].isToday).toBe(true)
    expect(levels[13].date.getDate()).toBe(28)
    expect(levels[0].date.getDate()).toBe(15)
    expect(levels.filter((d) => d.isToday)).toHaveLength(1)
    expect(levels.every((d) => d.level === null && d.count === 0)).toBe(true)
  })

  it('uses the mean of a past day to one decimal', () => {
    const levels = dailyLevels([entry(1, 4, 8), entry(1, 5, 14), entry(1, 5, 20)], NOW, 14)
    expect(levels[12].level).toBe(4.7)
    expect(levels[12].count).toBe(3)
  })

  it('uses the latest entry for today, not the mean', () => {
    const levels = dailyLevels([entry(0, 4, 8), entry(0, 6, 14)], NOW, 14)
    expect(levels[13].level).toBe(6)
    expect(levels[13].count).toBe(2)
  })

  it('leaves a day with no entry as null and ignores entries outside the window or in the future', () => {
    const future = { timestamp: NOW + 60 * 60 * 1000, intensity: 10 }
    const levels = dailyLevels([entry(2, 7), entry(30, 9), future], NOW, 14)
    expect(levels[11].level).toBe(7)
    expect(levels[12].level).toBeNull()
    expect(levels[13].level).toBeNull()
    expect(levels.filter((d) => d.level !== null)).toHaveLength(1)
  })
})

describe('summariseHorizon', () => {
  const levels = dailyLevels(
    [entry(5, 3), entry(4, 5), entry(3, 8), entry(2, 4.9 as number), entry(0, 6)],
    NOW,
    7,
  )

  it('counts days above, below and about the usual, and days with no entry', () => {
    const s = summariseHorizon(levels, 5)
    expect(s.above).toBe(2) // 8 and today's 6
    expect(s.below).toBe(1) // 3
    expect(s.about).toBe(2) // 5 and 4.9
    expect(s.missing).toBe(2)
    expect(s.above + s.below + s.about + s.missing).toBe(levels.length)
  })

  it('finds the highest and lowest day', () => {
    const s = summariseHorizon(levels, 5)
    expect(s.highest?.level).toBe(8)
    expect(s.lowest?.level).toBe(3)
  })

  it('still finds the extremes when there is no usual level yet', () => {
    const s = summariseHorizon(levels, null)
    expect(s.above + s.below + s.about).toBe(0)
    expect(s.highest?.level).toBe(8)
  })
})

describe('horizonHeadline', () => {
  it('explains what is missing before there is a usual level or an entry today', () => {
    expect(horizonHeadline(6, null)).toBe('Your horizon appears after five entries.')
    expect(horizonHeadline(null, 4.8)).toBe('Nothing logged yet today.')
  })

  it('grades the distance from the usual in plain words', () => {
    expect(horizonHeadline(5, 4.8)).toBe('About your usual today.')
    expect(horizonHeadline(6, 4.8)).toBe('A little above your usual today.')
    expect(horizonHeadline(4, 4.8)).toBe('A little below your usual today.')
    expect(horizonHeadline(8, 4.8)).toBe('Well above your usual today.')
    expect(horizonHeadline(2, 4.8)).toBe('Well below your usual today.')
  })
})

describe('buildHorizonGeometry', () => {
  const levels = dailyLevels(
    [entry(6, 4), entry(5, 5), entry(4, 3), /* day 3 missing */ entry(2, 7), entry(1, 5), entry(0, 6)],
    NOW,
    7,
  )
  const geo = buildHorizonGeometry(levels, 4.8, BOX)

  it('spreads the days evenly between the paddings', () => {
    expect(geo.xs).toHaveLength(7)
    expect(geo.xs[0]).toBe(BOX.padLeft)
    expect(geo.xs[6]).toBeCloseTo(BOX.width - BOX.padRight)
    const gaps = geo.xs.slice(1).map((x, i) => x - geo.xs[i])
    for (const g of gaps) expect(g).toBeCloseTo(gaps[0])
  })

  it('draws on a fixed 1 to 10 scale, higher levels higher up', () => {
    expect(geo.yFor(10)).toBe(BOX.padTop)
    expect(geo.yFor(1)).toBe(BOX.height - BOX.padBottom)
    expect(geo.yFor(7)).toBeLessThan(geo.yFor(3))
    // out-of-range values are clamped into the box
    expect(geo.yFor(14)).toBe(geo.yFor(10))
    expect(geo.yFor(0)).toBe(geo.yFor(1))
  })

  it('puts the usual level between the points above and below it', () => {
    expect(geo.baselineY).not.toBeNull()
    const above = geo.points.filter((p) => p.level > 4.8)
    const below = geo.points.filter((p) => p.level < 4.8)
    for (const p of above) expect(p.y).toBeLessThan(geo.baselineY!)
    for (const p of below) expect(p.y).toBeGreaterThan(geo.baselineY!)
  })

  it('breaks the line at a day with no entry', () => {
    expect(geo.points).toHaveLength(6)
    expect(geo.segments.map((s) => s.length)).toEqual([3, 3])
    expect(geo.linePath.match(/M/g)).toHaveLength(2)
  })

  it('closes each run of the area on the usual level', () => {
    expect(geo.areaPath.match(/Z/g)).toHaveLength(2)
    const y = Math.round(geo.baselineY! * 10) / 10
    expect(geo.areaPath).toContain(`,${y} L`)
  })

  it('draws the line but no area before there is a usual level', () => {
    const noBaseline = buildHorizonGeometry(levels, null, BOX)
    expect(noBaseline.baselineY).toBeNull()
    expect(noBaseline.areaPath).toBe('')
    expect(noBaseline.linePath).not.toBe('')
  })

  it('draws nothing for a lone day, which is shown as a point only', () => {
    const lone = buildHorizonGeometry(dailyLevels([entry(0, 6)], NOW, 7), 5, BOX)
    expect(lone.points).toHaveLength(1)
    expect(lone.linePath).toBe('')
    expect(lone.areaPath).toBe('')
  })
})
