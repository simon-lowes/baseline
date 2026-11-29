/**
 * LookPicker
 *
 * Lets a person choose one of the twelve looks, or go back to the classic colour
 * themes, and choose their home view and how they like to log. Choosing applies at once: the app
 * behind the dialog is the preview. Used in onboarding (WelcomeScreen) and from
 * the palette button in the header (ThemeSwitcher).
 */

import { useState } from 'react'
import { useTheme } from 'next-themes'
import { Check, Palette } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useCustomAccent } from '@/hooks/use-custom-accent'
import { useUserPreferences } from '@/hooks/use-user-preferences'
import { ensureLookFonts, useLook } from '@/hooks/use-look'
import { HOME_VIEWS, LOG_CONTROLS, LOOKS, getLook, type Look } from '@/lib/looks'
import { cn } from '@/lib/utils'

/** The colour theme used when someone leaves a look for the classic themes. */
const CLASSIC_FALLBACK = 'zinc'
const PREVIOUS_CLASSIC_KEY = 'baseline-previous-classic'

function isDarkTheme(theme: string | undefined): boolean {
  return !!theme && theme.endsWith('-dark')
}

/** Apply a look or a classic colour, keeping light or dark as it is, and save the choice. */
function useApplyTheme() {
  const { theme, setTheme } = useTheme()
  const { customAccent, clearCustomAccent } = useCustomAccent()
  const { updatePreferences, isAuthenticated } = useUserPreferences()

  return (id: string) => {
    const current = theme?.split('-')[0]
    // Remember the classic colour so "Classic" can return to it.
    if (current && !getLook(current)) {
      try { localStorage.setItem(PREVIOUS_CLASSIC_KEY, current) } catch { /* storage unavailable */ }
    }
    // A custom accent is an inline override; clear it so the look's own colours show.
    if (customAccent) clearCustomAccent()
    ensureLookFonts(getLook(id))
    setTheme(`${id}-${isDarkTheme(theme) ? 'dark' : 'light'}`)
    if (isAuthenticated) {
      updatePreferences(customAccent ? { themeColor: id, customAccent: null } : { themeColor: id })
    }
  }
}

function Swatches({ colors }: Readonly<{ colors: readonly string[] }>) {
  return (
    <span className="flex h-10 w-full overflow-hidden rounded-sm border border-border" aria-hidden="true">
      <span className="flex-[3]" style={{ backgroundColor: colors[0] }} />
      <span className="flex-[2]" style={{ backgroundColor: colors[1] }} />
      <span className="flex-[2]" style={{ backgroundColor: colors[2] }} />
      <span className="flex-1" style={{ backgroundColor: colors[3] }} />
    </span>
  )
}

function LookCard({
  name,
  tagline,
  fonts,
  colors,
  selected,
  onSelect,
}: Readonly<{
  name: string
  tagline: string
  fonts: string
  colors: readonly string[]
  selected: boolean
  onSelect: () => void
}>) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        'flex min-h-11 flex-col gap-2 rounded-md border p-3 text-left transition-colors duration-200',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
        selected ? 'border-primary bg-muted' : 'border-border bg-card hover:bg-muted',
      )}
    >
      <Swatches colors={colors} />
      <span className="flex items-center justify-between gap-2">
        <span className="font-semibold text-foreground">{name}</span>
        {selected && <Check className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />}
      </span>
      <span className="text-sm text-muted-foreground">{tagline}</span>
      <span className="text-xs text-muted-foreground">{fonts}</span>
    </button>
  )
}

/** A titled pair of choices for one swappable part of the interface. */
function ChoiceGroup<T extends string>({
  title,
  options,
  value,
  onChange,
}: Readonly<{
  title: string
  options: { id: T; name: string; description: string }[]
  value: T
  onChange: (id: T) => void
}>) {
  return (
    <div className="space-y-2 border-t border-border pt-4">
      <h3 className="font-semibold text-foreground">{title}</h3>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" role="group" aria-label={title}>
        {options.map((c) => (
          <button
            key={c.id}
            type="button"
            aria-pressed={value === c.id}
            onClick={() => onChange(c.id)}
            className={cn(
              'flex min-h-11 flex-col gap-1 rounded-md border p-3 text-left transition-colors duration-200',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
              value === c.id ? 'border-primary bg-muted' : 'border-border bg-card hover:bg-muted',
            )}
          >
            <span className="flex items-center justify-between gap-2">
              <span className="font-semibold text-foreground">{c.name}</span>
              {value === c.id && <Check className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />}
            </span>
            <span className="text-sm text-muted-foreground">{c.description}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

interface LookPickerDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function LookPickerDialog({ open, onOpenChange }: Readonly<LookPickerDialogProps>) {
  const { theme } = useTheme()
  const { look, logControl, setLogControl, homeView, setHomeView } = useLook()
  const applyTheme = useApplyTheme()
  const mode = isDarkTheme(theme) ? 'dark' : 'light'

  const chooseClassic = () => {
    let previous: string | null = null
    try { previous = localStorage.getItem(PREVIOUS_CLASSIC_KEY) } catch { /* storage unavailable */ }
    applyTheme(previous && !getLook(previous) ? previous : CLASSIC_FALLBACK)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Choose your look</DialogTitle>
          <DialogDescription>
            Pick one and the app changes straight away. Your entries stay the same, and you can
            change this any time from the palette button.
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3" role="group" aria-label="Looks">
          {LOOKS.map((l: Look) => (
            <LookCard
              key={l.id}
              name={l.name}
              tagline={l.tagline}
              fonts={l.fonts}
              colors={l.swatches[mode]}
              selected={look?.id === l.id}
              onSelect={() => applyTheme(l.id)}
            />
          ))}
          <LookCard
            name="Classic"
            tagline="The original Baseline, with its colour themes."
            fonts="Source Sans 3"
            colors={mode === 'dark' ? ['#111111', '#1C1C1C', '#4F8FF7', '#3A3A3A'] : ['#F7FAFF', '#FFFFFF', '#2B6FD6', '#DCE6F5']}
            selected={!look}
            onSelect={chooseClassic}
          />
        </div>

        <ChoiceGroup title="Home view" options={HOME_VIEWS} value={homeView} onChange={setHomeView} />
        <ChoiceGroup title="How you log" options={LOG_CONTROLS} value={logControl} onChange={setLogControl} />

        <div className="flex justify-end">
          <Button type="button" onClick={() => onOpenChange(false)}>Done</Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** A button that names the current look and opens the picker. Used in onboarding. */
export function LookPickerButton({ className }: Readonly<{ className?: string }>) {
  const [open, setOpen] = useState(false)
  const { look } = useLook()

  return (
    <>
      <Button type="button" variant="outline" className={cn('gap-2', className)} onClick={() => setOpen(true)}>
        <Palette className="h-4 w-4" aria-hidden="true" />
        Choose your look
        <span className="text-muted-foreground">({look ? look.name : 'Classic'})</span>
      </Button>
      <LookPickerDialog open={open} onOpenChange={setOpen} />
    </>
  )
}
