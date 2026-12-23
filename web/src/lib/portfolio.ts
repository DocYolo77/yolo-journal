import { reviewMetrics } from "@/lib/performance-metrics";
import { eastern, type Snapshot } from "@/lib/review-engine";
import type { Side } from "@/lib/watchlist-side";

// The open positions, one line each: what they cost, where they stand, where the
// stop is (2026-12-23). The same list opens the morning (state of the last import)
// and closes the day. Everything comes from the package, nothing is typed.
type StopNote = { text: string; tone: "green" | "amber" | "red" | null };
export type PortfolioRow = {
  symbol: string; side: Side; qty: number; since: string | null;
  entry: number | null; mark: number | null;
  stop: number | null; note: StopNote | null;
  riskPct: number | null; offPlan: boolean; heatPct: number | null;
  r: number | null; usd: number | null; usdPct: number | null;
};
export type Portfolio = {
  /** Session the state belongs to, and "Schluss" or the time (ET) of an earlier import. */
  day: string; at: string;
  rows: PortfolioRow[];
  /** Stop at the entry or better, his own condition before new entries (Sicherungs-Schranke). */
  secured: number;
  usd: number | null; r: number | null;
  /** null while a stop or a price is missing, because the sum would look too small. */
  heatPct: number | null;
};

/** plan = the day's risk per trade, only used to flag a bigger entry of that day. */
export function portfolioOf(snapshot: Snapshot, plan: number | null = null): Portfolio | null {
  const pack = snapshot.local;
  if (!pack?.positions) return null;
  const m = reviewMetrics(snapshot, null, plan);
  const percent = (value: number | null) => value == null || !m.base ? null : value / m.base * 100;
  const time = eastern(pack.asOf);
  return {
    day: pack.day, at: time >= `${pack.day} 16:00:00` ? "Schluss" : `${time.slice(11, 16)} ET`,
    rows: m.rows.map((row) => ({
      symbol: row.symbol, side: row.qty < 0 ? "short" as const : "long" as const, qty: Math.abs(row.qty), since: row.since,
      entry: row.entry, mark: row.mark, stop: row.activeStop, note: stopNote(row),
      riskPct: row.initialPct, offPlan: row.offPlan, heatPct: percent(row.heat),
      r: row.floatingR, usd: row.floating, usdPct: row.floatingPct,
    })).sort((a, b) => a.symbol.localeCompare(b.symbol)),
    secured: m.rows.filter((row) => row.secured).length,
    usd: m.floating.value, r: m.floatingR.value,
    heatPct: m.heat.covered < m.rows.length ? null : percent(m.heat.value),
  };
}

function stopNote(row: ReturnType<typeof reviewMetrics>["rows"][number]): StopNote | null {
  if (row.activeStop == null) return { text: "kein Stop im Import", tone: "red" };
  if (row.partialStop) return { text: "nur für Teilmenge", tone: "red" };
  if (row.secured) return { text: "gesichert", tone: "green" };
  if (row.widened) return { text: row.qty < 0 ? "über Initialstop" : "unter Initialstop", tone: "amber" };
  return row.reduced ? { text: "reduziert", tone: null } : null;
}

/** "5 Positionen, 2 gesichert, Heat 1,30 %" for the folded chapter and the sum. */
export function portfolioSummary(portfolio: Portfolio): string {
  const count = portfolio.rows.length;
  if (!count) return "Keine offenen Positionen";
  return [`${count} ${count === 1 ? "Position" : "Positionen"}`, `${portfolio.secured} gesichert`, heatText(portfolio)].join(", ");
}

export const heatText = ({ heatPct }: Portfolio) => heatPct == null ? "Heat unvollständig"
  : `Heat ${heatPct.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} %`;
