/**
 * Classic Theme Contrast Tests
 *
 * Static analysis of the theme tokens in main.css (the looks have their own
 * checks in looks.test.ts).
 *
 * - Red text (`text-destructive`) must be readable on every surface, and text
 *   on a red fill must be readable too. The dark themes once inherited the
 *   light-mode red, which was about 3.3:1 on dark cards.
 * - Text on the brand fill must be readable: primary buttons, and the accent
 *   fill behind hovered buttons and focused menu items. Three light themes
 *   once put white text on a fill too light for it (orange-light was 2.7:1).
 * - The same must hold when a primary button is hovered. The stock hover lets
 *   10% of the surface show through, which lightens the fill on a light theme.
 * - The brand colour used as text (`text-primary`, via --primary-text) must be
 *   readable on every surface. Bright brand colours need a deeper text shade.
 * - Body and muted text must be readable on every surface they sit on.
 * - A switch's thumb must stand out from its track (3:1), off and on.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { oklchToHex, parseOklch } from '../color-utils';

const mainCss = readFileSync(resolve(__dirname, '..', '..', 'main.css'), 'utf-8');

const AA = 4.5;

function block(selector: string): Record<string, string> {
  const start = mainCss.indexOf(`\n${selector} {`);
  if (start === -1) return {};
  const body = mainCss.slice(start, mainCss.indexOf('\n}', start));
  return Object.fromEntries([...body.matchAll(/^\s*(--[\w-]+):\s*([^;]+);/gm)].map((m) => [m[1], m[2].trim()]));
}

const root = block(':root');
const themeNames = [...mainCss.matchAll(/^\.([a-z]+-(?:light|dark)) \{/gm)].map((m) => m[1]);

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const hexA = oklchToHex(a);
  const hexB = oklchToHex(b);
  if (!hexA || !hexB) throw new Error(`cannot convert ${a} / ${b}`);
  const [hi, lo] = [luminance(hexA), luminance(hexB)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('destructive colour contrast', () => {
  it('finds the classic themes', () => {
    expect(themeNames.length).toBeGreaterThanOrEqual(20);
  });

  it('every dark theme defines its own destructive colours', () => {
    for (const name of themeNames.filter((n) => n.endsWith('-dark'))) {
      const tokens = block(`.${name}`);
      expect(tokens['--destructive'], name).toBeDefined();
      expect(tokens['--destructive-foreground'], name).toBeDefined();
    }
  });

  it.each(themeNames)('%s: red text and text on red meet WCAG AA', (name) => {
    const t = { ...root, ...block(`.${name}`) };
    for (const surface of ['--background', '--card', '--popover', '--muted']) {
      expect(contrast(t['--destructive'], t[surface]), `destructive on ${surface}`).toBeGreaterThanOrEqual(AA);
    }
    expect(contrast(t['--destructive-foreground'], t['--destructive']), 'foreground on destructive').toBeGreaterThanOrEqual(AA);
  });
});

describe('brand fill contrast', () => {
  it.each(themeNames)('%s: text on the primary and accent fills meets WCAG AA', (name) => {
    const t = { ...root, ...block(`.${name}`) };
    expect(contrast(t['--primary-foreground'], t['--primary']), 'primary-foreground on primary').toBeGreaterThanOrEqual(AA);
    expect(contrast(t['--accent-foreground'], t['--accent']), 'accent-foreground on accent').toBeGreaterThanOrEqual(AA);
  });
});

/** Resolves a token that may point at another token, e.g. `var(--primary)`. */
function resolveToken(t: Record<string, string>, key: string): string {
  const ref = t[key]?.match(/^var\((--[\w-]+)\)$/);
  return ref ? resolveToken(t, ref[1]) : t[key];
}

/** Hex of `fill` at `alpha` over `surface`, composited in sRGB as a browser does. */
function over(fill: string, surface: string, alpha: number): string {
  const [f, s] = [oklchToHex(fill), oklchToHex(surface)];
  if (!f || !s) throw new Error(`cannot convert ${fill} / ${surface}`);
  const channel = (i: number) =>
    Math.round(parseInt(f.slice(i, i + 2), 16) * alpha + parseInt(s.slice(i, i + 2), 16) * (1 - alpha))
      .toString(16)
      .padStart(2, '0');
  return `#${channel(1)}${channel(3)}${channel(5)}`;
}

function contrastHex(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** The fill of a hovered primary button, as a hex colour on the given surface. */
function hoverFill(t: Record<string, string>, surface: string): string {
  const hover = t['--primary-hover'];
  const primary = t['--primary'];
  const solid = hover.match(/^color-mix\(in oklab, var\(--primary\) (\d+)%, (black|white)\)$/);
  if (solid) {
    // In OKLab black is (0, 0, 0) and white is (1, 0, 0), so the mix scales chroma
    // by the factor and moves lightness towards 0 or 1.
    const k = Number(solid[1]) / 100;
    const c = parseOklch(primary);
    if (!c) throw new Error(`cannot parse ${primary}`);
    const l = c.l * k + (solid[2] === 'white' ? 1 - k : 0);
    const hex = oklchToHex(`oklch(${l.toFixed(4)} ${(c.c * k).toFixed(4)} ${c.h})`);
    if (!hex) throw new Error(`cannot convert hover of ${primary}`);
    return hex;
  }
  const seeThrough = hover.match(/^color-mix\(in oklab, var\(--primary\) (\d+)%, transparent\)$/);
  if (!seeThrough) throw new Error(`unrecognised --primary-hover: ${hover}`);
  return over(primary, surface, Number(seeThrough[1]) / 100);
}

describe('primary button hover', () => {
  it.each(themeNames)('%s: button text stays readable on the hover fill', (name) => {
    const t = { ...root, ...block(`.${name}`) };
    const text = oklchToHex(t['--primary-foreground']);
    if (!text) throw new Error('cannot convert primary-foreground');
    for (const surface of ['--background', '--card']) {
      expect(contrastHex(text, hoverFill(t, t[surface])), `hover on ${surface}`).toBeGreaterThanOrEqual(AA);
    }
  });
});

describe('brand colour as text', () => {
  it('text-primary and text-accent use the text-safe tokens', () => {
    expect(mainCss).toMatch(/--text-color-primary:\s*var\(--primary-text\)/);
    expect(mainCss).toMatch(/--text-color-accent:\s*var\(--accent-text\)/);
  });

  it.each(themeNames)('%s: brand text meets WCAG AA on every surface', (name) => {
    const t = { ...root, ...block(`.${name}`) };
    for (const token of ['--primary-text', '--accent-text']) {
      const brandText = resolveToken(t, token);
      for (const surface of ['--background', '--card', '--popover', '--muted']) {
        expect(contrast(brandText, t[surface]), `${token.slice(2)} on ${surface}`).toBeGreaterThanOrEqual(AA);
      }
    }
  });
});

describe('body and muted text', () => {
  /** [text token, surface token] */
  const PAIRS: [string, string][] = [
    ['--foreground', '--background'],
    ['--foreground', '--muted'],
    ['--card-foreground', '--card'],
    ['--popover-foreground', '--popover'],
    ['--secondary-foreground', '--secondary'],
    ['--muted-foreground', '--background'],
    ['--muted-foreground', '--card'],
    ['--muted-foreground', '--muted'],
  ];

  it.each(themeNames)('%s: text meets WCAG AA on its surfaces', (name) => {
    const t = { ...root, ...block(`.${name}`) };
    for (const [text, surface] of PAIRS) {
      expect(contrast(t[text], t[surface]), `${text.slice(2)} on ${surface.slice(2)}`).toBeGreaterThanOrEqual(AA);
    }
  });
});

describe('switch thumb', () => {
  // switch.tsx: the off track is --input (at 80% over the surface in dark themes) with a
  // --switch-thumb thumb; the on track is --primary with a --primary-foreground thumb.
  const NON_TEXT = 3;

  it.each(themeNames)('%s: thumb stands out from the track, off and on', (name) => {
    const t = { ...root, ...block(`.${name}`) };
    const thumb = oklchToHex(resolveToken(t, '--switch-thumb'));
    const track = name.endsWith('-dark') ? over(t['--input'], t['--card'], 0.8) : oklchToHex(t['--input']);
    if (!thumb || !track) throw new Error('cannot convert switch colours');
    expect(contrastHex(thumb, track), 'off: switch-thumb on input').toBeGreaterThanOrEqual(NON_TEXT);
    expect(contrast(t['--primary-foreground'], t['--primary']), 'on: primary-foreground on primary').toBeGreaterThanOrEqual(NON_TEXT);
  });
});
