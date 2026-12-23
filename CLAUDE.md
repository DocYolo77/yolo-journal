# CLAUDE.md — yolo-journal

Current state as of 2026-12-23. This file describes what the app **is now**. Change history:
`docs/changelog-2026-12-23.md` (day sheet, Long/Short, access; second round: what counts as a plan),
`docs/changelog-2026-12-22.md`
(smoother round) and `docs/changelog-2026-12-19.md` (full list of the 2026-12-18/19 rework). How review packages are
built and how exports are read: `docs/DATEN-BEFUELLUNG.md`.

> Earlier versions of this file described a "v2 capture tool that computes nothing". That
> direction is **superseded**. The app deliberately computes and shows trading metrics again.
> Do not remove R, heat, sizing, slots, coverage or statistics as "out of scope".

## Final state (defined 2026-12-19)

The journal is feature-complete for the live phase that starts on 2027-01-01. From here on:

- **The first question for any change is "what can go?", not "what can be added?".** The goal is
  a narrower, more compact journal. A new field, chapter, widget or metric needs an explicit
  product decision by the trader; overlap with something that already exists is a reason to
  reject it. Proposals that only add are the wrong default.
- Allowed without a new decision: bug fixes, robustness of the data feeding, speed, and removing
  redundancy.
- **Daily** (visual layout): Traktion & Equity (auto) · Portfolio (auto, until the import) · Risiko & Watchlist (incl. ticker plan) ·
  Premarket Plan · Morning Temperature · Intraday Report Card (optional) · Trades & Portfolio ·
  Easiest Money · Fokus & Guardrails · Abschluss & Note (Gesamtfazit as a free stream of thought, Note,
  Gelernt, one question that follows the grade, Being) ·
  Entry-Check & Shadowlist (incl. story PNG export) · AI-Coaching-Fazit (optional).
- **Weekly** (visual layout): Performance (auto) · Markt · Mentales & Demons · Trade-Review (deck
  with four grades + week view with Plan gegen Tat) · Stock Selection · Studien der Woche · Fokus & Learnings · Self-Grade ·
  AI-Coaching-Fazit (optional).
- **Monthly**: beta. Refined at the end of December 2026; it has to work from the end of January
  2027 (first real month: January).
- Slimmed on 2026-12-19 (data stays in the database and in the exports, the input only shows
  where it already holds text): Daily "Doing" (Learnings and Abschluss are one chapter; the
  free "Gesamtfazit" stays on purpose — it captures the day's raw decision flow and is the most
  valuable text of the Daily), the guardrail "Tageslimit 3 Ticker" (counted by slots and the ticker plan), the
  weekly role check Stockpicker/Allocator/Operator (covered by the four trade grades), the weekly
  market "Leadership" field (lives in Stock Selection), and the standalone `/shadowlist` page
  (redirects to the Daily chapter).
- Gone since 2026-12-23: the archive page (`/archive` redirects to the review overview, which lists the
  same days; days in the old format link to `/analyse`) and the typed "NLV Close" on visual days (the
  import brings the broker value and overwrites a typed one). Second round the same day: both focus scales
  1–5 (Daily and Weekly, shown only where they hold a value), the click "Eingehalten" on guardrails, the
  weekly tiles "Selection Quality" and "Entry-Treue".

## What the app is

A private trading journal for one discretionary momentum swing trader (US equities, IBKR).
Three review levels, all always editable, autosaved, no lock and no DRAFT/FINAL state:

- **Daily Review** (`/daily-review?date=YYYY-MM-DD`) — premarket plan, trading session,
  postmarket, entry check and shadowlist.
- **Weekly Review** (`/weekly-review?week=<monday>`) — performance, demons, trade gallery,
  coverage/shadowlist matrix, studies, focus habits, roles and self-grade.
- **Monthly Review — Beta** (`/monthly-review?month=YYYY-MM`) — see below.

Supporting pages: `/` start page (streak, review time, week, heatmap), rules timeline
placeholder. `/shadowlist` only redirects to the Daily chapter "Entry-Check & Shadowlist".

The most important output of every review is the Markdown export ("Für Claude kopieren"). It
feeds an LLM coaching chat. Keep its section order and wording stable; treat format changes as
breaking changes and record them in the changelog.

## Data flow

- Fills, NLV, stop orders, positions, candles and the indexed equity curve come in through the
  **review-package import** (JSON per trading day, `lib/review-package.ts` → `parsePack`, stored
  in `review_packages.payload`). The automatic IBKR Flex sync is not used (unreliable).
- Package check (`lib/review-package.ts`): `readPack` collects **all** errors with their JSON path
  (any error rejects the package, acceptance rules unchanged); `packWarnings` lists gaps that do
  not reject but weaken the review (entries without `initial_stop`, closes without entry, missing
  charts/m5, < 51 daily bars, missing NLV/equity/positions, open positions without stop). The
  import box (`package-import.tsx`) shows both before "Import bestätigen". `parsePack` throws
  `PackError` with the list. Keep `docs/DATEN-BEFUELLUNG.md` §5 in sync with these messages.
- `docs/DATEN-BEFUELLUNG.md` is the guide for the (possibly smaller) model that builds packages.
  Keep it in sync with `parsePack` whenever the package format changes.
- Read-only chart fallback via Massive for tickers missing from a package.
- Everything the trader types or clicks lives in the journal tables below.

## Computed metrics (deliberate, keep them)

- `lib/review-engine.ts`: events, closed entries, pulse. Trade R = result ÷ initial risk fixed at
  entry. Account % against the day base (previous session's NLV close). Heat to the active stop:
  IBKR stop orders with status `REPLACED` are the attached stops and count as active.
- `lib/performance-metrics.ts`, `lib/weekly-statistics.ts` (`weeklyDeepStats` = expandable "Mehr
  Kennzahlen"), `lib/stock-coverage.ts` (weekly coverage/shadowlist matrix, entry-model stats).
- `lib/slots.ts`: **ticker slots** = distinct tickers with a fresh "Entry" event that day; adds and
  re-entries do not use a slot. `TICKER_GUIDELINE = 3` is a guideline, not a hard limit (since
  2026-12-19). Before the session the trader may set `daily_reviews.ticker_plan` (chips 1–6 in
  "Risiko & Watchlist"). `slotState`: above the own plan = red ("über Plan", a breach of a
  decision taken in calm), above 3 without breaking the plan = amber ("über Richtzahl"). Shown as
  a pill in the Daily activity line, in weekly "Mehr Kennzahlen" and in the Monthly execution tile.
- `lib/trade-grades.ts`: four trade grades in decision order — Selektion (the name), Timing (the
  day on the daily chart, incl. the shape of the EMAs: clustered or fanning out), Entry (the moment, m5), Management (after the fill). `gradeDistribution`
  counts A–D per dimension. The former calm-vs-pressure average ("execution gap") was removed on
  2026-12-22: with real grades it pointed the wrong way (self-grades of hard weeks were better
  under pressure than in calm). Timing is
  visible from KW 51 and required for "vollständig bewertet" from `TIMING_REQUIRED_START`
  (2026-12-21).
- `lib/plan-fidelity.ts` (`planFidelity`): **Plan gegen Tat** = the execution gap measured by
  behaviour instead of self-grades. Splits the week's entries into "mit Plan" and "ohne Plan": on a day
  with directions only a ticker with L/S entered in that direction is planned; a day without any
  direction falls back to its whole watchlist (labels "auf der Tagesliste" / "nicht auf der Tagesliste"
  while the week has no direction at all); days without a watchlist are left out. With wins of closed
  entries and realized USD, plus planned tickers marked "Verpasst" with their reason. Shown in the week
  view of the Trade-Review and exported at the top of "## 4 · Trade-Karten".
- `lib/plan-outcome.ts` (`planOutcomes`, `planSentence`, `planLines`): **are the plans working?** For every
  ticker with a planned direction: did the system's signal hold that day, and was the trader in it (entered
  that day in the planned direction or already holding it). Keeps "the plan was wrong" apart from "the plan
  was right and I was not in it". Fully automatic. Shown as one sentence in the Daily (shadowlist and day
  sheet) and as the panel "Gingen deine Pläne auf?" in the Weekly (`weekly-review/plan-week.tsx`), exported
  in `## Shadowlist` (Daily) and `## 5` (Weekly from KW 52, `PLAN_OUTCOME_START`; older weeks keep the
  lines "Selection Quality" and "Entry-Treue"). It is a display on a small sample, not a basis for a rule
  change.
- `lib/portfolio.ts` (`portfolioOf`) + `components/daily-review/portfolio-list.tsx`: **the open positions, one
  list everywhere**: day sheet after the trades, performance panel in every edit phase, and before the day's
  import as a Premarket chapter below "Traktion & Equity" with the state of the previous session (`snapshot.before`). "gesichert" =
  stop at the entry or better; "unter/über Initialstop" = stop further away than at the entry.
- `lib/rvol.ts`: RVOL = session volume ÷ average volume of the previous 50 sessions (daily).
  ≥ 1.5 is elevated: green/red volume bars on the daily replay, pill in the Daily shadowlist,
  per-day values in the weekly coverage export, `## Shadowlist` section in the Daily Markdown
  export (after `## Performance`). Computed from package bars, never fed.
- `lib/monthly-statistics.ts`: month numbers for the Monthly Review (see below).

Metrics are display and export only. Nothing blocks, enforces or validates trading behaviour.

## Visual layout and design rules

- From `visualDailyStart` / `visualWeeklyStart` (`lib/review-visuals.ts`) pages use the visual
  layout: collapsible chapters (`components/review/chapter.tsx`), sticky outline bar with phase
  tabs and progress (`components/review/section-nav.tsx`), A–D grade chips
  (`components/review/grade-picker.tsx`), reading mode. Older dates keep the numbered layout.
- **Reading a finished review is a sheet, not a locked form** (`components/review/sheet.tsx`, filled by
  `day-sheet.tsx` and `week-sheet.tsx`): one text column (Fazit first), one column of facts, hairlines,
  nothing that is empty, no inputs. Long texts (coaching, a plan over 900 characters) are folded behind
  their first sentences. The weekly shows the four best and four worst trades, the rest on request.
  Stored text is rendered by the app's own small Markdown/tab-table renderer (`lib/rich-text.ts`,
  `components/review/rich-text.tsx`); it never drops a word. "Bearbeiten" on a finished day opens
  Postmarket with the finished chapters folded.
- Finished chapters start collapsed with a one-line summary; auto-filled chapters stay open;
  `optional` chapters (Intraday Report Card, AI-Coaching-Fazit in Daily/Weekly/Monthly) never
  count as open work and start folded.
- One sans font (Inter), tabular numbers, no monospace in UI or charts, light sand palette
  (tokens in `app/globals.css`, components in `components/daily-review/sand.css`),
  green/amber/red only as accents.
- Charts show entry/exit markers only — no trigger/stop lines across the chart. The initial stop,
  where known, is a short labelled dashed stub next to the entry. Trade replays open on the daily
  chart up to the entry session (m5 one click away). Daily equity keeps drawdown in its own
  underwater panel.
- **Six text sizes, no others:** `--t1` 12 · `--t2` 13 · `--t3` 15 · `--t4` 17 · `--t5` 22 · `--t6` 30 px
  (`app/globals.css`); only the one hero number per page may be larger. Labels in sentence case, never
  in capitals. Number tiles are quiet surfaces (`--tile`), not outlined boxes; lists use hairlines.
- Page header: `components/review/review-header.tsx` (the date is the title). Links to review pages use
  `NavLink` (`components/review/nav-link.tsx`): no prefetch (opening a review creates its row) and a
  pending line at the top while the page loads. `loading.tsx` per review route shows the skeleton.
- Charts are drawn in real container pixels (`components/review/use-width.ts`), so labels keep their
  size on the phone. Do not scale a fixed viewBox with text in it.
- Motion only answers a click (chapter opens, card turns, result uncovers) and respects
  `prefers-reduced-motion`.
- **Free text grows with its content.** Use `GrowText` (`components/review/grow-text.tsx`,
  auto-height textarea) or a textarea for anything a sentence could go into (reasons, notes,
  "Warum?", "Begründung", habit fields). Single-line `<input>` only for tickers, numbers, dates,
  times, URLs and the legacy autocomplete fields on pre-2026-09-22 trade cards.
- Avoid uniform walls of boxes, prefer clicks over typing, keep numbers automatic.
- What the journal is for: closing the **execution gap** — the distance between knowing what to do
  and doing it while money moves (FOMO, nudging the stop, cutting a winner early to escape
  discomfort). Numbers are the consequence of decisions; features should make decisions and the
  avoided discomfort behind them visible, not dissect statistics for their own sake.

## Shadowlist model (decision plus signal)

- **Only a ticker with L or S is a plan** (2026-12-23, `watchedOnly` in `lib/watchlist-side.ts`). As soon as
  one ticker of the day has a direction, the ones without are "nur beobachtet": dashed chip, one quiet
  line in the evening, no question asked, weekly status "Beobachtet" and day cell in brackets, e.g. `(+)`.
  A day without any direction keeps its whole watchlist as the plan, so older days read as before.
- Per planned ticker and day the trader clicks only "Verpasst" (unconscious) or "Skip"
  (conscious) in the Daily chapter "Entry-Check & Shadowlist"
  (`components/daily-review/watchlist-coverage.tsx`), optionally a reason chip (`missReasons` /
  `skipReasons`) and a free note. "Gehandelt" comes from the fills. The first miss reason is "Plan
  aufgegeben": the idea was dropped during the session although nothing had invalidated it.
- The signal outcome (hielt / gescheitert / kein Signal / kein Check) comes from the system entry
  check and is never clicked. Tickers without a signal need no answer, and neither do tickers that were
  in the book at the open (`heldAtOpen`, shown as "Im Bestand", weekly cell `B`).
- **Planned direction** (`daily_review_watchlist.side`, L/S on the chip and in the shadowlist,
  `lib/watchlist-side.ts`): one optional click before the session. The page offers directions it can
  read in the plan text (`sidesFromPlan`: lines with Long/Short, and rows of the plan table "ticker, setup,
  gameplan" without a direction as a long); nothing is set without a click. The offer sits below the plan
  chapter, so it stays in sight when the chapter is folded. `null` = no direction, checked as a long.
- **Short check** (`lib/daily-entry-check.ts`): the candles are mirrored at zero and the long rules run
  unchanged, so both directions share one rule set (ORB low, SVWAP Loss, stops above). The check stored
  in the package stays the long check; `entryChecksFor` applies the directions when the page is built.
- What is still open can be put on "Skip" for one reason with one click (with "Rückgängig"); an answered
  row is one line, the note field opens on demand.
- Stored on `daily_review_watchlist` (`coverage_status`, `coverage_reason`, `note`). Old words are
  only read through `normalizeDecision` (Guter Skip → Skip; Fehlschlag/Fehlsignal/Schwach were
  outcomes → no decision), never written.
- Weekly day cells are decision letter + signal symbol (e.g. `S×`, `V+`, brackets = only watched, legend
  `coverageLegend`);
  a status or reason set by hand in the weekly table wins. Hovering a ticker shows a mini daily
  chart (`mini-daily-chart.tsx`).

## Weekly specifics

- A focus habit that duplicates a guardrail (watchlist or plan rule ↔ `source`, trigger rule ↔
  `own_trigger`) is graded once, as the habit; the guardrail is hidden in the daily UI but its
  rows stay in the database and the export.
- "Bester Prozess" lives inside "Studien der Woche" (same `good_trade_*` columns, same export).
- Trade-Review (`trade-review.tsx`) has two views. "Bewerten" = `trade-deck.tsx`, one trade at a time:
  chart left, four grade questions right, keys A–D and ← →, swipe on the phone. **The outcome stays
  covered**: exits appear in chart and fill list only once Selektion, Timing and Entry are graded (or
  "Jetzt zeigen"), the R value only after the last required grade. With the exits uncovered the
  chart walks on to the exit and takes its daily bars from the newest package of the week.
  "Übersicht" = Plan gegen Tat (`plan-versus-action.tsx`), grade distribution and compact cards sorted
  by R; ungraded cards say "verdeckt" instead of showing R.
- Stock Selection opens with "Gingen deine Pläne auf?" (`plan-week.tsx`): one dot per planned ticker and
  weekday, colour = signal, filled = the trader was in it. The pills below carry the counts, there are no
  tiles. It lists only tickers that still need an answer (missed, open, skips without a
  reason); "Alle N mit Entry-Modellen zeigen" opens the full list.
- The demon heatmap only shows once at least two weeks are documented, the chart of focus values only for
  weeks that hold at least three of them (the scale itself is retired).
- "Performance & Statistik": headline tiles, week curve, R distribution, "Mehr Kennzahlen". The
  weekly IBKR Markdown lines are unchanged by these display additions.
- `weekly_reviews.coach` = optional AI-Coaching-Fazit, exported as its own last section.
- `shadowlist_ticker` is prefilled once from the week's Daily watchlists; "Aus Watchlist
  übernehmen" re-pulls on demand.

## Monthly Review — Beta (2026-12-19)

Philosophy: Tom Dante (What worked? What didn't? What's next? Edge = strike rate, payoff,
frequency, execution) and Lance Breitstein (process over P&L, highlight reel of the best trades,
size up on pocket aces, study the costliest mistakes). Numbers are automatic; the trader answers
with clicks and at most a few sentences.

- Files: `app/monthly-review/page.tsx`, `components/monthly-review/monthly-review-form.tsx`,
  `lib/data/monthly-review.ts`, `lib/monthly-statistics.ts`, `lib/monthly-review.ts` (choices and
  `monthlyMarkdown`), migration `20261219040000_monthly_reviews.sql`.
- Table `monthly_reviews`: one row per month (`month` = first day), `clicks` jsonb
  (`aces`/`size`/`cause` per trade id, `demons`, `sit`, `strike`, `drawdown`), text fields
  `went_well`, `went_wrong`, `whats_next`, `best_common`, `worst_prevent`, `one_thing`, `grade`,
  `grade_note`, `coach`.
- Chapters: Zahlen (auto) · Highlight Reel (top 3 winners: A+? and size) · Teuerste Trades
  (3 worst: one cause chip) · Demons (same keys as the weekly Demon Finder, frequency chips, hints
  from weekly marks and days above the ticker plan or the guideline) · Sitzen und Zuschlagen · Drei Fragen · Eine Sache für
  den nächsten Monat (+ "im Drawdown beschlossen?") · Monatsnote A–D · AI-Coaching-Fazit
  (optional). Export: Markdown download and "Für Claude kopieren".
- Month return comes from the newest package's indexed equity curve (last point before the month
  → last point in it, chained with that package's opening → closing NLV), so deposits do not count
  as performance. Months without packages show a note instead of zero tiles.

## Calendar

- `MARKET_HOLIDAYS` / `isSessionDay` / `adjacentTradingWeekday` in `lib/trade-date.ts` (NYSE
  closures 2026–2028, extend yearly). Weekends and holidays are skipped by Daily navigation, shown
  as "Börse geschlossen" in the week overview and never get a review row.
- `JOURNAL_LIVE_START` (2027-01-01): before it the start page shows the last 26 weeks as a learning
  phase; from it on the heatmap shows the calendar year and streak, record and session count start
  fresh on January 1st.
- Active review time is counted by `components/review/review-timer.tsx` into `review_time`; the
  start page degrades to 0 if the table is missing.

## Data model

Authoritative shapes: the migrations in `supabase/migrations/`. Hand-written TS mirror:
`web/src/lib/supabase/types.ts` (no ORM/codegen — keep it in sync with every migration).

- `daily_reviews` — one row per `trade_date`; every field but `trade_date` optional.
  `nlv_close` optional (packages carry NLV). `ticker_plan` = max. tickers set premarket.
  Orphaned columns nothing reads or writes:
  `gameplan`, `market_context` (folded into `session_plan`). `trades_notes` = freeform Trades
  block for `trade_date >= TRADES_FREITEXT_CUTOVER_DATE` (2026-10-08).
- `daily_review_watchlist` — ticker chips per day plus `side` (`long`/`short`/null), `taken`, `note`,
  `coverage_status`, `coverage_reason` (the shadowlist's data source; there is no separate shadowlist
  table).
- `daily_reviews.plays` — "Easiest Money" rows `[ticker, text]`; "Heute keins" is stored as the ticker
  `–` (`lib/plays.ts`), counts as answered and is not a study in the weekly.
- `daily_review_trades` — legacy trade cards, only for `trade_date < 2026-10-08`. Cards from
  2026-09-22 to 2026-10-07 use the merged `setup_taktik_stop`; older cards keep
  `setup`/`trigger_tactic`/`stop_logic` (with autocomplete). `management`/`stop_now`/`my_thinking`
  are orphaned but hold real data — leave them. Cutovers are per `trade_date`, never retroactive;
  the exports follow the same branches.
- `daily_review_guardrails` — fixed key click-list, four states (Eingehalten / Verletzt /
  Bewusster Override / n. a.), default is absent (no row). Documentation, not enforcement. From
  `GUARDRAIL_BREACH_START` (2026-12-23) only a breach or a conscious override is clicked; on those days no
  row means kept, but only once the day has a grade (`guardrailRest`).
- `daily_reviews.what_to_repeat` — the closing question of an A or B day ("Was will ich davon wiederholen?");
  C and D days keep `what_to_improve` ("Was ich ab heute ändern muss"). A field that holds text always
  stays visible, so changing the grade never hides anything.
- `weekly_reviews` (keyed on `(iso_year, iso_week)`, `week_start`) + `weekly_review_trades`
  (`grade_selektion`, `grade_timing`, `grade_entry`, `grade_management`, A–D),
  `weekly_review_missed`, `weekly_review_demons` (eight fixed rows, default absent).
- `monthly_reviews` — see Monthly Review above.
- `review_packages` — imported packages (RLS for authenticated; read via the auth client).
- `review_time` — active review seconds per page and day.
- Nine orphaned legacy tables nobody reads anymore: `commitments`, `campaigns`,
  `campaign_executions`, `broker_executions`, `broker_account_snapshots`,
  `broker_positions_snapshots`, `daily_report_snapshots`, `daily_reviews_legacy`,
  `shadowlist_decisions_legacy`. Dropping them is a separate explicit decision, not a drive-by.

## Product invariants

- Every field except the key is optional; empty fields and sections never appear in exports.
- Autosave per field on an ~800 ms debounce, clicks save immediately, one shared save status. No
  submit button, no required-field gate.
- Shadow-text placeholders (`SHADOW_TEXTS` in `lib/validation/daily-review.ts`,
  `WEEKLY_SHADOW_TEXTS` in `lib/validation/weekly-review.ts`) are prompts, not labels — never
  persisted, wording is deliberate, do not paraphrase.
- Setup vocabulary stays free text (autocomplete from history where offered), never an enum.
- The Daily page is opened twice on the same row (morning plan, evening review); every block stays
  editable all day. No cross-day copy of watchlists.
- PDF export (Daily) is the archive snapshot, filename `Daily_Review_YYYY-MM-DD.pdf`.

## Removed — do not re-add without a fresh product decision

- Premarket Commitment lock workflow (versioned revisions, DRAFT/LOCKED, "risk can only decrease").
- IBKR Flex Web Service sync, campaign reconciliation, EOD consistency checks.
- `audit_events` hash-chained ledger.
- DRAFT/FINAL report snapshots (`daily_report_snapshots`, `weekly_report_snapshots`).
- Any enforcement: blocking, rule validation, auto-overrides.

## Daily morning start (2026-12-22)

- The Premarket opens with the trader's own sentence: `getCarriedSentence` reads the last closing answer
  within 10 days (after an A or B day `what_to_repeat`, otherwise `what_to_improve`) and shows it above the
  first chapter, next to the focus habits of the week. An answer like "Keine Änderungen notwendig"
  (`nothingToChange`) is not carried; then only the habits show. It replaces "Fokus für heute" and the Reminders field
  (Reminders only shows where it already holds text).
- Without an import the performance block is hidden, so the day starts with the plan. The equity curve
  stays in "Traktion & Equity" (explicit decision by Phil).
- The page hands the broker snapshot to the form as a promise (`initialSnapshot`): the text fields
  render at once, the numbers follow.

## Known leftovers

- `daily_review_watchlist.taken` is still exported as "Genommen" but has no input anymore since the
  old `/shadowlist` page is gone ("Gehandelt" comes from the fills). Candidate for removal from the
  export after a product decision.

## Access (2026-12-23)

- One reader: `web/src/proxy.ts` lets an account in only if `app_metadata.journal_owner` is true
  (`lib/supabase/owner.ts`, set once by migration `20261223000000_journal_owner.sql`; users cannot write
  `app_metadata`). A valid login alone is not enough, because the server reads the journal tables with
  the admin client. A new account of the owner needs the flag set in the database first.
- Everything except `/login` and Next.js' own static files goes through that gate, images included.

## Technical base

- Next.js 16 under `web/` (Turbopack, `proxy.ts`), React 19, Tailwind 4.
- `web/vercel.json` runs the functions in Frankfurt (`fra1`), next to the database.
- Load only the newest package of a day (`app/daily-review/feeds.ts` → `latest`); a package is up to
  1.6 MB of JSON.
- Supabase, server-side access only. The admin (secret-key) client writes journal tables; never
  import it into Client Components. `review_packages` goes through the auth client.
- This project does **not** grant new tables to `service_role` by default: every table the server
  writes needs an explicit `grant select, insert, update … to service_role` in its migration.
- Vercel: production from `main`, previews per branch. With a private repository Vercel's Hobby plan only
  builds commits whose author is the account's owner: commit as the repository owner, without
  co-author trailers. `.env.local` stays local and uncommitted;
  cloud environments have no local secrets, which is expected.

## Database rule

Never edit a committed migration — every schema change is a new migration file. Before dropping
or restructuring a table: show the proposal first, and back up the data or confirm by live row
count that nothing needs preserving.

## Safety

Never commit `.env.local`, expose `SUPABASE_SECRET_KEY`, import the secret-key client into
Client Components, log secrets, rewrite migration history, or commit journal data or review
packages.
