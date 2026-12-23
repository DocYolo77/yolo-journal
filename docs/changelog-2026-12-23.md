# Changelog 2026-12-23 — day sheet, Long/Short, access

Trigger: review of the live page, five findings, Phil's go for all of them ("Mach das bitte direkt live").
Two migrations: `20261223000000_journal_owner.sql`, `20261223010000_watchlist_side.sql`.

## Access and speed

- **Only the owner's account gets in** (`proxy.ts`, `lib/supabase/owner.ts`). Before, any signed-in account
  reached the whole journal, because the server reads with the admin client. The flag
  `app_metadata.journal_owner` is set by the migration while exactly one account exists.
- The gate now also covers paths that end in an image extension.
- **Functions run in Frankfurt** (`web/vercel.json`) instead of Washington, next to the database.
- **Newest package only** (`feeds.ts` → `latest`): the page no longer loads every stored version of a day.

## Reading view

- A finished day or week opens as a sheet (`sheet.tsx`, `day-sheet.tsx`, `week-sheet.tsx`): Fazit first, trades
  as one line each, watchlist grouped by answer, focus and guardrails as facts, nothing empty, no inputs.
- Pasted Markdown and tab tables are rendered (`lib/rich-text.ts`, `rich-text.tsx`); long texts are folded.
- "Bearbeiten" on a finished day goes to Postmarket and keeps the finished chapters folded.
- Phone: the bar that rides along takes two lines instead of four (215 → 97 px): phases in one line, a
  finished phase is a dot, chips and buttons share the second.

## Long/Short

- One optional click per watchlist ticker (`daily_review_watchlist.side`). The page reads directions from the
  plan text and offers them; nothing is set without a click.
- The entry check looks for the planned direction. Shorts use the long rules on mirrored candles: opening
  range low, SVWAP Loss, stops above. Stored checks stay long checks, the direction is applied on reading.
- Coverage, entry model statistics, Entry-Treue and Plan gegen Tat follow the direction.

## Fewer clicks, more honest numbers

- Everything still open on the shadowlist can be skipped for one reason with one click (with undo). Tickers
  in the book at the open are "Im Bestand" and need no answer. An answered row is one line.
- "Heute keins" for Easiest Money (`lib/plays.ts`), stored as `["–", reason]`.
- "NLV Close" is no longer typed on visual days; the import overwrites a typed value with the broker's.
- Realized R says when it does not cover every closed trade and offers the missing initial stop in place.
- The carried sentence skips answers like "Keine Änderungen notwendig".
- Import hint for open positions without `markPrice`.
- Archive page removed; old days link to the analysis view.

## Exports (format changes)

- Daily Markdown and PDF, days from 2026-12-18: `Gelernt` / `Ab heute ändern` instead of `Gut` / `Besser`. Under
  "Gut" a coach had read a lesson as praise.
- Daily Markdown: watchlist and shadowlist carry the planned direction, `ANT (Short)`. New answer
  `Im Bestand`. Realized R with a note when trades are missing, `(2 von 3 Trades, ohne LSCC: Initialstop fehlt)`.
- Weekly Markdown: day cell and legend `B im Bestand`, `geplant: Di Short`, short models `m5 ORB short`,
  `SVWAP Loss`.
- Exports of days before 2026-12-18 are unchanged.

---

# Second round, same day — what counts as a plan

Trigger: Phil's question what could still be better in content, five proposals, his "Ja bitte" (10:41).
One migration: `20261223020000_what_to_repeat.sql`.

Finding behind it: since 14.12. the trades with name **and** direction in the plan closed 0 of 10 in profit,
and in 8 of 10 the system's own signal failed too. At the same time planned signals that held were not
traded. The journal could not tell the two apart. Seven sessions are enough for a display, not for a rule
change.

## Plans

- **Only a ticker with L or S is planned.** On a day with at least one direction the others are "nur
  beobachtet": no question in the evening, not counted as missed. Days without any direction are unchanged.
- **Are the plans working?** (`lib/plan-outcome.ts`) signal held or failed, and was he in it. One sentence in
  the Daily, the panel "Gingen deine Pläne auf?" in the Weekly. No click.
- New miss reason **"Plan aufgegeben"**, first in the list.
- The offered directions now also come from the plan table (ticker, setup, gameplan): a row without a direction
  is a long, because shorts are always marked as one. The offer stays visible when the plan is folded.
- Plan gegen Tat follows the same rule ("mit Plan" / "ohne Plan") and names why a planned ticker was missed.

## Gone

- Weekly tiles "Selection Quality" and "Entry-Treue"; the three count tiles next to them as well, because the
  pills below already show the same numbers.
- Focus scale 1–5 in the Daily and in the Weekly. It stays visible where it holds a value.
- Guardrails from 2026-12-23: only what was broken is clicked. The general guardrail note only shows where it
  holds text.
- "geplant" in the slots pill (it meant the ticker limit, not a planned ticker).

## Closing a day

- The grade comes before the last question, because the question follows it: A and B ask "Was will ich davon
  wiederholen?" (`what_to_repeat`), C and D "Was ich ab heute ändern muss". The answer opens the next morning.

## Fixed on the way

- The comment under a focus habit was only as wide as the habit's name on the phone.
- A chart inside a text paragraph of the shadowlist caused a hydration error.

## Exports (format changes)

- Daily Markdown and PDF: `Geplant` and `Nur beobachtet` replace `Watchlist` on days with a direction.
  `Wiederholen` next to `Ab heute ändern`. Guardrails from 2026-12-23: the breaches, then
  `Alle anderen Guardrails eingehalten.` or `Kein Guardrail verletzt.`, only once the day has a grade.
- Daily `## Shadowlist` opens with `Geplante Signale: N · hielten n (dabei n) · scheiterten n (dabei n) · ohne
  Ergebnis n` and the names. New words `nur beobachtet` and `Gehandelt ohne Plan`.
- Weekly from KW 52: the same lines with the weekday instead of `Selection Quality` and `Entry-Treue`, status
  `Beobachtet`, day cells in brackets, `mit Plan` / `ohne Plan`, the reason behind a missed plan.
- Days without a direction and before 2026-12-23 export exactly as before; weeks before KW 52 only gain the
  longer legend and the reason behind a missed ticker.

---

# Third round — portfolio

Trigger: Phil: the open positions appear and vanish when switching between "Lesen" and "Bearbeiten". The table was
tied to the Postmarket tab, which the new day sheet does not have.

- One list (`lib/portfolio.ts`, `portfolio-list.tsx`) in the day sheet, in all edit phases, and before the import as
  a Premarket chapter (close of the previous session). No sideways scrolling on the phone.
- New: entry date, entry and price, heat per position, "gesichert". Gone: "Limit je Trade", "im Soll", initial risk
  in USD; a breach of the limit is still marked.
- Fixed: a stop further away than the initial stop was called "nachgezogen".
- Markdown exports unchanged. The JSON export carries `broker.before` on days without an import.
- Premarket order (Phil): Traktion & Equity, Portfolio, Risiko & Watchlist, plan, Morning Temperature.
