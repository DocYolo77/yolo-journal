import { signalOutcome, type SignalOutcome, type TickerCheck } from "@/lib/daily-entry-check";
import { eastern, type compute } from "@/lib/review-engine";
import { sideLabel, type Side } from "@/lib/watchlist-side";

// Are the plans working? (2026-12-23) For every ticker with a planned direction:
// did the system's signal hold that day, and was the trader in it? Both come from
// the package, nothing is typed. It keeps a plan that was wrong (the signal failed
// too) apart from a plan that was right and left out. Replaces the weekly tiles
// "Selection Quality" and "Entry-Treue".
export type PlanOutcome = { ticker: string; side: Side; signal: SignalOutcome; on: boolean };
/** First week whose export carries the plan lines instead of the two old metrics. */
export const PLAN_OUTCOME_START = "2026-12-21";

type Book = Pick<ReturnType<typeof compute>, "openEntries" | "closedEntries">;

export function planOutcomes(rows: { ticker: string; side?: Side | null }[], checks: TickerCheck[], book: Book, day: string): PlanOutcome[] {
  const lots = [...book.openEntries, ...book.closedEntries];
  return rows.flatMap((row) => {
    if (!row.side) return [];
    const ticker = row.ticker.trim().toUpperCase();
    const direction = row.side === "long" ? 1 : -1;
    // In it: entered that day in the planned direction, or already holding it.
    const on = lots.some((lot) => lot.symbol === ticker && Math.sign(lot.qty) === direction
      && eastern(lot.stamp).slice(0, 10) <= day && (!lot.closedAt || eastern(lot.closedAt).slice(0, 10) >= day));
    return [{ ticker, side: row.side, signal: signalOutcome(checks.find((check) => check.ticker === ticker)), on }];
  });
}

export function planCounts(outcomes: PlanOutcome[]) {
  const held = outcomes.filter((row) => row.signal === "held");
  const failed = outcomes.filter((row) => row.signal === "failed");
  return { total: outcomes.length, held: held.length, heldOn: held.filter((row) => row.on).length,
    failed: failed.length, failedOn: failed.filter((row) => row.on).length, open: outcomes.length - held.length - failed.length };
}

const presence = (on: number, of: number) => on === 0 ? of === 1 ? "du warst nicht dabei" : "du warst bei keinem dabei"
  : on === of ? of === 1 ? "du warst dabei" : "du warst bei allen dabei" : `du warst bei ${on === 1 ? "einem" : on} dabei`;

/** "2 von 6 geplanten Signalen hielten, du warst bei keinem dabei. …", empty while nothing is known. */
export function planSentence(outcomes: PlanOutcome[]): string {
  const c = planCounts(outcomes);
  if (!c.held && !c.failed) return "";
  return [
    c.total === 1 ? `Das geplante Signal ${c.held ? "hielt" : "scheiterte"}, ${presence(c.held ? c.heldOn : c.failedOn, 1)}.`
      : c.held ? `${c.held} von ${c.total} geplanten Signalen ${c.held === 1 ? "hielt" : "hielten"}, ${presence(c.heldOn, c.held)}.`
      : `Keins von ${c.total} geplanten Signalen hielt.`,
    c.total > 1 && c.failed ? `${c.failed} ${c.failed === 1 ? "scheiterte" : "scheiterten"}, ${presence(c.failedOn, c.failed)}.` : "",
    c.total > 1 && c.open ? `${c.open} ohne Ergebnis.` : "",
  ].filter(Boolean).join(" ");
}

/** Export lines, for a day or for a week (then with the weekday in front of the names). */
export function planLines(days: { label?: string; outcomes: PlanOutcome[] }[]): string[] {
  const all = days.flatMap(({ label, outcomes }) => outcomes.map((row) => ({ ...row, name: [label, row.ticker, sideLabel[row.side]].filter(Boolean).join(" ") })));
  if (!all.length) return [];
  const c = planCounts(all);
  const names = (signal: SignalOutcome, on: boolean) => all.filter((row) => row.signal === signal && row.on === on).map((row) => row.name).join(", ");
  const list = ([["Signal hielt, dabei", names("held", true)], ["Signal hielt, nicht dabei", names("held", false)],
    ["Signal scheiterte, dabei", names("failed", true)], ["Signal scheiterte, nicht dabei", names("failed", false)]] as const).filter(([, text]) => text);
  return [`- Geplante Signale: ${c.total} · hielten ${c.held} (dabei ${c.heldOn}) · scheiterten ${c.failed} (dabei ${c.failedOn}) · ohne Ergebnis ${c.open}`,
    ...list.map(([label, text]) => `- ${label}: ${text}`)];
}
