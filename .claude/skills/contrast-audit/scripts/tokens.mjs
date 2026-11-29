#!/usr/bin/env node
// Static token-pair check: reads the theme tokens from the stylesheets and reports
// every text/surface pair below its threshold. No browser, runs in well under a second.
// It cannot see hover states, tints or anything composited; use measure.mjs for those.
//
//   node .claude/skills/contrast-audit/scripts/tokens.mjs [--themes dark,zinc] [--all]
import { contrast, filterThemes, themeTokens } from './lib.mjs';

const args = process.argv.slice(2);
const arg = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };

/** [text token, surface token, minimum ratio] */
const PAIRS = [
  ['--foreground', '--background', 4.5],
  ['--card-foreground', '--card', 4.5],
  ['--popover-foreground', '--popover', 4.5],
  ['--foreground', '--muted', 4.5],
  ['--muted-foreground', '--background', 4.5],
  ['--muted-foreground', '--card', 4.5],
  ['--muted-foreground', '--muted', 4.5],
  ['--primary-foreground', '--primary', 4.5],
  ['--accent-foreground', '--accent', 4.5],
  ['--secondary-foreground', '--secondary', 4.5],
  ['--destructive-foreground', '--destructive', 4.5],
  ...['--background', '--card', '--popover', '--muted'].flatMap((s) => [
    ['--destructive', s, 4.5],
    ['--primary-text', s, 4.5],
    ['--accent-text', s, 4.5],
  ]),
];

const tokens = themeTokens();
const names = filterThemes(Object.keys(tokens), arg('--themes'));
let failures = 0;
for (const [fg, bg, min] of PAIRS) {
  const rows = names
    .map((n) => [n, tokens[n][fg], tokens[n][bg]])
    .filter(([, a, b]) => a && b && !a.includes('color-mix') && !b.includes('color-mix'))
    .map(([n, a, b]) => [n, contrast(a, b)]);
  const bad = rows.filter(([, r]) => r < min);
  failures += bad.length;
  const label = `${fg.slice(2)} on ${bg.slice(2)}`.padEnd(40);
  if (bad.length) console.log(`${label} BELOW ${min}: ` + bad.map(([n, r]) => `${n} ${r.toFixed(2)}`).join(', '));
  else if (args.includes('--all')) console.log(`${label} all ${rows.length} pass (min ${Math.min(...rows.map(([, r]) => r)).toFixed(2)})`);
}
console.log(failures ? `\n${failures} pair(s) below threshold across ${names.length} themes.` : `All token pairs pass in ${names.length} themes.`);
process.exit(failures ? 1 : 0);
