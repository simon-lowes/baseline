/**
 * QuickLog
 *
 * The "keys" log control: tap a level, then Save. Everything else about an entry
 * is optional and lives behind "Add detail", which opens the full form with the
 * chosen level already set. Shows the level against the person's usual, so a
 * number is never read without its baseline.
 */

import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { getTrackerConfig } from '@/types/tracker-config'
import type { Tracker, TrackerPresetId } from '@/types/tracker'
import type { PainEntry } from '@/types/pain-entry'
import { computeBaseline, describeAgainstBaseline, latestEntryToday } from '@/lib/baseline'
import { cn } from '@/lib/utils'

const LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]

interface QuickLogProps {
  tracker: Tracker
  /** This tracker's entries, used for the usual level and today's latest. */
  entries: PainEntry[]
  /** Save an entry with only a level. */
  onSave: (level: number) => void | Promise<void>
  /** Open the full form, starting from this level (or the default when none is chosen). */
  onAddDetail: (level: number | null) => void
}

export function QuickLog({ tracker, entries, onSave, onAddDetail }: Readonly<QuickLogProps>) {
  const config = getTrackerConfig(tracker.preset_id as TrackerPresetId | null, tracker.generated_config)
  const [level, setLevel] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)

  const baseline = useMemo(() => computeBaseline(entries), [entries])
  const latest = useMemo(() => latestEntryToday(entries), [entries])

  const handleSave = async () => {
    if (level === null || saving) return
    setSaving(true)
    try {
      await onSave(level)
      setLevel(null)
    } finally {
      setSaving(false)
    }
  }

  let context: string
  if (level !== null) {
    context = baseline === null
      ? `${level} is ${config.getIntensityLabel(level).toLowerCase()}.`
      : `${level} is ${config.getIntensityLabel(level).toLowerCase()}, ${describeAgainstBaseline(level, baseline)}.`
  } else if (latest && baseline !== null) {
    context = `Latest today is ${latest.intensity}, ${describeAgainstBaseline(latest.intensity, baseline)}.`
  } else if (baseline !== null) {
    context = `Your usual is ${baseline.toFixed(1)}.`
  } else {
    context = 'After a few entries, your usual level will show here.'
  }

  return (
    <Card className="border-none shadow-lg" data-testid="quick-log">
      <CardHeader className="pb-2">
        <CardTitle className="text-2xl font-semibold">How is it right now?</CardTitle>
        <p className="text-sm text-muted-foreground">
          {config.intensityLabel}. {config.intensityMinLabel} to {config.intensityMaxLabel}.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div
          role="group"
          aria-label={`${config.intensityLabel}, 1 to 10`}
          className="grid grid-cols-5 sm:grid-cols-10 gap-2"
        >
          {LEVELS.map((n) => {
            const selected = level === n
            return (
              <button
                key={n}
                type="button"
                aria-pressed={selected}
                aria-label={`${n}, ${config.getIntensityLabel(n)}`}
                onClick={() => setLevel(selected ? null : n)}
                className={cn(
                  'h-12 min-w-11 rounded-md border text-lg font-semibold tabular-nums transition-[transform,background-color,color] duration-200 active:scale-[0.97]',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
                  selected
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-background text-foreground border-input hover:bg-muted',
                )}
              >
                {n}
              </button>
            )
          })}
        </div>

        <p className="text-sm text-foreground" aria-live="polite">
          {context}
        </p>

        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            size="lg"
            onClick={handleSave}
            disabled={level === null || saving}
            className="min-w-40 bg-accent hover:bg-accent/90 text-accent-foreground"
          >
            {level === null ? 'Choose a level' : `Save ${level}`}
          </Button>
          <Button type="button" variant="ghost" size="lg" onClick={() => onAddDetail(level)}>
            Add detail
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
