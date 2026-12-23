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
