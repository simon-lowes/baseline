/**
 * Looks
 *
 * A look is one of the twelve design directions: a palette, a pair of typefaces
 * and a corner radius, in light and dark. Looks ride on the same machinery as the
 * classic colour themes: each is a pair of next-themes classes, `<id>-light` and
 * `<id>-dark`, defined in src/styles/looks.css, and the chosen id is saved in the
 * existing `theme_color` preference. No look id may contain a hyphen, because the
 * theme string is split on it.
 *
 * A look also carries a preset: which swappable parts of the interface it prefers.
 * There are two slots: the log control (how an entry is started) and the home view
 * (what the app opens on). A person's own choice for either overrides the preset.
 */

/** How an entry is started on the tracker screen. */
export type LogControlId = 'form' | 'keys'

export const LOG_CONTROLS: { id: LogControlId; name: string; description: string }[] = [
  { id: 'keys', name: 'Quick keys', description: 'Tap a level, then Save. Details are optional.' },
  { id: 'form', name: 'Full form', description: 'Open the whole form every time.' },
]

/** What the app opens on, and what leads the tracker screen. */
export type HomeViewId = 'standard' | 'horizon'

export const HOME_VIEWS: { id: HomeViewId; name: string; description: string }[] = [
  { id: 'standard', name: 'Standard', description: 'Open on your trackers, then your entries.' },
  { id: 'horizon', name: 'Horizon', description: 'Open on your main tracker, with the last 14 days drawn against your usual.' },
]

export interface Look {
  id: string
  name: string
  /** One line shown under the name in the picker. */
  tagline: string
  /** Typeface names, for the picker card. */
  fonts: string
  /** Google Fonts stylesheet for this look, or null when the page already loads it. */
  fontHref: string | null
  /** Swatches for the picker card, light then dark: ground, surface, primary, accent. */
  swatches: { light: [string, string, string, string]; dark: [string, string, string, string] }
  /** The parts this look prefers. A user's own choice overrides it. */
  preset: { logControl: LogControlId; homeView: HomeViewId }
}

const gf = (families: string) => `https://fonts.googleapis.com/css2?${families}&display=swap`

export const LOOKS: Look[] = [
  {
    id: 'stillwater',
    name: 'Still Water',
    tagline: 'Calm teal and cream. The quiet one.',
    fonts: 'Source Sans 3',
    fontHref: null,
    swatches: { light: ['#F9F4EE', '#FFFDFA', '#00656E', '#E57255'], dark: ['#141B1F', '#1B2428', '#5CC4CA', '#EE8A6E'] },
    preset: { logControl: 'keys', homeView: 'standard' },
  },
  {
    id: 'journal',
    name: 'Paper Journal',
    tagline: 'Paper, ink and a red pencil.',
    fonts: 'Newsreader + Instrument Sans',
    fontHref: gf('family=Instrument+Sans:wght@400;500;600&family=Newsreader:opsz,wght@6..72,400..600'),
    swatches: { light: ['#EEF1F4', '#F6F8FA', '#16213A', '#B3301F'], dark: ['#121A2C', '#18223A', '#E4E8EF', '#F29380'] },
    preset: { logControl: 'keys', homeView: 'standard' },
  },
  {
    id: 'tide',
    name: 'Tide',
    tagline: 'Dusk sea colours, light and airy.',
    fonts: 'Josefin Sans + Source Sans 3',
    fontHref: gf('family=Josefin+Sans:wght@300;400;600'),
    swatches: { light: ['#EEF3F7', '#F8FAFC', '#1D3246', '#A63D55'], dark: ['#0F1B28', '#152535', '#E7EEF4', '#F3A6AF'] },
    preset: { logControl: 'keys', homeView: 'horizon' },
  },
  {
    id: 'clay',
    name: 'Soft Clay',
    tagline: 'Sage, oat and plum, with soft corners.',
    fonts: 'Outfit + Figtree',
    fontHref: gf('family=Figtree:wght@400;500;600;700&family=Outfit:wght@500;600;700'),
    swatches: { light: ['#D9DFCD', '#E7EBDD', '#46264F', '#8F4C5D'], dark: ['#211827', '#2A1F31', '#F3ECDD', '#C98F95'] },
    preset: { logControl: 'keys', homeView: 'standard' },
  },
  {
    id: 'clinic',
    name: 'Clinic Notes',
    tagline: 'White, ink and one cobalt. Precise.',
    fonts: 'IBM Plex Sans',
    fontHref: gf('family=IBM+Plex+Sans:wght@400;500;600'),
    swatches: { light: ['#FFFFFF', '#F4F5F7', '#1F47C8', '#C9651A'], dark: ['#0F1114', '#181B20', '#8FA8FF', '#F0A35E'] },
    preset: { logControl: 'keys', homeView: 'standard' },
  },
  {
    id: 'bodymap',
    name: 'Body Map',
    tagline: 'Dusk indigo with warm amber.',
    fonts: 'Manrope',
    fontHref: gf('family=Manrope:wght@400;500;600;700'),
    swatches: { light: ['#E9E7F2', '#FBFAFE', '#2E2A66', '#A64F14'], dark: ['#17152F', '#1D1B3C', '#D6D1F7', '#FFB85C'] },
    preset: { logControl: 'keys', homeView: 'standard' },
  },
  {
    id: 'quilt',
    name: 'Quilt',
    tagline: 'Indigo dye on undyed linen.',
    fonts: 'Bricolage Grotesque + Atkinson Hyperlegible',
    fontHref: gf('family=Atkinson+Hyperlegible:wght@400;700&family=Bricolage+Grotesque:opsz,wght@12..96,500..700'),
    swatches: { light: ['#ECE9E2', '#F6F4EF', '#20396A', '#5279B8'], dark: ['#1D2026', '#272B32', '#BCD2F2', '#5F86C4'] },
    preset: { logControl: 'keys', homeView: 'standard' },
  },
  {
    id: 'companion',
    name: 'Companion',
    tagline: 'Warm, friendly and easy to read.',
    fonts: 'Atkinson Hyperlegible Next',
    fontHref: gf('family=Atkinson+Hyperlegible+Next:wght@400;500;700'),
    swatches: { light: ['#FAF6F1', '#FFFFFF', '#23264F', '#B85C17'], dark: ['#171937', '#22254E', '#EDECF8', '#F0A868'] },
    preset: { logControl: 'keys', homeView: 'standard' },
  },
  {
    id: 'nightshift',
    name: 'Night Shift',
    tagline: 'Warm amber, no blue. Made for the dark.',
    fonts: 'Bricolage Grotesque',
    fontHref: gf('family=Bricolage+Grotesque:opsz,wght@12..96,400..700'),
    swatches: { light: ['#E9DFCC', '#F1E9D9', '#9A4409', '#A25C1E'], dark: ['#17110C', '#221912', '#E8782A', '#F2B152'] },
    preset: { logControl: 'keys', homeView: 'standard' },
  },
  {
    id: 'almanac',
    name: 'Almanac',
    tagline: 'Bold type, weather-map blue and orange.',
    fonts: 'Big Shoulders Display + Public Sans',
    fontHref: gf('family=Big+Shoulders+Display:wght@700;800&family=Public+Sans:wght@400;600;700'),
    swatches: { light: ['#E3E4E0', '#EEEFEC', '#0B0C0E', '#D4530A'], dark: ['#0D1830', '#16233F', '#F2F4F8', '#FF9440'] },
    preset: { logControl: 'keys', homeView: 'standard' },
  },
  {
    id: 'garden',
    name: 'Garden',
    tagline: 'Leaf greens and terracotta. Friendly.',
    fonts: 'Fredoka + Nunito Sans',
    fontHref: gf('family=Fredoka:wght@500;600&family=Nunito+Sans:wght@400;600;700'),
    swatches: { light: ['#DCE8DF', '#F7FAF4', '#1F5A3C', '#A6503A'], dark: ['#18221D', '#222F28', '#BFE3A6', '#E596AC'] },
    preset: { logControl: 'keys', homeView: 'standard' },
  },
  {
    id: 'instrument',
    name: 'Instrument',
    tagline: 'Warm grey hardware with signal orange.',
    fonts: 'JetBrains Mono + Archivo',
    fontHref: gf('family=Archivo:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;700'),
    swatches: { light: ['#D6D2CB', '#E7E4DE', '#1A1917', '#E8570C'], dark: ['#1F2123', '#292B2E', '#ECE8DF', '#FF7A2E'] },
    preset: { logControl: 'keys', homeView: 'standard' },
  },
]

/** Classic colour themes keep the interface exactly as it was before looks existed. */
export const CLASSIC_PRESET: Look['preset'] = { logControl: 'form', homeView: 'standard' }

/** Every next-themes class name the looks add, e.g. `tide-light`, `tide-dark`. */
export const LOOK_THEME_NAMES: string[] = LOOKS.flatMap((l) => [`${l.id}-light`, `${l.id}-dark`])

/** The look for a theme string such as `tide-dark`, or undefined for a classic colour theme. */
export function getLook(themeOrId: string | undefined | null): Look | undefined {
  if (!themeOrId) return undefined
  const id = themeOrId.split('-')[0]
  return LOOKS.find((l) => l.id === id)
}

export function isLookId(id: string | undefined | null): boolean {
  return !!id && LOOKS.some((l) => l.id === id)
}

const LOG_CONTROL_KEY = 'baseline-log-control'

/** The user's own choice of log control, if they have made one on this device. */
export function getStoredLogControl(): LogControlId | null {
  try {
    const v = localStorage.getItem(LOG_CONTROL_KEY)
    return v === 'form' || v === 'keys' ? v : null
  } catch {
    return null
  }
}

export function storeLogControl(id: LogControlId | null): void {
  try {
    if (id) localStorage.setItem(LOG_CONTROL_KEY, id)
    else localStorage.removeItem(LOG_CONTROL_KEY)
  } catch {
    // Storage can be unavailable (private mode); the look's preset still applies.
  }
}

/** The log control to use: the user's own choice, else the active look's preset. */
export function resolveLogControl(theme: string | undefined | null, stored: LogControlId | null): LogControlId {
  if (stored) return stored
  return (getLook(theme)?.preset ?? CLASSIC_PRESET).logControl
}

const HOME_VIEW_KEY = 'baseline-home-view'

/** The user's own choice of home view, if they have made one on this device. */
export function getStoredHomeView(): HomeViewId | null {
  try {
    const v = localStorage.getItem(HOME_VIEW_KEY)
    return v === 'standard' || v === 'horizon' ? v : null
  } catch {
    return null
  }
}

export function storeHomeView(id: HomeViewId | null): void {
  try {
    if (id) localStorage.setItem(HOME_VIEW_KEY, id)
    else localStorage.removeItem(HOME_VIEW_KEY)
  } catch {
    // Storage can be unavailable (private mode); the look's preset still applies.
  }
}

/** The home view to use: the user's own choice, else the active look's preset. */
export function resolveHomeView(theme: string | undefined | null, stored: HomeViewId | null): HomeViewId {
  if (stored) return stored
  return (getLook(theme)?.preset ?? CLASSIC_PRESET).homeView
}
