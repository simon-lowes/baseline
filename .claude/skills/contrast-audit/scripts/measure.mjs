#!/usr/bin/env node
// Browser contrast measurement: renders each case from cases.mjs in every theme, with real
// hover and focus, and reports the WCAG contrast of what is actually painted.
//
//   node .claude/skills/contrast-audit/scripts/measure.mjs                  all cases, all themes
//   ... --themes dark              only themes whose name contains "dark" (comma-separated list)
//   ... --only "button|menu"       only cases whose id matches this regular expression
//   ... --json out.json            also write every measurement to a file
//   ... --compare before.json      show what changed against an earlier --json file
//   ... --url http://host:port/    use a dev server that is already running
//
// Exit code 1 when a case is below its threshold (cases marked info never fail). With
// --compare the exit code is about the change instead: 1 only when a case got worse and is
// below its threshold, so findings that were already there do not fail the run.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import { ROOT, filterThemes, themeNames } from './lib.mjs';
import { buildCases } from './cases.mjs';

const args = process.argv.slice(2);
const arg = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const THRESHOLD = { text: 4.5, placeholder: 4.5, border: 3, nontext: 3 };

const freePort = () => new Promise((done, fail) => {
  const s = createServer();
  s.once('error', fail);
  s.listen(0, () => { const { port } = s.address(); s.close(() => done(port)); });
});

/** Starts vite with placeholder Supabase settings (the app only needs them to be set). */
async function startDevServer() {
  const port = await freePort();
  // Run vite's own entry with node rather than through npx: killing an npx wrapper leaves
  // the real server running, and every audit would leak one.
  const viteBin = resolve(ROOT, 'node_modules/vite/bin/vite.js');
  if (!existsSync(viteBin)) throw new Error('vite is not installed. Run `npm ci` first, or pass --url.');
  const child = spawn(process.execPath, [viteBin, '--port', String(port), '--strictPort'], {
    cwd: ROOT,
    stdio: 'ignore',
    env: {
      ...process.env,
      VITE_SUPABASE_URL: process.env.VITE_SUPABASE_URL || 'https://placeholder.supabase.co',
      VITE_SUPABASE_ANON_KEY: process.env.VITE_SUPABASE_ANON_KEY || 'placeholder',
    },
  });
  const url = `http://localhost:${port}/`;
  for (let i = 0; i < 120; i++) {
    if (child.exitCode !== null) throw new Error('vite exited before it was ready. Try `npm run dev` to see why, or pass --url.');
    try { if ((await fetch(url)).ok) return { url, stop: () => child.kill() }; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  child.kill();
  throw new Error('vite did not answer within 60 seconds.');
}

async function launchBrowser() {
  let pw;
  try { pw = await import('playwright'); } catch { pw = await import('@playwright/test'); }
  try {
    return await pw.chromium.launch();
  } catch (first) {
    // The project's Playwright version may not have its own browser downloaded. Fall back to
    // a Chromium named in the environment, or the one cloud sessions ship with.
    const fallback = process.env.CONTRAST_AUDIT_CHROMIUM || '/opt/pw-browsers/chromium';
    if (!existsSync(fallback)) throw first;
    return pw.chromium.launch({ executablePath: fallback, args: ['--headless', '--no-sandbox'] });
  }
}

/** Runs inside the page: sets up a stage and a function that measures the element marked data-t. */
function installProbe() {
  const stage = document.createElement('div');
  stage.id = '__contrast_stage';
  stage.style.cssText = 'position:fixed;inset:0;z-index:2147483647;padding:60px';
  document.body.appendChild(stage);

  // Colours are painted onto a 1px canvas and read back, so oklch(), color-mix() and
  // translucent layers are resolved by the browser itself rather than by our own maths.
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const paint = (layers) => {
    ctx.clearRect(0, 0, 1, 1);
    for (const colour of layers) { ctx.fillStyle = colour; ctx.fillRect(0, 0, 1, 1); }
    return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3);
  };
  const luminance = ([r, g, b]) => {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const ratio = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
  // Every background from <html> down to the element, bottom layer first.
  const backgrounds = (el) => {
    const out = [];
    for (let e = el; e; e = e.parentElement) out.unshift(getComputedStyle(e).backgroundColor);
    return ['#fff', ...out];
  };

  window.__contrastMeasure = (kind) => {
    const target = stage.querySelector('[data-t]');
    if (kind === 'nontext') {
      const fg = stage.querySelector('[data-fg]');
      return ratio(paint(backgrounds(fg)), paint(backgrounds(fg.parentElement)));
    }
    if (kind === 'border') {
      return ratio(paint([...backgrounds(target.parentElement), getComputedStyle(target).borderTopColor]), paint(backgrounds(target)));
    }
    const behind = backgrounds(target);
    const colour = kind === 'placeholder' ? getComputedStyle(target, '::placeholder').color : getComputedStyle(target).color;
    return ratio(paint([...behind, colour]), paint(behind));
  };
}

async function measure(url, themes, cases) {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
    await page.goto(url, { waitUntil: 'networkidle' });
    // The app applies the stored theme shortly after load and would overwrite ours.
    await page.waitForTimeout(2500);
    // Colours animate for 200-300ms; without this a hover is measured mid-transition.
    await page.addStyleTag({ content: '*,*::before,*::after{transition:none!important;animation:none!important}' });
    await page.evaluate(installProbe);

    const results = {};
    for (const theme of themes) {
      await page.evaluate((t) => { document.documentElement.className = t; }, theme);
      for (const c of cases) {
        await page.evaluate(([surface, html]) => {
          const stage = document.getElementById('__contrast_stage');
          stage.className = surface;
          stage.innerHTML = html;
        }, [c.surface, c.html]);
        await page.mouse.move(0, 0);
        if (c.act === 'hover') await page.hover('#__contrast_stage [data-t]');
        if (c.act === 'focus') await page.focus('#__contrast_stage [data-t]');
        (results[c.id] ||= {})[theme] = await page.evaluate((k) => window.__contrastMeasure(k), c.kind || 'text');
      }
      if ((await page.evaluate(() => document.documentElement.className)) !== theme) {
        throw new Error(`the app changed the theme class while ${theme} was being measured; results would be wrong`);
      }
    }
    return results;
  } finally {
    await browser.close();
  }
}

function report(results, cases, before) {
  let failed = 0;
  let regressed = 0;
  const width = Math.max(...cases.map((c) => c.id.length)) + 2;
  console.log(`${'case'.padEnd(width)}${'min'.padEnd(7)}${'worst theme'.padEnd(20)}result`);
  for (const c of cases) {
    const need = THRESHOLD[c.kind || 'text'];
    const rows = Object.entries(results[c.id]);
    const [worstTheme, worst] = rows.reduce((a, b) => (a[1] <= b[1] ? a : b));
    const below = rows.filter(([, r]) => r < need);
    let verdict = `all ${rows.length} pass`;
    if (below.length) {
      verdict = `${c.info ? 'info, ' : ''}BELOW ${need} in ${below.length}: ` + below.map(([t, r]) => `${t} ${r.toFixed(2)}`).join(', ');
      if (!c.info) failed++;
    }
    console.log(`${c.id.padEnd(width)}${worst.toFixed(2).padEnd(7)}${worstTheme.padEnd(20)}${verdict}`);
    if (before?.[c.id]) {
      const changed = rows.filter(([t]) => before[c.id][t] !== undefined);
      const lower = changed.filter(([t, r]) => r < before[c.id][t] - 0.05);
      const higher = changed.filter(([t, r]) => r > before[c.id][t] + 0.05);
      // A drop only counts against the run when it leaves the case below its threshold.
      const harmful = lower.filter(([, r]) => r < need);
      const show = (list) => list.map(([t, r]) => `${t} ${before[c.id][t].toFixed(2)} -> ${r.toFixed(2)}`).join(', ');
      if (harmful.length && !c.info) regressed++;
      if (harmful.length) console.log(`${''.padEnd(width)}  WORSE and below ${need} in ${harmful.length}: ${show(harmful)}`);
      const harmless = lower.filter(([, r]) => r >= need);
      if (harmless.length) console.log(`${''.padEnd(width)}  lower than before but still passing in ${harmless.length}: ${show(harmless)}`);
      if (higher.length) console.log(`${''.padEnd(width)}  higher than before in ${higher.length}: ${show(higher)}`);
    }
  }
  return { failed, regressed };
}

const themes = filterThemes(themeNames(), arg('--themes'));
const only = arg('--only') ? new RegExp(arg('--only'), 'i') : null;
const cases = buildCases().filter((c) => !only || only.test(c.id));
if (!themes.length || !cases.length) {
  console.error('Nothing to measure: the --themes or --only filter matched nothing.');
  process.exit(2);
}

const server = arg('--url') ? { url: arg('--url'), stop: () => {} } : await startDevServer();
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { server.stop(); process.exit(130); });
let outcome;
try {
  const target = new URL(server.url);
  target.searchParams.set('e2e', 'true'); // dev-only test mode: renders the app shell without a backend
  const results = await measure(target.href, themes, cases);
  if (arg('--json')) writeFileSync(arg('--json'), JSON.stringify(results, null, 1));
  const before = arg('--compare') ? JSON.parse(readFileSync(arg('--compare'), 'utf8')) : null;
  outcome = report(results, cases, before);
  console.log(`\n${cases.length} cases x ${themes.length} themes. ` +
    (outcome.failed ? `${outcome.failed} case(s) below threshold.` : 'Nothing below threshold.') +
    (before ? ` ${outcome.regressed} case(s) made worse by the change.` : ''));
} finally {
  server.stop();
}
process.exit((arg('--compare') ? outcome.regressed : outcome.failed) ? 1 : 0);
