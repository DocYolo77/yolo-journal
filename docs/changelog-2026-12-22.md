# Changelog 2026-12-22 — smoother round

Trigger: coach-style analysis of the journal, then Phil's decisions (equity curve stays, R may be
covered, ticker table shorter, crypto menu stays for now, visual freedom for everything that makes it
nicer and smoother). Guiding question unchanged: what can go? No schema change, no migration.

## Decisions and behaviour

- **Trade-Review as a deck** (`trade-review.tsx`, `trade-deck.tsx`, replaces `trade-gallery.tsx`): one trade
  at a time, four questions, keys A–D and ← →, swipe on the phone. Exits stay hidden until Selektion,
  Timing and Entry are graded, R until the last grade ("Jetzt zeigen" uncovers both).
- **Plan gegen Tat** (`lib/plan-fidelity.ts`, `plan-versus-action.tsx`) replaces the calm-vs-pressure line.
  Reason: with the real KW 51 grades the old number said "better under pressure", the opposite of what
  happened. The new one compares entries on and off the day's watchlist.
- **Yesterday's sentence** ("Was ich ab heute ändern muss") opens the next Premarket together with the
  focus habits. "Fokus für heute" in Morning Temperature is gone; Reminders only shows where it holds text.
- **Quiet premarket start**: no empty performance block before the first import of the day.
- **Ticker list of the week**: only tickers that need an answer, buttons instead of dropdowns; everything
  else behind "Alle N mit Entry-Modellen zeigen" and one fold.
- **Timing question** extended (Phil, 08:00): "Form der EMAs: geclustert oder auseinanderlaufend?". The grade
  itself and the export lines are unchanged.
- A focus habit added for the coming weeks (no grade, no decision yet) no longer reopens the chapter
  "Fokus & Learnings" of the week it was added in.
- Demon heatmap appears once two weeks are documented.
- Start page and week list: today is "Offen" until the day is over, not "Fehlt". The Weekly Review is the
  last line of the week list instead of a separate box.

## Export (breaking for prompts that quote the old line)

Weekly `## 4 · Trade-Karten`: the line "In Ruhe entschieden (Selektion, Timing) … unter Druck … Abstand"
is replaced by up to three lines "Plan gegen Tat, auf der Tagesliste / nicht auf der Tagesliste / geplant
und verpasst". Section order, grade distribution lines and everything else are unchanged.

## Look and speed

- Six text sizes instead of 23, no capitals, quieter number tiles, hairlines instead of one box per row.
- Weekly KW 51 on the desktop: 11,010 → about 7,100 px; on the phone 19,290 → about 11,200 px.
- Date as page title, previous/next next to it, on Daily, Weekly and Monthly. One-line outline bar.
- Pending line and dimming while a page loads, skeletons per review route, broker data streamed with the page.
- Charts drawn in real pixels: readable labels on the phone (equity curve, week curve, focus, replay).
- Dictation button moved to the bottom right (it covered "Lesen" and the theme switch); theme switch is an icon.
- Phone: the review heatmap starts at the current week.

## Fixed

- The grade overview's CSS (2026-12-19) also hit the habit rows of the Daily and broke their layout.
- "Tageslimit 3 Ticker" was still shown in the guardrail list although it was no longer counted.
- Header said "yolo-journal" on Weekly and Monthly; duplicate React key in the AI analysis page.
- Turning from one month (or now week) to the next kept the previous form state on screen; the forms are
  keyed by review now.
