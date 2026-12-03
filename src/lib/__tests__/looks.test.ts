/**
 * Looks: static checks that the registry (src/lib/looks.ts), the stylesheet
 * (src/styles/looks.css) and the theme provider stay in step, and that every
 * look meets WCAG AA contrast in both modes. No DOM, no runtime dependencies.
 */

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  CLASSIC_PRESET,
  HOME_VIEWS,
  LOG_CONTROLS,
  LOOKS,
  LOOK_THEME_NAMES,
  getLook,
  isLookId,
  resolveHomeView,
  resolveLogControl,
} from '../looks'

const root = resolve(__dirname, '../../..')
const css = readFileSync(resolve(root, 'src/styles/looks.css'), 'utf8')
const mainCss = readFileSync(resolve(root, 'src/main.css'), 'utf8')
const mainTsx = readFileSync(resolve(root, 'src/main.tsx'), 'utf8')
const indexHtml = readFileSync(resolve(root, 'index.html'), 'utf8')

/** Parse `html.<theme> { --token: value; }` blocks into theme -> token -> value. */
function parseBlocks(source: string): Map<string, Map<string, string>> {
  const blocks = new Map<string, Map<string, string>>()
  for (const m of source.matchAll(/html\.([a-z]+-(?:light|dark))\s*\{([^}]*)\}/g)) {
    const tokens = new Map<string, string>()
    for (const t of m[2].matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) tokens.set(t[1], t[2].trim())
    blocks.set(m[1], tokens)
  }
  return blocks
}

function luminance(hex: string): number {
  const h = hex.replace('#', '')
  const [r, g, b] = [0, 2, 4].map((i) => {
    const v = parseInt(h.slice(i, i + 2), 16) / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

const blocks = parseBlocks(css)

const REQUIRED_TOKENS = [
  'radius', 'font-body', 'font-display',
  'background', 'foreground', 'card', 'card-foreground', 'popover', 'popover-foreground',
  'primary', 'primary-foreground', 'secondary', 'secondary-foreground',
  'muted', 'muted-foreground', 'accent', 'accent-foreground',
  'destructive', 'destructive-foreground', 'border', 'input', 'ring',
  'chart-intensity-low', 'chart-intensity-medium', 'chart-intensity-high',
  'chart-heatmap-0', 'chart-heatmap-1', 'chart-heatmap-2', 'chart-heatmap-3', 'chart-heatmap-4',
  'chart-bar', 'chart-dot',
]

/** [text token, surface token, minimum ratio] */
const CONTRAST_PAIRS: [string, string, number][] = [
  ['foreground', 'background', 4.5],
  ['card-foreground', 'card', 4.5],
  ['foreground', 'muted', 4.5],
  ['muted-foreground', 'background', 4.5],
  ['muted-foreground', 'card', 4.5],
  ['muted-foreground', 'muted', 4.5],
  ['primary-foreground', 'primary', 4.5],
  ['accent-foreground', 'accent', 4.5],
  ['secondary-foreground', 'secondary', 4.5],
  ['destructive-foreground', 'destructive', 4.5],
  // red text (errors, delete actions) on every surface it appears on
  ['destructive', 'background', 4.5],
  ['destructive', 'card', 4.5],
  ['destructive', 'muted', 4.5],
  // primary is used as text and icon colour on the page ground
  ['primary', 'background', 4.5],
  ['primary', 'card', 4.5],
  // control edges and focus rings are essential graphics
  ['input', 'background', 3],
  ['ring', 'background', 3],
]

describe('look registry', () => {
  it('has the twelve looks', () => {
    expect(LOOKS).toHaveLength(12)
  })

  it('uses unique ids with no hyphen, so the theme string splits cleanly', () => {
    const ids = LOOKS.map((l) => l.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ids) expect(id).toMatch(/^[a-z]+$/)
  })

  it('does not reuse a classic colour theme name', () => {
    const classic = ['zinc', 'nature', 'rose', 'violet', 'amber', 'indigo', 'cyan', 'orange', 'plum', 'highcontrast']
    for (const l of LOOKS) expect(classic).not.toContain(l.id)
  })

  it('loads fonts only from Google Fonts, which the page CSP allows', () => {
    expect(indexHtml).toContain("style-src 'self' 'unsafe-inline' https://fonts.googleapis.com")
    expect(indexHtml).toContain('font-src \'self\' https://fonts.gstatic.com')
    for (const l of LOOKS) {
      if (l.fontHref !== null) expect(l.fontHref.startsWith('https://fonts.googleapis.com/css2?')).toBe(true)
    }
  })

  it('gives every look a preset from the known log controls and home views', () => {
    const controls = LOG_CONTROLS.map((c) => c.id)
    const homes = HOME_VIEWS.map((h) => h.id)
    for (const l of LOOKS) {
      expect(controls).toContain(l.preset.logControl)
      expect(homes).toContain(l.preset.homeView)
    }
    expect(controls).toContain(CLASSIC_PRESET.logControl)
    expect(homes).toContain(CLASSIC_PRESET.homeView)
  })

  it('resolves a look from a theme string and ignores classic themes', () => {
    expect(getLook('tide-dark')?.id).toBe('tide')
    expect(getLook('tide')?.id).toBe('tide')
    expect(getLook('zinc-light')).toBeUndefined()
    expect(getLook(undefined)).toBeUndefined()
    expect(isLookId('quilt')).toBe(true)
    expect(isLookId('zinc')).toBe(false)
  })
})

describe('log control resolution', () => {
  it('keeps the full form on classic themes, so existing users see no change', () => {
    expect(resolveLogControl('zinc-light', null)).toBe('form')
    expect(resolveLogControl(undefined, null)).toBe('form')
  })

  it("uses the look's preset when the user has not chosen", () => {
    expect(resolveLogControl('tide-light', null)).toBe('keys')
  })

  it("lets the user's own choice win over the preset", () => {
    expect(resolveLogControl('tide-light', 'form')).toBe('form')
    expect(resolveLogControl('zinc-dark', 'keys')).toBe('keys')
  })
})

describe('home view resolution', () => {
  it('keeps the standard home on classic themes, so existing users see no change', () => {
    expect(resolveHomeView('zinc-light', null)).toBe('standard')
    expect(resolveHomeView(undefined, null)).toBe('standard')
  })

  it('gives Tide its horizon, and leaves the other looks on standard for now', () => {
    expect(resolveHomeView('tide-light', null)).toBe('horizon')
    expect(resolveHomeView('tide-dark', null)).toBe('horizon')
    for (const l of LOOKS.filter((x) => x.id !== 'tide')) {
      expect(resolveHomeView(`${l.id}-light`, null)).toBe('standard')
    }
  })

  it("lets the user's own choice win over the preset", () => {
    expect(resolveHomeView('tide-light', 'standard')).toBe('standard')
    expect(resolveHomeView('almanac-dark', 'horizon')).toBe('horizon')
    expect(resolveHomeView('zinc-light', 'horizon')).toBe('horizon')
  })
})

describe('looks stylesheet', () => {
  it('defines a light and a dark block for every look, and nothing else', () => {
    expect([...blocks.keys()].sort()).toEqual([...LOOK_THEME_NAMES].sort())
  })

  it.each(LOOK_THEME_NAMES)('%s defines every required token', (theme) => {
    const tokens = blocks.get(theme)
    expect(tokens, `missing block for ${theme}`).toBeDefined()
    for (const t of REQUIRED_TOKENS) expect(tokens!.has(t), `${theme} is missing --${t}`).toBe(true)
  })

  it.each(LOOK_THEME_NAMES)('%s meets WCAG AA contrast', (theme) => {
    const tokens = blocks.get(theme)!
    for (const [fg, bg, min] of CONTRAST_PAIRS) {
      const ratio = contrast(tokens.get(fg)!, tokens.get(bg)!)
      expect(ratio, `${theme}: --${fg} on --${bg} is ${ratio.toFixed(2)}:1, needs ${min}:1`).toBeGreaterThanOrEqual(min)
    }
  })

  // text-primary and text-accent read --primary-text / --accent-text (src/main.css),
  // which default to the fill. A look sets them only where its fill is too light for text.
  it.each(LOOK_THEME_NAMES)('%s: brand colours used as text meet WCAG AA', (theme) => {
    const tokens = blocks.get(theme)!
    for (const [textToken, fill] of [['primary-text', 'primary'], ['accent-text', 'accent']]) {
      const colour = tokens.get(textToken) ?? tokens.get(fill)!
      for (const surface of ['background', 'card', 'popover', 'muted']) {
        const ratio = contrast(colour, tokens.get(surface)!)
        expect(ratio, `${theme}: ${textToken} on --${surface} is ${ratio.toFixed(2)}:1, needs 4.5:1`).toBeGreaterThanOrEqual(4.5)
      }
    }
  })

  // switch.tsx: the off track is --input (at 80% over the surface in dark modes) with a
  // --switch-thumb thumb, which defaults to the text colour (src/main.css). A look whose
  // track is close to its text colour sets --switch-thumb: var(--background).
  it.each(LOOK_THEME_NAMES)('%s: switch thumb stands out from its track', (theme) => {
    const tokens = blocks.get(theme)!
    const ref = (tokens.get('switch-thumb') ?? 'var(--foreground)').match(/^var\(--([\w-]+)\)$/)
    const thumb = ref ? tokens.get(ref[1])! : tokens.get('switch-thumb')!
    const mix = (fill: string, under: string, alpha: number) =>
      '#' + [1, 3, 5].map((i) => Math.round(parseInt(fill.slice(i, i + 2), 16) * alpha + parseInt(under.slice(i, i + 2), 16) * (1 - alpha)).toString(16).padStart(2, '0')).join('')
    const track = theme.endsWith('-dark') ? mix(tokens.get('input')!, tokens.get('card')!, 0.8) : tokens.get('input')!
    const off = contrast(thumb, track)
    expect(off, `${theme}: off thumb on its track is ${off.toFixed(2)}:1, needs 3:1`).toBeGreaterThanOrEqual(3)
    const on = contrast(tokens.get('primary-foreground')!, tokens.get('primary')!)
    expect(on, `${theme}: on thumb on its track is ${on.toFixed(2)}:1, needs 3:1`).toBeGreaterThanOrEqual(3)
  })

  it('matches the swatches shown in the picker', () => {
    for (const l of LOOKS) {
      for (const mode of ['light', 'dark'] as const) {
        const tokens = blocks.get(`${l.id}-${mode}`)!
        expect(l.swatches[mode][0].toUpperCase()).toBe(tokens.get('background'))
        expect(l.swatches[mode][2].toUpperCase()).toBe(tokens.get('primary'))
      }
    }
  })
})

describe('wiring', () => {
  it('imports the looks stylesheet and reads fonts from the look variables', () => {
    expect(mainCss).toContain("@import './styles/looks.css';")
    expect(mainCss).toContain('font-family: var(--font-body);')
    expect(mainCss).toContain('font-family: var(--font-display);')
  })

  it('registers every look theme with the theme provider', () => {
    expect(mainTsx).toContain('...LOOK_THEME_NAMES')
  })
})
