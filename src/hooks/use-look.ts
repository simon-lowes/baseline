/**
 * useLook
 *
 * Reads the active look from the next-themes theme string, loads its typefaces
 * on demand, and exposes the log control and home view the interface should use.
 */

import { useCallback, useEffect, useState } from 'react'
import { useTheme } from 'next-themes'
import {
  getLook,
  getStoredHomeView,
  getStoredLogControl,
  resolveHomeView,
  resolveLogControl,
  storeHomeView,
  storeLogControl,
  type HomeViewId,
  type Look,
  type LogControlId,
} from '@/lib/looks'

/** Fired when either stored choice (log control, home view) changes on this page. */
const PRESET_CHOICE_EVENT = 'baseline-preset-choice-change'

/**
 * Add the look's Google Fonts stylesheet to the page once. Fonts for a look are
 * only fetched when that look is in use, so nobody pays for twelve font families.
 */
export function ensureLookFonts(look: Look | undefined): void {
  if (!look?.fontHref || typeof document === 'undefined') return
  if (document.querySelector(`link[data-look-font="${look.id}"]`)) return
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = look.fontHref
  link.dataset.lookFont = look.id
  document.head.appendChild(link)
}

export function useLook() {
  const { theme } = useTheme()
  const look = getLook(theme)
  const [stored, setStored] = useState<LogControlId | null>(() => getStoredLogControl())
  const [storedHome, setStoredHome] = useState<HomeViewId | null>(() => getStoredHomeView())

  useEffect(() => {
    ensureLookFonts(look)
  }, [look])

  // Keep every mounted useLook in step when the choice changes elsewhere on the page.
  useEffect(() => {
    const sync = () => {
      setStored(getStoredLogControl())
      setStoredHome(getStoredHomeView())
    }
    window.addEventListener(PRESET_CHOICE_EVENT, sync)
    return () => window.removeEventListener(PRESET_CHOICE_EVENT, sync)
  }, [])

  const setLogControl = useCallback((id: LogControlId | null) => {
    storeLogControl(id)
    setStored(id)
    window.dispatchEvent(new Event(PRESET_CHOICE_EVENT))
  }, [])

  const setHomeView = useCallback((id: HomeViewId | null) => {
    storeHomeView(id)
    setStoredHome(id)
    window.dispatchEvent(new Event(PRESET_CHOICE_EVENT))
  }, [])

  return {
    /** The active look, or undefined on a classic colour theme. */
    look,
    logControl: resolveLogControl(theme, stored),
    /** True when the user has overridden the look's preset on this device. */
    hasOwnLogControl: stored !== null,
    setLogControl,
    /** What the app opens on: the user's own choice, else the look's preset. */
    homeView: resolveHomeView(theme, storedHome),
    setHomeView,
  }
}
