---
name: contrast-audit
description: Measure WCAG colour contrast in Baseline across every theme (20 classic, 24 look modes) in a real browser, including hover and focus states, and compare before and after a change. Use this whenever a change touches colours, theme tokens, `src/main.css`, `src/styles/looks.css`, `dark:` classes, a look, or the shared components in `src/components/ui`, and whenever the user asks whether something is readable, accessible, AA-compliant or low-contrast, wants a theme or look checked, or reports text that is hard to read. Use it before claiming any colour change is safe, even when the user did not ask for an audit.
---

# Contrast audit

Baseline has 44 themes and most colour bugs only show in a few of them, often only on hover. Reading token values does not find these: translucent fills, `color-mix()`, hover variants and class ordering all change what is painted. This skill measures what the browser actually paints.

Two scripts, both in `scripts/` next to this file. Run them from the repository root.

## 1. Fast static check (under a second)

```bash
node .claude/skills/contrast-audit/scripts/tokens.mjs
```

Reads the theme tokens from the stylesheets and reports every text/surface pair below 4.5:1. Add `--all` to list passing pairs with their lowest ratio, and `--themes dark,zinc` to keep only themes whose name contains one of those words (`zinc-light` matches exactly one theme).

Use it first, and while iterating on token values. It cannot see hover states, tints, opacity or anything composited, so it is never enough alone for a component change.

## 2. Browser measurement (about a minute)

```bash
node .claude/skills/contrast-audit/scripts/measure.mjs
```

Starts its own dev server (and stops it when done), renders each case from `scripts/cases.mjs` in every theme with real hover and focus, and prints one line per case: the lowest ratio, the theme it occurs in, and any themes below the threshold.

| Option | Effect |
|---|---|
| `--themes dark` | only themes whose name contains the text; comma-separated for several |
| `--only "button\|menu"` | only cases whose id matches the regular expression |
| `--json out.json` | also save every measurement, as `{ "case id": { "theme": ratio } }` |
| `--compare before.json` | show what changed against a saved run |
| `--url http://localhost:5173/` | use a dev server that is already running |

The options combine: `--compare` works with `--json` (to keep the after-run) and with `--themes` / `--only` against a full baseline, since only the measurements present in both are compared.

Needs `npm ci` to have been run. If the browser will not launch, set `CONTRAST_AUDIT_CHROMIUM` to a Chromium executable.

Thresholds: 4.5:1 for text and placeholders, 3:1 for borders and other non-text parts (WCAG 2.x AA). Exit code is 1 when a case is below its threshold, so a plain run on unchanged code exits 1 whenever the app has an open finding. That is a report, not a broken script; do not chain it with `&&` or `set -e`. Cases marked `info` are reported but never fail; they are known design choices, such as the subtle field borders.

## Before/after workflow

This is the main use. A change to a shared token or component can improve one theme and break another, so measure both sides rather than reasoning about it.

1. On the code before the change (stash, or check out the base commit), save a baseline. Put it outside the repository so it is not committed. Expect exit code 1 here if anything is already below its threshold:
   ```bash
   node .claude/skills/contrast-audit/scripts/measure.mjs --json /tmp/contrast-before.json
   ```
2. Make the change.
3. Measure again against the baseline, keeping the after-run too:
   ```bash
   node .claude/skills/contrast-audit/scripts/measure.mjs --compare /tmp/contrast-before.json --json /tmp/contrast-after.json
   ```

With `--compare`, a case that moved gets extra lines under it, each listing the themes with both numbers:

- `WORSE and below 4.5 in N` (or `below 3`): the change lowered it and it now fails. This is what the change broke.
- `lower than before but still passing in N`: went down, still fine. Mention it; it is not a failure.
- `higher than before in N`: improved.

The exit code then judges the change only: 1 when some case is `WORSE and below`. Findings that were already there are still printed on the case's main line but do not fail the run.

Run every theme for the final answer. A token changed inside one theme's block can only move that theme, so while iterating a narrowed run (`--themes zinc-light --only "muted|placeholder"`) takes seconds; the full run is the proof that nothing else moved.

Report results to the user as before and after numbers for the themes that changed, and say plainly which findings were already present.

### When the answer is "not safe": find the nearest value that is

"Is this colour safe?" is usually followed by "what is the closest one that is?", so answer both. Step the token towards the old value, checking each candidate with the static script, which takes under a second:

```bash
node .claude/skills/contrast-audit/scripts/tokens.mjs --all --themes zinc-light
```

Then confirm the chosen value with a narrowed browser run against the baseline, because tints and hover states can sit lower than the plain token pairs. Leave some margin above the threshold: a value that lands on 4.50 statically can measure 4.4 in the browser.

## Adding or changing cases

A case is one element on one surface, optionally hovered or focused. Edit `scripts/cases.mjs`; the comment at the top describes the fields. Add a case when:

- a component or call site has its own colour classes that the existing cases do not cover (a custom hover, a tinted panel, text on an unusual surface);
- the user reports a specific element as hard to read. Reproduce it as a case first, so the fix is measured.

Copy the element's real class string and put it on the surface it really sits on. A translucent fill over a card measures differently from the same fill over the page background, so nest the same layers the app has.

Things that make a case measure the wrong thing:

- **Classes that do not exist.** Tailwind only generates a utility that appears somewhere it scans. `.claude/` is excluded from that scan on purpose (`@source not` in `src/main.css`), so a class written only in `cases.mjs` produces no CSS and the element silently renders without it. Use classes that exist in `src/`. A ratio that looks impossible (white text reported at 18:1 on a "red" button) usually means the fill class was never generated.
- **Removed classes that linger.** A running dev server keeps utilities it generated earlier. The script starts a fresh server each run, which avoids this; with `--url`, restart the server after removing a class.
- **Component class strings.** Shared components are read from `src/components/ui` at run time by a marker substring. If a component's classes change, the script stops with a message naming the marker; update the marker in `cases.mjs`.

## Reading results sensibly

- A hover result lower than its resting state is the usual culprit: a hover that adds a translucent fill, or one that changes the fill but not the text colour.
- Fix at the token level when the pair is wrong everywhere it is used, and at the call site when one element combines classes badly. `CLAUDE.md` describes the brand colour tokens (`--primary-text`, `--accent-text`, `--primary-hover`) that exist for this.
- The static check and the browser can differ by a few tenths for very saturated colours, because out-of-gamut colours are mapped differently. Trust the browser.
- Decoration and disabled controls are exempt from the thresholds. Say so rather than "fixing" them, unless asked.
- The repository's tests (`src/lib/__tests__/theme-contrast.test.ts` for the classic themes, `looks.test.ts` for the looks) guard a fixed list of token pairs on every run. They do not cover hover states, tints, or any pair not on their list, so a passing test run does not show a colour change is safe; run them, and measure as well. When a new kind of finding is fixed, add its pair to those tests so it stays fixed.

## What this does not cover

It measures isolated elements, not whole screens. For "does this screen look right", drive the app as well: start vite with placeholder `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, open `/?e2e=true`, and set `localStorage['baseline-theme']` to the theme before load. Setting the class on `<html>` straight after load is overwritten when the app applies its stored theme about a second later.
