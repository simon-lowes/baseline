import { describe, it, expect } from 'vitest'
import {
  MIN_ENTRIES_FOR_BASELINE,
  computeBaseline,
  describeAgainstBaseline,
  latestEntryToday,
} from '../baseline'

const DAY = 24 * 60 * 60 * 1000
const NOW = new Date(2026, 10, 28, 19, 40).getTime() // Sat 28 Nov 2026, 19:40 local

const entry = (daysAgo: number, intensity: number, hour = 12) => {
  const d = new Date(NOW - daysAgo * DAY)
  d.setHours(hour, 0, 0, 0)
  return { timestamp: d.getTime(), intensity }
}

describe('computeBaseline', () => {
  it('is null until there are enough entries', () => {
    const few = Array.from({ length: MIN_ENTRIES_FOR_BASELINE - 1 }, (_, i) => entry(i + 1, 5))
    expect(computeBaseline(few, NOW)).toBeNull()
    expect(computeBaseline([], NOW)).toBeNull()
  })

  it('is the mean of recent entries, to one decimal', () => {
    const entries = [4, 5, 3, 6, 7, 5].map((n, i) => entry(i + 1, n))
    expect(computeBaseline(entries, NOW)).toBe(5)
    const uneven = [4, 5, 5, 5, 5, 5].map((n, i) => entry(i + 1, n))
    expect(computeBaseline(uneven, NOW)).toBe(4.8)
  })

  it('ignores entries outside the window and in the future', () => {
    const recent = [5, 5, 5, 5, 5].map((n, i) => entry(i + 1, n))
    const old = [10, 10, 10].map((n, i) => entry(100 + i, n))
    const future = [{ timestamp: NOW + DAY, intensity: 1 }]
    expect(computeBaseline([...recent, ...old, ...future], NOW)).toBe(5)
  })

  it('respects a custom window', () => {
    const entries = [entry(1, 2), entry(2, 2), entry(3, 2), entry(4, 2), entry(5, 2), entry(20, 10)]
    expect(computeBaseline(entries, NOW, 7)).toBe(2)
  })
})

describe('latestEntryToday', () => {
  it('returns the most recent entry made today', () => {
    const morning = entry(0, 4, 8)
    const afternoon = entry(0, 6, 14)
    expect(latestEntryToday([morning, afternoon, entry(1, 9)], NOW)).toBe(afternoon)
  })

  it('returns null when nothing was logged today', () => {
    expect(latestEntryToday([entry(1, 5), entry(2, 6)], NOW)).toBeNull()
    expect(latestEntryToday([], NOW)).toBeNull()
  })
})

describe('describeAgainstBaseline', () => {
  it('says how far above or below the usual a level is', () => {
    expect(describeAgainstBaseline(6, 4.8)).toBe('1.2 above your usual 4.8')
    expect(describeAgainstBaseline(4, 4.8)).toBe('0.8 below your usual 4.8')
  })

  it('treats a small difference as about usual', () => {
    expect(describeAgainstBaseline(5, 4.8)).toBe('about your usual 4.8')
    expect(describeAgainstBaseline(5, 5)).toBe('about your usual 5.0')
  })
})
