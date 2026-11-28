/**
 * Dark Variant Tests
 *
 * Static analysis of how Tailwind's `dark:` variant is wired to the themes.
 * Themes are next-themes classes on <html> named `<id>-light` / `<id>-dark`;
 * there is never a bare `dark` class. `dark:` once keyed on `.dark`, so every
 * `dark:` utility in the app was silently inert. These tests fail if the
 * variant and the theme names drift apart again.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const SRC = resolve(__dirname, '..', '..');
const mainCss = readFileSync(resolve(SRC, 'main.css'), 'utf-8');
const mainTsx = readFileSync(resolve(SRC, 'main.tsx'), 'utf-8');

const variant = mainCss.match(/@custom-variant\s+dark\s+\(([^;]+)\);/)?.[1] ?? '';

describe('dark: variant', () => {
  it('is declared once', () => {
    expect(mainCss.match(/@custom-variant\s+dark\b/g)).toHaveLength(1);
  });

  it('matches the <id>-dark theme class on <html>', () => {
    expect(variant).toContain('html[class$="-dark"]');
  });

  it('does not depend on a bare .dark class', () => {
    expect(variant).not.toMatch(/\.dark\b/);
    // No stylesheet rule should key on a bare .dark class either
    expect(mainCss).not.toMatch(/(^|[\s,])\.dark[\s,{:]/m);
  });

  it('theme provider registers suffixed themes only', () => {
    const names = [...mainTsx.matchAll(/'([a-z]+-(?:light|dark))'/g)].map((m) => m[1]);
    expect(names.some((n) => n.endsWith('-dark'))).toBe(true);
    // A theme called exactly "dark" or "light" would not match the variant
    expect(mainTsx).not.toMatch(/['"](dark|light)['"]\s*,/);
  });
});
