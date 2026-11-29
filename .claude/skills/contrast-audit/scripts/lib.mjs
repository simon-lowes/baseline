// Shared helpers for the contrast audit: where the repo is, which themes exist,
// and the colour maths used by the static token check.
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
export const read = (rel) => readFileSync(resolve(ROOT, rel), 'utf8');

/** Every theme class the app can put on <html>: classic colours and the looks, light and dark. */
export function themeNames() {
  const classic = [...new Set([...read('src/main.tsx').matchAll(/'([a-z]+-(?:light|dark))'/g)].map((m) => m[1]))];
  const looks = existsSync(resolve(ROOT, 'src/lib/looks.ts'))
    ? [...read('src/lib/looks.ts').matchAll(/^\s+id: '([a-z]+)'/gm)].flatMap((m) => [`${m[1]}-light`, `${m[1]}-dark`])
    : [];
  return [...classic, ...looks];
}

/** Keeps the themes whose name contains any of the comma-separated filters ("dark", "zinc,instrument"). */
export function filterThemes(names, filter) {
  if (!filter) return names;
  const parts = filter.split(',').map((s) => s.trim()).filter(Boolean);
  return names.filter((n) => parts.some((p) => n.includes(p)));
}

// --- colour maths (static check only; the browser measurement reads real pixels) ---

function toRgb(colour) {
  if (colour.startsWith('#')) {
    const h = colour.length === 4 ? [...colour.slice(1)].map((x) => x + x).join('') : colour.slice(1);
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  }
  const m = colour.match(/oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)/);
  if (!m) throw new Error(`cannot parse colour: ${colour}`);
  const [L, C, H] = m.slice(1).map(Number);
  const a = C * Math.cos((H * Math.PI) / 180);
  const b = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const mm = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const lin = [
    4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * mm + 1.707614701 * s,
  ];
  // Out-of-gamut colours are clipped per channel. Browsers map them slightly
  // differently, so a very saturated colour can differ from the browser by a few tenths.
  return lin.map((v) => {
    const c = Math.min(1, Math.max(0, v));
    return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
  });
}

function luminance(colour) {
  const [r, g, b] = toRgb(colour).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio of two opaque colours (hex or oklch()). */
export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Token maps per theme, with :root defaults filled in and var(--x) references resolved. */
export function themeTokens() {
  const main = read('src/main.css');
  const looks = existsSync(resolve(ROOT, 'src/styles/looks.css')) ? read('src/styles/looks.css') : '';
  const parse = (body) => Object.fromEntries([...body.matchAll(/^\s*(--[\w-]+):\s*([^;]+);/gm)].map((m) => [m[1], m[2].trim()]));
  const block = (src, sel) => {
    const i = src.indexOf(`\n${sel} {`);
    return i < 0 ? {} : parse(src.slice(i, src.indexOf('\n}', i)));
  };
  const root = block(main, ':root');
  const out = {};
  for (const m of main.matchAll(/^\.([a-z]+-(?:light|dark)) \{/gm)) out[m[1]] = { ...root, ...block(main, `.${m[1]}`) };
  for (const m of looks.matchAll(/^html\.([a-z]+-(?:light|dark)) \{/gm)) out[m[1]] = { ...root, ...block(looks, `html.${m[1]}`) };
  const resolveVar = (t, key, depth = 0) => {
    const ref = t[key]?.match(/^var\((--[\w-]+)\)$/);
    return ref && depth < 5 ? resolveVar(t, ref[1], depth + 1) : t[key];
  };
  for (const t of Object.values(out)) for (const k of Object.keys(t)) t[k] = resolveVar(t, k);
  return out;
}
