# Changelog 2026-12-19: visual review rework (Claude)

Everything merged to `main` after Sol's last commit `eee67f5` ("Document weekly setup risk and enforce the per-trade sizing limit"). Seven commits, `701801c` to `e24461c`, all live on production since 2026-12-19 evening. Read this before your next change, then read the "Read first" section in `CLAUDE.md`, which documents the same state as rules.

## TL;DR for Sol

1. Pull `main` before you change anything. Do not revert the "Read first" block in `CLAUDE.md`.
2. The review pages compute and show metrics again on purpose (R, account %, heat, RVOL, weekly stats). The older "capture tool, no derived metrics" text further down in `CLAUDE.md` is superseded for these parts.
3. Four additive migrations are applied to production and preview. New tables written by the server need an explicit `grant ... to service_role` (this project does not grant new tables by default).
4. The Markdown exports changed in three places (new Daily `## Shadowlist` section, new weekly coverage codes and legend, new weekly `## AI-Coaching-Fazit` section). Keep them stable from here on.
5. Data feeding stays external (review packages built by an LLM, Flex sync stays off). The guide for that model is `docs/DATEN-BEFUELLUNG.md`. Keep it in sync with `parsePack` whenever the package format changes.

## Database (production `wrwbhvzcjnolixqiexpa` and preview `niubhlsoolgpmvisgidk`)

All additive and nullable. No existing row was changed or deleted. Applied with the Supabase MCP `apply_migration` (named migrations, so the versions in the remote history do not match the file timestamps, same as earlier practice).

| File | Change |
|---|---|
| `20261219000000_review_time.sql` | New table `review_time (day date, area 'daily'/'weekly', seconds int, updated_at)`, PK `(day, area)`, RLS on, anon/authenticated revoked. |
| `20261219020000_review_time_grants.sql` | `grant select, insert, update on review_time to service_role`. Without it the timer writes failed silently. |
| `20261219010000_watchlist_coverage_reason.sql` | `daily_review_watchlist.coverage_status text`, `coverage_reason text`. |
| `20261219030000_weekly_review_coach.sql` | `weekly_reviews.coach text`. |

`web/src/lib/supabase/types.ts` is updated for all of them.

## Design system and layout

- One sans font (Inter via `next/font`, variable `--font-inter`), tabular numbers, no monospace in UI or charts. Light sand palette tokens in `app/globals.css` (incl. `--border-strong`), component styles in `components/daily-review/sand.css`.
- New shared components in `components/review/`:
  - `chapter.tsx`: collapsible chapter with step badge, check mark when done, one-line summary when folded, tags "automatisch" and "optional". `openChapter(id)` opens one from anywhere.
  - `section-nav.tsx`: sticky outline bar with phase tabs (done/total), chapter chips with status dots, progress bar. Auto and optional chapters do not count.
  - `grade-picker.tsx`: A–D chips (second click clears, unknown stored values shown as archive chip).
  - `review-timer.tsx`: counts active review seconds (page visible and input within 120 s) into `review_time`.
- Applies from `visualDailyStart` / `visualWeeklyStart` (`lib/review-visuals.ts`). Older dates keep their legacy layout unchanged.
- Reading mode ("Lesen"/"Bearbeiten") on both review pages. Complete reviews open in reading mode.
- Chart rules: entry/exit markers only. The initial stop, where known, is a short labelled dashed stub next to the entry, never a full-width line.

## Start page `/` (was a redirect)

- `app/page.tsx`, `app/home.css`, data in `lib/data/review-stats.ts` (`getHomeStats`), timer data in `lib/data/review-time.ts`, server action `app/review-time/actions.ts`.
- Cards: journaling streak (started review counts, complete shown separately, record), review time (week, 8-week bars), this week (Mo–Fr status + weekly), CTAs to the due Daily and Weekly, heatmap with month blocks.
- `JOURNAL_LIVE_START = "2027-01-01"` (`lib/trade-date.ts`): before it the heatmap shows the last 26 weeks with a "Lernphase" note. From it on the heatmap shows the whole calendar year, and streak, record and session count start fresh on January 1st.
- "Start" added to the nav (`components/layout/nav-items.tsx`).

## Calendar

- `MARKET_HOLIDAYS` (NYSE full-day closures 2026–2028), `isMarketHoliday`, `isSessionDay` and a holiday-aware `adjacentTradingWeekday` now live in `lib/trade-date.ts`. Extend the list once a year.
- Daily navigation skips weekends and holidays, holiday dates redirect to the week overview, the overview shows "Börse geschlossen", and `getOrCreateDailyReview` refuses weekends and holidays.

## Daily Review (`components/daily-review/daily-review-form.tsx` and friends)

- Chapters per phase (Premarket, Trading Session, Postmarket, Charts) with summaries, the sticky outline and the performance header on top.
- Morning Temperature as 1–5 buttons. Guardrails as a compact segmented row. A weekly focus habit that duplicates a guardrail (watchlist rule ↔ `source`, trigger rule ↔ `own_trigger`) is graded once as the habit; that guardrail is hidden in the Daily UI only (rows and export untouched).
- Easiest Money: the replay is shown inline under each play and starts on the daily chart. "Im Chart-Tab öffnen" jumps to the Charts tab on the daily chart.
- Optional chapters: Intraday Report Card and AI-Coaching-Fazit never count as open work and start folded (`optional` on the chapter meta). `getDailyReviewStatus` was already not requiring them.
- Equity curve (`equity-curve.tsx`): the equity scale covers only the visible window; drawdown from the high sits in its own underwater panel below; smaller axis text.
- Traction bars: open trades are filled too (fine stripes keep them apart from closed ones).
- Charts tab and inline EMS chart use `fallback-replay.tsx`: if the day's package lacks a ticker (for example a recent trade listed under Traktion), candles are loaded read-only via `loadWeeklyStudyChart` (Massive) for display. Nothing is written back.
- Import (`app/daily-review/feeds.ts`, `uploadPackage`): after the close the Massive fallback now also fetches candles for the day's fills, open positions and the recent trades shown under Traktion (previously only QQQ, SPY, watchlist and EMS tickers).

### Shadowlist: decision plus signal (new model)

- Chapter "Entry-Check & Shadowlist" (`watchlist-coverage.tsx`). Per watchlist ticker and day Phil clicks only **Verpasst** (unconscious) or **Skip** (conscious). **Gehandelt** comes from the fills. Optional reason chips and a free note.
  - `missReasons`: Nicht gesehen, Alarm vergessen, Nicht verfügbar (Kliniktag), Gezögert, Entry zu spät.
  - `skipReasons`: Zu extended vom EMA, Kein Pullback, Nicht tight genug, Optimaler Entry schon abgelaufen, Regime, Earnings, Limit erreicht (Risk, Heat, Slots).
  - "Sonstiges" is gone; the free note replaces it.
- The signal outcome comes from the system entry check and is never clicked: `signalFor(code)` maps G/V/F/S/x/? to traded / held / failed / none / unknown ("Signal hielt", "Signal gescheitert", "Kein Signal", "Kein Check").
- Storage on `daily_review_watchlist`: `coverage_status` ("Verpasst" | "Skip"), `coverage_reason`, and the existing `note` (shared with the old `/shadowlist` page).
- Old words are read through `normalizeDecision`: "Guter Skip" → Skip; "Fehlschlag", "Fehlsignal", "Schwach", "Offen", "Gehandelt" → no decision (they were outcomes). Weekly settings rows are normalized the same way in `readCoverage`.
- Tickers without a signal need no answer and sit in one quiet line. The chapter is done when every ticker with a signal (or without a check) is traded or decided.
- Hovering a ticker shows a mini daily chart (`mini-daily-chart.tsx`, last 45 sessions, EMA10/EMA20).
- The entry-model details (`EntryCheckGrid`) are folded below and relabelled as signal outcomes.

### RVOL

- `lib/rvol.ts`: session volume ÷ average volume of the previous 50 sessions (Swing-Data method, daily). `RVOL_HIGH = 1.5`.
- Shown as a pill per shadowlist ticker ("laufend" for packages before the close), as green/red volume bars on daily replays when ≥ 1.5 (green = closed up, red = closed down), in the weekly day-cell tooltip and export, and in the Daily export.
- Computed from the package's daily bars. Nothing extra is fed.

## Weekly Review (`components/weekly-review/weekly-review-form.tsx` and friends)

- Same chapter/outline/grade-chip layout and reading mode. Chapters: Performance & Statistik, Marktumgebung, Mentales & Demons, Trade-Review, Stock Selection & Coverage, Studien der Woche, Fokus & Learnings, Rollen & Self-Grade, AI-Coaching-Fazit (optional, new).
- Performance & Statistik (`weekly-performance.tsx`, `weeklyDeepStats` in `lib/weekly-statistics.ts`): KPI tiles with sparkline and win/loss bar, week equity curve with daily change, R distribution histogram (≤ −1,25 / ≈ −1 / … / ≥ +3), expandable "Mehr Kennzahlen" (expectancy, avg win/loss and payoff, largest win/loss, stop discipline, longest losing streak, hold time winners vs losers, long/short, max weekly drawdown, best/worst day, entries per day, fresh vs carried). Display only; the weekly IBKR Markdown lines are unchanged.
- Trade-Review: gallery of trade cards sorted by R (`trade-gallery.tsx`) with sparkline, A–D grades for Selektion/Entry/Management directly on the card, "Nur unbewertete" filter. Clicking the sparkline or "Chart & Notizen" opens the detail and scrolls to it.
- Trade detail replay opens on the **daily chart up to the entry session** (Replay `startAt`, toggle to m5 jumps to the entry bar); exits from later sessions appear as you step forward. The initial stop shows as a short labelled stub (daily: reaching back over the last sessions, m5: forward from the entry).
- "Bester Prozess" now lives inside "Studien der Woche" ("Bester eigener Trade", same `good_trade_*` columns and export). Easiest Money study charts start on the daily chart (`StudyChart startDaily`).
- Mentales: Gefühl/Verhalten chips, focus average from the dailies with "Übernehmen", worst-trade suggestion (lowest closed R), daily learnings in a fold.
- Stock Selection & Coverage (`stock-coverage.tsx`): summary first (stat tiles, status bar, pills), table in a fold. Statuses are now Gehandelt / Verpasst / Skip / Kein Signal / Offen. Day cells are decision letter + signal symbol (`G`, `V+`, `S×`, `+`, `–`, `?`), legend `coverageLegend`. Daily decisions, reasons and notes prefill the weekly row ("aus dem Daily"); a status or reason set by hand in the weekly table still wins. The summary counts skips confirmed (signal failed) vs skips where the signal held.
- Rollen & Self-Grade: the Ja/Nein toggles now show their state (`aria-pressed` + `review-toggle`). The clicks were always saved; the old Tailwind classes were overridden by `sand.css`, so the selection was invisible.
- AI-Coaching-Fazit (optional): `weekly_reviews.coach`, autosaved, exported as `## AI-Coaching-Fazit` after the roles section.

## Export changes (the LLM chat depends on these)

- Daily Markdown (`getMarkdownExportAction`): new section `## Shadowlist` after `## Performance` and before `## IBKR`. One line per watchlist ticker: `- TICKER: Entscheidung (Grund; Notiz) · Signal · RVOL x,y`. Tickers without a signal, decision or RVOL are omitted.
- Weekly Markdown, coverage block (`coverageMarkdown`): new line `- Legende Tageszellen: …`; day cells use the new codes; per ticker an optional `· Daily: Fr Skip (Grund; Notiz)` and `· RVOL Mo 1,2, Fr 2,4`. Status words follow the new model.
- Weekly Markdown: new last section `## AI-Coaching-Fazit` (only when filled).

## Docs

- `CLAUDE.md`: "Read first: current state (2026-12-19)" block at the top documents all of the above as rules.
- `docs/DATEN-BEFUELLUNG.md` (German): step-by-step guide for the model that builds the daily review packages and reads the exports (rules, daily flow, every package field with its validation, example, checklist, error messages, glossary).
- `README.md`: short pointer to the guide, `CLAUDE.md` and `docs/local-import.md`.

## Smaller fixes

- Hydration mismatch in SVG `<title>` children (weekly performance, mental viz, replay): titles are single template strings now.
- Lint: `equity-curve.tsx` reassignment, `pdf/route.tsx` directive placement (both pre-existing).
- Package import box is compact; "Fehlsignal" was renamed "Fehlschlag" mid-day and is now superseded by the signal model above.

## Late additions (evening 2026-12-19)

- **Ticker slots** (`lib/slots.ts`): distinct tickers with a fresh entry per day (adds and re-entries are free). Weekly "Mehr Kennzahlen" replaces "Einstiege pro Handelstag" with "Ticker-Slots je Tag".
- **Slots: plan instead of hard limit** (late evening): 3 is the guideline. New `daily_reviews.ticker_plan` (chips 1–6 in "Risiko & Watchlist"). Pill: "Slots n/plan geplant", red above the own plan, amber above 3 without breaking the plan. Weekly and Monthly show "über Plan" and "über Richtzahl 3" separately. Daily export: new line `- Ticker-Plan heute: max. N (Richtzahl 3)` in Risk Assessment.
- **Fourth trade grade "Timing"** (`weekly_review_trades.grade_timing`): the right day on the daily chart, between Selektion and Entry. Guiding questions as tooltips. Required for "vollständig bewertet" from 2026-12-21.
- **Grade overview / execution gap** (`lib/trade-grades.ts`): A–D distribution per dimension above the trade gallery, plus "In Ruhe entschieden (Selektion, Timing) vs. unter Druck (Entry, Management)" per trade. Weekly export: new lines at the top of `## 4 · Trade-Karten` and `- Grade Timing:` per trade.
- **Package check**: all errors listed with JSON path instead of "Ungültiges Paket", warnings for gaps (entries without initial stop, missing NLV/equity/charts, open positions without stop) before "Import bestätigen". Migration `20261219050000_trade_timing_and_ticker_plan.sql`.
- **Growing text fields**: new `components/review/grow-text.tsx`. All single-line free-text inputs in Daily and Weekly (role "Warum?", self-grade "Begründung", demon notes, trade card setup/trigger, coverage gap and notes, focus habit fields, report card comments, guardrail notes, shadowlist note) are now auto-height textareas. Tickers, numbers, dates, URLs and legacy autocomplete fields stay inputs.
- **Monthly Review beta** (`/monthly-review?month=YYYY-MM`): Tom Dante / Lance Breitstein structure, numbers automatic, answers by click. New table `monthly_reviews` (migration `20261219040000_monthly_reviews.sql`, with `service_role` grant). Own Markdown export (`lib/monthly-review.ts` → `monthlyMarkdown`). Details in CLAUDE.md.
- **CLAUDE.md rewritten** as a current-state document; the superseded "v2 capture tool, computes nothing" sections are gone.

## Slimming and final state (night of 2026-12-19, decided by Phil)

The guiding question from now on is "what can go?". Defined as "Final state" at the top of CLAUDE.md.

- Daily: "Learnings" and "Abschluss & Note" are one chapter "Abschluss & Note": Gesamtfazit (free stream of thought, first and always visible; UI label for the former "Gesamtüberblick", export heading unchanged) · Gelernt · Ändern · Being · Note. "Doing" only shows for days that already hold text. Being hint now asks which feeling was avoided. The guardrail "Tageslimit 3 Ticker" is hidden in the visual layout (slots and ticker plan count it). Chapter completion: note + (Gesamtfazit or Gelernt + Ändern), same rule as the review status.
- Weekly: the role check only shows for weeks that already hold role data; the chapter is called "Self-Grade". The market "Leadership" field only shows where it holds text; Leadership lives in Stock Selection.
- Navigation: "Shadowlist" removed; `/shadowlist` redirects to `/daily-review?date=…#d-entry`. The story PNG export moved into the Daily chapter (`shadowlist-story-button.tsx`); `shadowlist-view.tsx` deleted.
- No schema change for the slimming; all columns and exports stay. Migrations `20261219040000` and `20261219050000` applied to preview and production on 2026-12-19.
- Not built on purpose: an extra "avoided feeling" click element (redundant with Being and the Demon Finder).

## Known issues and open points

- `node --experimental-strip-types --test tests/*.mjs` fails with `ERR_MODULE_NOT_FOUND '@/lib'` on Node 22, identically on the pre-change `main`. `docs/daily-v3.md` says Node 24 is required. Typecheck, lint and build pass.
- One pre-existing lint warning: unused `day` in `replay.tsx`.
- Optional chapters can appear open after switching from reading mode to edit mode (they mount while reading). Cosmetic.
- `daily_review_watchlist.taken` has no input anymore (old page removed) but is still exported as "Genommen".
- Production `daily_reviews` has rows for 2026-12-19 and 2026-12-20 (weekend). Origin unknown, untouched; the app ignores them.
- `MARKET_HOLIDAYS` ends with 2028.
- The chart fallback and the import fallback need `MASSIVE_API_KEY` on Vercel (present, verified live with SKHY on 2026-12-18).
- RVOL averages the 50 sessions before the day, excluding the day itself. If the Swing Data indicator includes the current bar, values differ marginally.
- Preview Supabase has only a test user, no KW 51 data and no `model_books` migration.

## Working agreements used in this round

- Work on a branch, Vercel preview first, merge to `main` only after Phil's go-ahead.
- Schema changes: new migration file, preview first, production only after go-ahead, explicit `service_role` grant for server-written tables.
- Never commit `.env.local`, review packages or journal data.
