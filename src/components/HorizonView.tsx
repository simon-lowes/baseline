/**
 * HorizonView
 *
 * The "horizon" home view: a tracker's last 14 days drawn as a tide that rises
 * above and falls below the person's usual level, so a number is always seen
 * against their own normal. The usual level is one line across the whole
 * drawing; days sit above or below it. Position and the printed number carry
 * the meaning, colour only reinforces it.
 *
 * Geometry lives in src/lib/horizon.ts. Colours come from the active look's
 * chart tokens, so the view works in every look and in classic themes.
 */

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { Tracker, TrackerPresetId } from '@/types/tracker'
import type { PainEntry } from '@/types/pain-entry'
import { getTrackerConfig } from '@/types/tracker-config'
import { computeBaseline, describeAgainstBaseline, latestEntryToday } from '@/lib/baseline'
import { buildHorizonGeometry, dailyLevels, horizonHeadline, summariseHorizon } from '@/lib/horizon'

const DAYS = 14
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

interface HorizonViewProps {
  tracker: Tracker
  /** This tracker's entries. */
  entries: PainEntry[]
}

function timeOf(timestamp: number): string {
  const d = new Date(timestamp)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function HorizonView({ tracker, entries }: Readonly<HorizonViewProps>) {
  const config = getTrackerConfig(tracker.preset_id as TrackerPresetId | null, tracker.generated_config)
  const clipId = useId().replace(/:/g, '')
  const wrapRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(640)

  // Draw at the real pixel width so labels keep their size on a phone.
  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const measure = () => setWidth(Math.max(280, Math.round(el.getBoundingClientRect().width)))
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const baseline = useMemo(() => computeBaseline(entries), [entries])
  const levels = useMemo(() => dailyLevels(entries, Date.now(), DAYS), [entries])
  const latest = useMemo(() => latestEntryToday(entries), [entries])
  const summary = useMemo(() => summariseHorizon(levels, baseline), [levels, baseline])

  const narrow = width < 520
  const height = narrow ? 230 : 280
  const geo = useMemo(
    () => buildHorizonGeometry(levels, baseline, {
      width,
      height,
      padTop: 30,
      padRight: narrow ? 18 : 28,
      padBottom: 34,
      padLeft: narrow ? 62 : 64,
    }),
    [levels, baseline, width, height, narrow],
  )

  const headline = horizonHeadline(latest ? latest.intensity : null, baseline)
  let detail: string
  if (baseline === null) {
    detail = 'Once there are five entries, this line shows your usual level and each day against it.'
  } else if (latest) {
    detail = `Latest ${latest.intensity} at ${timeOf(latest.timestamp)}, ${describeAgainstBaseline(latest.intensity, baseline)}.`
  } else {
    detail = `Your usual is ${baseline.toFixed(1)}, the average of the last 90 days.`
  }

  const dayLabel = (i: number) => {
    const d = levels[i].date
    return narrow ? String(d.getDate()) : `${WEEKDAYS[d.getDay()]} ${d.getDate()}`
  }

  const spoken = baseline === null
    ? `${config.intensityLabel} for the last ${DAYS} days. Not enough entries yet for a usual level.`
    : `${config.intensityLabel} for the last ${DAYS} days against your usual ${baseline.toFixed(1)}: `
      + `${summary.above} above, ${summary.below} below, ${summary.about} about usual, ${summary.missing} with no entry.`

  const aboveBaseline = (level: number) => baseline !== null && level >= baseline

  return (
    <section aria-label="Your horizon" className="space-y-3" data-testid="horizon-view">
      <div className="space-y-1">
        <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-foreground">{headline}</h2>
        <p className="text-sm text-muted-foreground">{detail}</p>
      </div>

      <div ref={wrapRef} className="w-full">
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={spoken}
          className="block max-w-full"
        >
          {geo.baselineY !== null && (
            <>
              <defs>
                <clipPath id={`${clipId}-above`}>
                  <rect x={0} y={0} width={width} height={geo.baselineY} />
                </clipPath>
                <clipPath id={`${clipId}-below`}>
                  <rect x={0} y={geo.baselineY} width={width} height={Math.max(0, height - geo.baselineY)} />
                </clipPath>
              </defs>
              {/* The tide: one area, tinted by which side of the usual it falls on */}
              <path d={geo.areaPath} fill="var(--chart-intensity-high)" fillOpacity={0.45} clipPath={`url(#${clipId}-above)`} />
              <path d={geo.areaPath} fill="var(--chart-intensity-low)" fillOpacity={0.45} clipPath={`url(#${clipId}-below)`} />
              {/* The horizon: the usual level, edge to edge */}
              <line x1={0} x2={width} y1={geo.baselineY} y2={geo.baselineY} stroke="var(--foreground)" strokeWidth={1.25} />
              <text x={0} y={geo.baselineY - 7} fontSize={narrow ? 18 : 22} fontWeight={600} fill="var(--foreground)" style={{ fontVariantNumeric: 'tabular-nums' }}>
                {baseline!.toFixed(1)}
              </text>
              <text x={0} y={geo.baselineY + 15} fontSize={11} fill="var(--muted-foreground)">
                your usual
              </text>
            </>
          )}

          <path d={geo.linePath} fill="none" stroke="var(--foreground)" strokeWidth={1.5} strokeLinecap="round" />

          {geo.points.map((p) => {
            const day = levels[p.index]
            const up = baseline === null ? true : aboveBaseline(p.level)
            return (
              <g key={p.index}>
                {day.isToday ? (
                  <>
                    <circle cx={p.x} cy={p.y} r={9} fill="var(--background)" stroke="var(--foreground)" strokeWidth={1.5} />
                    <circle cx={p.x} cy={p.y} r={5} fill={baseline === null ? 'var(--foreground)' : up ? 'var(--chart-intensity-high)' : 'var(--chart-intensity-low)'} />
                  </>
                ) : (
                  <circle cx={p.x} cy={p.y} r={3.5} fill="var(--background)" stroke="var(--foreground)" strokeWidth={1.5} />
                )}
                <text
                  x={p.x}
                  y={up ? p.y - (day.isToday ? 15 : 10) : p.y + (day.isToday ? 24 : 19)}
                  textAnchor="middle"
                  fontSize={day.isToday ? 14 : 12}
                  fontWeight={day.isToday ? 700 : 500}
                  fill="var(--foreground)"
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {Number.isInteger(p.level) ? p.level : p.level.toFixed(1)}
                </text>
              </g>
            )
          })}

          {/* Day labels: every day when there is room, every other day on a phone */}
          {levels.map((day, i) => {
            const show = day.isToday || !narrow || (levels.length - 1 - i) % 2 === 0
            if (!show) return null
            return (
              <text
                key={i}
                x={geo.xs[i]}
                y={height - 10}
                textAnchor={day.isToday ? 'end' : 'middle'}
                dx={day.isToday ? 9 : 0}
                fontSize={11}
                fontWeight={day.isToday ? 700 : 400}
                fill={day.isToday ? 'var(--foreground)' : 'var(--muted-foreground)'}
              >
                {day.isToday ? 'Today' : dayLabel(i)}
              </text>
            )
          })}
        </svg>
      </div>

      {baseline !== null && (
        <p className="text-xs text-muted-foreground">
          The line is your usual, {baseline.toFixed(1)}. Days above it are tinted{' '}
          <span className="inline-block h-2.5 w-2.5 rounded-[2px] align-baseline" style={{ backgroundColor: 'var(--chart-intensity-high)' }} aria-hidden="true" />{' '}
          and days below it{' '}
          <span className="inline-block h-2.5 w-2.5 rounded-[2px] align-baseline" style={{ backgroundColor: 'var(--chart-intensity-low)' }} aria-hidden="true" />.
          {summary.missing > 0 && ' A gap is a day with no entry.'}
        </p>
      )}

      {/* The same days as text, for screen readers */}
      <ul className="sr-only">
        {levels.map((day, i) => (
          <li key={i}>
            {WEEKDAYS[day.date.getDay()]} {day.date.getDate()}:{' '}
            {day.level === null
              ? 'no entry'
              : baseline === null
                ? String(day.level)
                : `${day.level}, ${describeAgainstBaseline(day.level, baseline)}`}
          </li>
        ))}
      </ul>
    </section>
  )
}
