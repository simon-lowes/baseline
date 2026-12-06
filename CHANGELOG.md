# Changelog

All notable changes to **Baseline** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- **`contrast-audit` skill for Claude Code** — `.claude/skills/contrast-audit/` packages the contrast measurement used for the recent theme fixes. `scripts/measure.mjs` starts a dev server, renders 37 cases (buttons, menu items, fields, tabs, switches, body, muted, red and brand text on each surface and tint) in all 44 themes with real hover and focus, and reports the WCAG ratio of what the browser paints; `--json` and `--compare` give a before/after view of a change. `scripts/tokens.mjs` is a sub-second static check of token pairs. `SKILL.md` covers the workflow, adding cases and the pitfalls. Tailwind no longer scans `.claude/` (`@source not` in `src/main.css`), so class names in the audit's markup cannot leak into the app's stylesheet. `theme-contrast.test.ts` now also checks body and muted text on every surface for the classic themes, a gap a trial run of the skill found (a too-light muted grey passed the tests)
- **Horizon home view** — first alternative in a new "home view" slot, and the default for the Tide look. The tracker screen leads with the last 14 days drawn as a tide above and below your usual level: the usual is one line across the drawing, past days use their daily mean, today uses the latest entry, and a day with no entry is a gap. A plain sentence says where today sits ("A little above your usual today."). With Horizon on, the app opens on your main tracker instead of the tracker list, which stays one tap away. Any look or classic theme can switch it on under "Home view" in the look picker (saved on the device). It needs the 1-10 level, so custom-field trackers are unchanged. Maths in `src/lib/horizon.ts`, drawing in `HorizonView.tsx`, colours from the active look's chart tokens
- **Twelve looks, chosen in onboarding or any time** — the redesign directions (Still Water, Paper Journal, Tide, Soft Clay, Clinic Notes, Body Map, Quilt, Companion, Night Shift, Almanac, Garden, Instrument) are selectable looks: a palette, typefaces and corner radius each, in light and dark. They reuse the existing theme machinery (`<id>-light` / `<id>-dark` classes, saved in the `theme_color` preference), so there is no schema change. New "Choose your look" dialog (`LookPicker.tsx`) opens from the welcome screen and from the palette menu, and applies at once. A look's fonts load from Google Fonts only when that look is in use. The classic colour themes stay as they were under "Classic". Registry in `src/lib/looks.ts`, tokens in `src/styles/looks.css`; `looks.test.ts` checks every look for WCAG AA contrast in both modes and keeps registry, stylesheet and theme provider in step
- **Quick-log keys** — first swappable part of the interface (the "log control" slot). With a look active, the tracker screen shows ten level keys: tap a level, then Save, with Undo on the confirmation; "Add detail" opens the full form with the level already set. The card states the level against your usual ("6 is moderate, 1.2 above your usual 4.8"), using a 90-day mean once there are five entries (`src/lib/baseline.ts`). Classic themes keep the full form, so existing users see no change; either style can be chosen under "How you log" in the picker (saved on the device). Trackers built from custom fields keep their own form. A quick entry saves with no category, which the full form still requires

### Fixed

- **Switch thumb is visible in light themes** — the thumb was near-white in every light theme: 1.35 to 1.48:1 against the pale off track in the nine classic light themes, and 2.0 to 2.7:1 against the bright on track in amber, cyan and orange light (a control's parts need 3:1). The thumb now takes the contrasting colour in every theme, as it already did in dark themes: off, a new `--switch-thumb` token that defaults to the text colour (dark thumb on a pale track, light thumb on a dark one); on, `--primary-foreground`. Both high-contrast themes and the Soft Clay look, whose track is as dark as their text, set `--switch-thumb` to the background colour instead. Off is now 3.2:1 or better in all 44 themes (11.6:1 or better in the classic light themes) and on is 4.6:1 or better. The looks' light modes already passed but change with the rule: eleven of the twelve get a dark off thumb in place of a pale one. `theme-contrast.test.ts` and `looks.test.ts` check the thumb against its track, off and on
- **Readable accent bullets in the looks** — the sparkle bullets on the empty tracker screen use the accent colour, which was too light as an icon or text colour in eight looks' light modes (Instrument 2.4:1 on its background, Still Water 2.8:1, Almanac 3.3:1; Companion, Garden, Soft Clay, Body Map and Night Shift between 3.9 and 4.4:1 on their muted surface). Those looks now set `--accent-text`, a deeper shade of the same hue, so `text-accent` is at least 4.6:1 on background, card, popover and muted. The accent fills are unchanged. `looks.test.ts` and `theme-contrast.test.ts` now check the brand colours used as text (`--primary-text`, `--accent-text`, falling back to the fill) on every surface
- **Brand colour stays readable as text and on hover** — two gaps in the classic themes, fixed without changing any brand fill. (1) Primary buttons lost contrast on hover in light themes, because the stock hover lets 10% of the surface show through and so lightens the fill: white text fell to 3.9:1 in zinc-light (the default), 4.0:1 in nature-light, 4.1:1 in rose-light and 4.4:1 in violet-light. The hover fill is now a token, `--primary-hover`; light themes with white button text darken the fill by 12% instead (zinc, nature, rose, violet, indigo, plum), indigo-dark lightens it, and every other theme and look keeps the stock hover. (2) The brand colour used as text or an icon colour was 2.0:1 in amber-light, 2.2:1 in cyan-light and 2.7:1 in orange-light. `text-primary` and `text-accent` now read `--primary-text` / `--accent-text`, which default to the brand colour; themes set a deeper shade of the same hue where the brand colour is too light for text (amber, cyan, orange light) or falls short on muted and tinted surfaces (zinc, nature, rose, violet light; indigo and plum dark; Night Shift light). Fills, borders and rings are unchanged. A custom accent colour replaces the text shade too. The header and sign-in "i" info buttons fill with the brand colour on hover (brand text on a 20% tint was as low as 3.6:1), and the required marker on the entry form's location label is red like the other required markers. `theme-contrast.test.ts` now checks button text on the hover fill and brand text on every surface for each classic theme
- **Readable text on brand fills and red text in the looks** — three classic light themes put white text on a brand fill too light for it, which affected primary buttons and every accent hover (outline and ghost buttons, focused menu items): orange-light was 2.7:1, rose-light 4.1:1, nature-light 4.2:1. Orange-light now uses dark text on its orange (6.3:1), like amber and cyan; nature-light and rose-light get a slightly deeper fill (`oklch(0.52 0.15 155)`, `oklch(0.56 0.18 350)`; 4.7:1 and 4.9:1). Red text in five looks' light modes was too light for some of their surfaces (Instrument 4.34:1 on its background; Soft Clay, Night Shift, Almanac and Garden on muted or tinted surfaces): Instrument's red is now `#961E18`, the other four `#A3221B`. The classic light red moves one more step (`oklch(0.52 0.22 25)`) so red text on its own tint clears 4.5:1 in rose-light. The light/dark mode tooltip's second line used muted grey on the brand fill; it now uses the tooltip's text colour. `looks.test.ts` also checks red text on background, card and muted; `theme-contrast.test.ts` (renamed from `destructive-contrast.test.ts`) also checks text on the primary and accent fills for every classic theme
- **Readable red in dark themes, and on hover** — the nine classic dark themes inherited the light-mode `--destructive`, so red text (delete actions, error messages, the danger zone, required-field asterisks) was about 3.3:1 on dark surfaces. They now define `--destructive: oklch(0.70 0.19 22)` with a dark `--destructive-foreground`; red text is 5.4:1 or better on every surface and white-on-red buttons stay above 6:1. The light-mode red is a touch darker (`oklch(0.53 0.22 25)`, was 0.55) so red text on its own tint and on muted surfaces clears 4.5:1. Hover and focus fixes in every theme: the swipe Edit and Delete actions keep their text colour on hover (Edit was 1.05:1); Delete in the tracker card menu and the long-press menu highlights with a red tint instead of the accent colour (red on accent was about 1:1); long-press Edit Fields switches to the accent text colour. Destructive menu items use the same 10% focus tint in light and dark (the stock 20% dark tint dropped six looks below AA). New contrast test (now `theme-contrast.test.ts`) checks red-on-surface and text-on-red for every classic theme
- **`dark:` styles now apply in dark themes** — the Tailwind variant was keyed on a `.dark` class that is never set (themes are next-themes classes named `<id>-dark` on `<html>`), so every `dark:` utility was inert. The variant in `src/main.css` now matches any `<id>-dark` theme class (classic colours, high contrast, and the looks). Effect in dark themes: hard-coded status colours (amber "Pending sync" badge, insight cards, green/red notices in auth, account deletion and diagnostics) use their dark tones instead of light-mode ones; destructive buttons and badges have readable white-on-red; the off switch thumb is visible; inactive tabs are dimmed and the active tab is outlined. Stock shadcn dark overrides that clash with Baseline's tokens were removed rather than switched on: the translucent `--input` fill on inputs, textareas, selects, OTP slots, checkboxes and outline buttons (greys out high-contrast fields, lowers placeholder contrast), and the dark hover on outline/ghost buttons (dark text on a dark hover, about 1.2:1), so those look as they always have. Destructive buttons get a dark hover (`dark:hover:bg-destructive/50`); high-contrast dark keeps a black off-switch thumb. Chart theme colours (`ChartConfig.theme.dark`) use the same selector. Removed the unused `.dark` token block. New `dark-variant.test.ts` keeps the variant and theme names in step
- **Dokploy build fixed** — new `nixpacks.toml` pins Node 22.23.3 (was Nixpacks' bundled 22.11.0). Vite 8's rolldown native binding needs Node >=22.12, so npm skipped it and every deploy since the Vite 8 upgrade failed with "Cannot find native binding". `engines.node` now `>=22.12.0`

### Changed

- **Remove Claude GitHub Actions from CI** — deleted `claude.yml`, the stale duplicate `claude-chores.yml`, and the `claude-review` job in `dependabot-auto-merge.yml`; they had failed on every PR since July (expired OAuth token) and nothing gated on them. Auto-merge relies on branch protection (CodeQL + smoke) alone

### Security

- **minimatch 11.0.4 → 11.0.10 and glob 14.0.3 → 14.0.7** (Dependabot alerts #84, #86, #87, #88, #92). New advisories hit the versions the existing overrides pinned: minimatch up to 11.0.7 (GHSA-cf2h-pxjq-68xw, high: quadratic compile time; GHSA-c859-jr93-m5j4; GHSA-hqmv-qgp3-jx75) and glob up to 14.0.5 (GHSA-qxr8-q827-836c, GHSA-c6wh-w8c3-cv3g). Both overrides move to the latest patch release in the same major; `npm audit` is clean and the service worker still precaches the same 19 entries.
- **minimatch 10 → 11.0.4 under typescript-eslint** (Dependabot alert #81, GHSA-g3hv-75wg-m249). The advisory now covers only minimatch 7–10.x, and the only copy in that range was the one `@typescript-eslint/typescript-estree` pulls in, so a scoped override (`"@typescript-eslint/typescript-estree": { "minimatch": "11.0.4" }`) clears it. typescript-estree only calls `minimatch(path, pattern, { dot: true })`, which 11 keeps; minimatch 11 drops `makeRe` and `AST`, which nothing here uses. Remove the override once typescript-eslint depends on minimatch 11.
- **glob 11 → 14.0.3 under workbox-build** (Dependabot alert #80, GHSA-3g3m-2fjr-6pw4). `workbox-build` pins `glob@^11`, and the fix is only released in 14.x, so an npm override (`"workbox-build": { "glob": "14.0.3" }`) moves it. workbox-build only calls `globSync(pattern, { cwd, follow, ignore })`, which glob 14 keeps, and the generated `sw.js` is byte-identical to main's. Remove the override once workbox-build depends on a fixed glob. The minimatch (#81) and deepmerge (#79) alerts stay open: minimatch is fixed only in 11.x, which drops the callable default export that eslint 9, eslint-plugin-react and filelist call, and deepmerge has no fixed release.
- **Resolve npm audit advisories (2026-10-26)** — lockfile-only `npm audit fix`: `fast-uri` 3.1.8 → 3.1.9 (GHSA-w74x-v6f9-j3xg, GHSA-xhq7-xmqj-769h, GHSA-wjr9-j795-jxcr, GHSA-333x-w4r6-6crp) and `serialize-javascript` 7.0.5 → 7.1.4 (GHSA-m5mm-p8h7-m29v); `npm audit` reports 0 vulnerabilities
- **CI actions updated and tracked** — `actions/checkout` v4 → v7, `actions/setup-node` v4 → v7, `dependabot/fetch-metadata` v2 → v3 and `github/codeql-action` v3 → v4 in the remaining workflows; Dependabot now also watches the `github-actions` ecosystem (7-day cooldown) so they stay current
- **Dependabot cooldown raised to 7 days** — `default-days`, `semver-minor-days` and `semver-patch-days` go from 5/5/3 to 7 (major was already 7), so version updates wait a week after publish. Response to the ongoing npm worm campaign (Shai-Hulud/ChainDrop variants), where malicious releases are typically pulled within hours. Security updates are unaffected by cooldown
- **Patch vite dev-server advisories** — lockfile refresh moves `vite` 8.0.16 → 8.3.4 (within `^8.0.16`, no manifest change), clearing GHSA-9jrq-w75r-8gcw, GHSA-rq7h-c2jc-7f22, GHSA-r825-w8mm-5pxw, GHSA-587h-7wmj-h5pm and GHSA-698v-4r3x-3vcv. Resolved with a 7-day release-age cutoff (`--before`) because of ongoing npm worm activity; `npm audit` reports 0 vulnerabilities
- **Explicit Data API grants for every public table** — Supabase stops auto-granting Data API access to new `public` tables on 30 Oct 2026. New migration `20261020120000_grant_data_api_access.sql` grants `profiles`, `trackers`, `tracker_entries`, `dictionary_cache` and `ambiguous_terms` to `authenticated` and `service_role` (and `anon` read on `dictionary_cache`, matching its RLS policy). No-op in production; makes a schema rebuilt from migrations reachable. New static test `migration-grants.test.ts` fails if a migration creates a table without grants
- **Patch transitive `dompurify`, `nanoid`, `brace-expansion` advisories** — added `npm overrides` for `dompurify` (jspdf, <=3.4.12 XSS), `nanoid` (postcss, <3.3.17 infinite loop on size=0), and `brace-expansion` across all three major-version branches pulled in via minimatch (<2.1.4 and <5.0.9, ReDoS); `npm audit` now reports 0 vulnerabilities
- **Patch `@babel/core` advisory** — `npm audit fix` resolves GHSA-4x5r-pxfx-6jf8 (arbitrary file read via sourceMappingURL comment); npm audit now reports 0 vulnerabilities

- **CRITICAL: Incomplete logout cleanup** — `signOut()` and `deleteAccount()` now clear all localStorage, unregister service workers, and delete Cache Storage (`supabase-api-cache`, `image-cache`) to prevent health data leakage on shared devices
- **Sanitize `previousSuggestions` in AI prompt** — field labels from prior suggestions are now passed through `sanitizeForPrompt()` before interpolation into the Gemini prompt in `generate-tracker-fields`
- **Generic error responses** — `generate-tracker-fields` catch block no longer returns raw `error.message` to client; returns fixed "Failed to generate tracker fields" message
- **Redact request body logging** — both `check-ambiguity` and `generate-tracker-fields` edge functions now log only metadata (keys, lengths) instead of full request bodies containing user health data
- **Remove stale Convex CSP entries** — removed `https://*.convex.cloud` and `wss://*.convex.cloud` from `connect-src` in Content Security Policy
- **Guard console.log in production** — `imageGenerationService.ts` and `supabaseAuth.ts` now wrap non-critical console calls with `import.meta.env.DEV` so they are tree-shaken from production builds

### Fixed

- **Edit entry not showing form** — `handleEditEntry` now navigates to the tracker view before setting form state, fixing cases where edit was triggered from analytics but the form never rendered (gated on `currentView === 'tracker'`)
- **Drawer/dialog animation race on edit** — `PainEntryCard.handleEdit` now delays `onEdit` callback by 150ms to let the Vaul drawer close animation finish before `AnimatePresence` swaps to the form
- **E2E security test URLs** — `security-auth`, `security-csp`, and `security-headers` spec files now use `const BASE` pattern matching `smoke.spec.ts` to prevent "Cannot navigate to invalid URL" errors

### Added

- **CI pipeline expansion** — Vitest unit tests and ESLint lint check now run in smoke-test workflow before Playwright tests
- **Gitleaks CI workflow** — secret scanning on push to main and pull requests
- **Test infrastructure** — eslint-plugin-security for security-focused lint rules, @axe-core/playwright for accessibility testing, cross-browser Playwright projects (Firefox, WebKit), gitleaks config for secret scanning
- New npm scripts: `test:a11y` (accessibility tests), `test:e2e:all` (all browser projects)
- **Accessibility E2E tests** — axe-core WCAG 2.1 scan, lang attribute check, keyboard accessibility, image alt text validation
- **Lib unit tests** (119 tests) — color-utils, date-utils, pain-utils, contrast-utils, contrast-audit, analytics-utils, interlink-utils, stateEncoder
- **Service unit tests** (24 tests) — configGenerationService (ambiguity fallback, generic config), syncService (mergeEntriesWithQueue)
- **Adapter unit tests** (19 tests) — noopDb and noopAuth contract compliance

### Fixed

- **Gemini image generation safety blocks** — tracker names like "Using the toilet" no longer fail silently; edge function now detects `promptFeedback.blockReason` and `finishReason: SAFETY` and retries with progressively safer prompts (standard → abstract → generic)
- **Silent image generation failures** — all 11 call sites across Dashboard, TrackerSelector, and WelcomeScreen now show toast error feedback instead of swallowing errors

### Added

- **Regenerate Icon** menu item in tracker dropdown (desktop) — lets users retry icon generation after failures
- Shared `gemini-image.ts` module for Gemini image generation with safety block detection and progressive retry

### Security

- Fix ungated `?e2e=true` debug bypass in `logger.ts` — previously enabled console debug output in production builds
- Add security test suite (5 unit, 3 E2E) verifying prompt injection defence, CSP, XSS safety, edge function auth/CORS, and auth bypass gating
- Fix `ambiguous_terms` RLS policies that referenced non-existent `user_id` column — replaced with intentional read-only access for authenticated users
- Fix `create_default_tracker` function `search_path` from `'pg_catalog', 'public'` to `''` to match security standard
- Add missing HTTP security headers to Vercel config: `X-Content-Type-Options`, `Strict-Transport-Security`, `Referrer-Policy`, `Permissions-Policy`
- Strip Gemini API error details from client-facing responses in all Edge Functions — return generic "AI service temporarily unavailable" instead
- Add `permissions: contents: read` to smoke-test workflow for least privilege
- Backfill 6 stub migration files with actual SQL from database for audit trail

### Fixed

- **White screen crash** caused by React error #527 (mismatched react/react-dom versions)
  - Pinned react and react-dom to exact version 19.2.3 (no caret ranges)
  - Added npm `overrides` to force consistent React versions across all dependencies
  - Removed stale `workspaces` config leftover from Convex migration
- CSP `frame-ancestors` directive moved from unsupported `<meta>` tag to Vercel HTTP headers
- Added SVG favicon to fix 404 on `/favicon.ico`

### Added

- **Dependabot verification pipeline** — two-layer safety net before auto-merge
  - Playwright smoke test that loads the production build and catches fatal JS errors (React #527, chunk load failures, uncaught exceptions)
  - Claude Code review job that reviews changelogs, verifies version consistency, checks peer deps, runs a build, and **fixes mismatches** (e.g. bumping react-dom to match react) before approving
  - Smoke test is a required status check — no PR merges without it passing
- Theme onboarding system with respectful, non-intrusive indicators
  - Theme CTA (colour picker pulse) shows max 6 times, persists via server for auth users
  - Mode indicator tooltip (Light/Dark/System) shows once per session, auto-dismisses
  - Server-side sync via `profiles.theme_onboarding_completed` column
- Authentication recovery dialog for expired/invalid magic links
  - Clear explanation of what happened (link expired, pre-fetched by email client)
  - Option to request a new magic link directly from the dialog
  - Option to switch to password sign-in
- PKCE-based magic link verification (`/auth/confirm` route)
  - Immune to email client link pre-fetching (requires JS execution)
  - Dedicated landing page with loading, success, and error states
- Password reset page (`/reset-password` route)
  - Dedicated landing page with token verification and password form
  - Uses PKCE flow for reliability (immune to email client pre-fetching)
  - Clear error handling for expired/invalid links

### Changed

- High Contrast theme is now toggleable (click again to exit)
  - Follows accessibility best practice: accessibility features should be toggleable
  - Remembers previous theme and restores it when toggling off
  - Falls back to Zinc if no previous theme stored
- Magic link button on sign-in page now clearly explains its dual purpose
  - Added helper text above button: "New or returning? We'll email you a sign-in link"
  - Renamed button from "Continue with email" to "Email me a sign-in link"
  - Users now understand the button works for both sign-up and sign-in before clicking
- Theme colour intensity increased for better visibility
  - Background, card, and border chroma values boosted 2-3x across all 9 colour themes
  - Light mode: backgrounds now have 0.025 chroma (was ~0.01), borders have 0.05 (was ~0.02)
  - Dark mode: backgrounds now have 0.03 chroma (was ~0.02), borders have 0.05 (was ~0.02)
  - Theme changes are now noticeably visible while remaining subtle and professional
  - High-contrast accessibility theme unchanged
- Magic links now work for both sign-in AND account creation (dual-purpose)
  - Button changed from "Sign in with email link" to "Continue with email"
  - Subtitle now says "works for new and existing accounts"
  - Check email screen messaging updated to reflect dual purpose
  - Improves accessibility for neurodiverse users who may miss smaller "Create account" link
- Legal documents updated to British English spelling
- Terms of Service liability cap simplified for free app (£100 flat cap)
- Theme CTA tooltip changed from "Pick your theme! 🎨" to "Personalise your theme"
- Magic link redirects now use `/auth/confirm` for PKCE flow (improved reliability)
- Signup confirmation screen now warns existing users they won't receive an email

### Fixed

- Custom accent colour picker now works when High Contrast theme is active
  - Previously, picking a custom colour while on High Contrast didn't visually change the UI
  - Now automatically switches to Zinc theme before applying custom accent
  - High Contrast's stark black/white was overriding the custom colour effect
- Custom accent colour now cleared when selecting a preset theme
  - Previously, custom accent inline styles overrode preset theme CSS due to specificity
  - Now clicking any preset theme (Zinc, Rose, Violet, etc.) clears the custom accent
  - Also syncs the clearing to server for authenticated users
- Search crash when entries have null `triggers` or `locations` arrays
  - Added nullish coalescing (`?? []`) before calling `.join()` in search filter
  - Matches existing defensive pattern used for `hashtags` field
- Failing unit tests for ambiguous tracker name guard
  - Tests were hitting `generated_config` validation before reaching ambiguous name check
  - Added `type: 'preset'` to test inputs to bypass unrelated validation
- Theme onboarding tooltips no longer overlap on mobile (mode indicator hidden when CTA active)
- Magic links now work when email clients pre-fetch/scan links (PKCE flow)
- Auth errors in URL hash now display user-friendly error messages instead of silent failure
- Users trying to sign up with existing email now see clear guidance to sign in instead
- AI insights now understand tracker polarity (high_bad vs low_bad)
  - For pain trackers: decreasing intensity = "improving trend"
  - For mood/sleep trackers: increasing intensity = "improving trend"
  - Peak days, trigger correlations, and anomaly detection all respect polarity
  - Previously all trackers were treated like pain (decreasing = better)
- Aggregated "View Your Progress" insights now analyze each tracker with correct polarity
  - Entries are grouped by tracker and analyzed with their respective polarity
  - Insight titles now prefixed with tracker name (e.g., "Mood: Improving trend!")
  - Previously all entries were analyzed as pain (high_bad) in aggregated view
- Custom accent colour now properly overrides theme colours
  - Now sets both `--primary` (buttons, switches) and `--accent` (hover states)
  - Previously only set `--accent`, leaving main UI elements unchanged

---

## [Beta] - 2026-01-18

Major milestone: Full-featured health tracking app with AI-powered tracker creation, theming, offline support, and accessibility compliance.

### Added

- **Navigation**: Browser back/forward support with invisible routing (no URL changes)
- **Professional Infrastructure**: About dialog, Help center, feedback links
- **Account Settings**: GDPR-compliant data export (JSON) and account deletion
- **Offline Support**: PWA service worker with offline access to cached data
- **Accessibility**: WCAG 2.1 AA compliance (focus management, ARIA labels, keyboard nav)
- **Theme System**: 8 color themes (Teal, Rose, Blue, Green, Violet, Amber, Indigo, Cyan) with dark mode
- **AI Tracker Builder**: Conversational tracker creation powered by Gemini
- **Swipeable Cards**: Mobile-friendly swipe gestures for tracker actions
- **Session Persistence**: "Remember me" functionality with draft saving
- **Email Templates**: Custom templates for confirmation, password reset, email change
- **Timezone Support**: Timezone-aware date handling and 24-hour clock format option
- **AI-Generated Images**: Unique tracker images generated via AI on dashboard
- **Smart Disambiguation**: Clarification step when tracker names are ambiguous
- **Dictionary Service**: Word lookup and caching for tracker context
- **Report Charts**: Utilities for capturing analytics charts as images
- **Theme Sync**: Server-side theme preference sync across devices

### Changed

- Simplified tracker header for better mobile UX (removed redundant back button)
- Improved navigation with cleaner, more spacious header layout
- Code splitting for reduced initial bundle sizes
- Theme-reactive chart colors that adapt to selected theme
- Upgraded to Gemini 3.0 models for AI features

### Fixed

- Mobile horizontal scrolling issues on header and swipeable cards
- Selected tags now use theme primary color for better visibility
- Race conditions in tracker auto-selection on component mount
- Tracker deletion now navigates to dashboard correctly
- Settings components fetch their own entry data (fixed data loading)
- React included in main bundle to fix chunk loading order
- PWA precache limits increased for larger bundles
- TypeScript compilation errors resolved
- Null safety for entry arrays (locations, triggers)
- Migration filename inconsistencies with database records

### Security

- Resolved CORS origin bypass vulnerability in edge functions
- Fixed biased cryptographic random number generation (GitHub Alert #3)
- Enhanced rate limiting across all edge functions
- Added HTTPS localhost variants to CORS allowed origins

### Removed

- Convex backend experiment (reverted to Supabase-only architecture)
- Redundant in-app back button (browser handles navigation)

---

## [Alpha] - 2025-12-21

Initial public release: Migration from Spark prototype to Supabase-powered app.

### Added

- **Authentication**: Magic Link email authentication via Supabase
- **Multi-Tracker Support**: Create and manage multiple health trackers
- **Welcome Screen**: Onboarding flow for new users
- **Dashboard**: Home view with all trackers displayed as cards
- **Entry Logging**: Log health entries with severity scale (1-10)
- **Tagging System**: Location and trigger tags for entries
- **Analytics Dashboard**: Charts and visualizations for tracking patterns
- **Search**: Full-text search across notes, triggers, and locations
- **Entry Calendar**: Heatmap calendar view of entry history
- **Preset Trackers**: Quick-start templates (Pain, Mood, Sleep, etc.)
- **Custom Trackers**: Create trackers for anything with AI-generated context
- **Mobile-First Design**: Responsive layout optimized for mobile devices
- **Real-time Sync**: Supabase real-time subscriptions for live updates

### Technical

- React 19 with TypeScript
- Vite build system
- Supabase (Auth, PostgreSQL, Row Level Security)
- TanStack React Query for data fetching
- Tailwind CSS v4 with shadcn/ui components
- Recharts for analytics visualizations
- Framer Motion for animations

---

## Version History Reference

| Version | Date | Highlights |
|---------|------|------------|
| Beta | 2026-01-18 | AI features, theming, offline, accessibility |
| Alpha | 2025-12-21 | Initial Supabase release |
