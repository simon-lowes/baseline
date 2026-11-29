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
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { oklchToHex } from '../color-utils';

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
