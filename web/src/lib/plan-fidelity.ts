import { normalizeDecision, readCoverage } from "@/lib/stock-coverage";
import type { WeeklyStatistics } from "@/lib/weekly-statistics";
import { watchedOnly } from "@/lib/watchlist-side";

// Plan gegen Tat (2026-12-22) replaces the former "Execution Gap" line, which
// compared the trader's own grades (calm vs. pressure). Grades only exist for
// trades that were taken, so that line could not see a planned trade that was
// left out, and it read as "no gap" in a week the trader called enormous.
// This compares what was planned (the ticker was on that day's watchlist)
// with what was done (the fills). Nothing is typed for it, nothing is judged.
type Entry = WeeklyStatistics["entries"][number];
export type PlanGroup = { entries: Entry[]; closed: number; wins: number; net: number };
export type PlanFidelity = { planned: PlanGroup; unplanned: PlanGroup; missed: { ticker: string; reason: string | null }[];
  /** At least one day names directions: then only tickers with L or S are the plan. */
  byDirection: boolean };

type DayWatchlist = { day: string; tickers: string[]; coverage?: Record<string, { status: string | null; reason?: string | null; side?: "long" | "short" | null }> };

const group = (entries: Entry[]): PlanGroup => {
  const closed = entries.filter((entry) => !entry.open);
  return { entries, closed: closed.length, wins: closed.filter((entry) => entry.status === "Gewinn").length,
    net: closed.reduce((sum, entry) => sum + entry.net, 0) };
};

/** Days without a watchlist are left out: without a plan there is nothing to compare. */
export function planFidelity(entries: Entry[], watchlists: DayWatchlist[], weeklyCoverage?: string | null): PlanFidelity | null {
  const byDay = new Map(watchlists.filter((row) => row.tickers.length).map((row) => {
    const watched = watchedOnly(row.tickers.map((ticker) => ({ ticker, side: row.coverage?.[ticker]?.side })));
    return [row.day, new Set(row.tickers.map((ticker) => ticker.trim().toUpperCase()).filter((ticker) => !watched.has(ticker)))];
  }));
  const comparable = [...entries].sort((a, b) => a.time.localeCompare(b.time)).filter((entry) => byDay.has(entry.time.slice(0, 10)));
  if (!comparable.length) return null;
  // A ticker with a planned direction only counts as planned in that direction (2026-12-23).
  const sides = new Map(watchlists.flatMap((row) => Object.entries(row.coverage ?? {}).flatMap(([ticker, value]) =>
    value.side ? [[`${row.day}/${ticker.trim().toUpperCase()}`, value.side] as const] : [])));
  const isPlanned = (entry: Entry) => {
    const side = sides.get(`${entry.time.slice(0, 10)}/${entry.ticker}`);
    return byDay.get(entry.time.slice(0, 10))!.has(entry.ticker) && (!side || side === entry.direction.toLowerCase());
  };
  // Planned but not taken: "Verpasst" from the Daily shadowlist, or set in the weekly table.
  const weekly = readCoverage(weeklyCoverage ?? "").settings.rows;
  const reasons = new Map<string, string | null>();
  for (const row of watchlists) for (const [ticker, value] of Object.entries(row.coverage ?? {}))
    if (normalizeDecision(value.status) === "Verpasst" && byDay.get(row.day)?.has(ticker.trim().toUpperCase()) && (!weekly[ticker]?.status || weekly[ticker].status === "Verpasst"))
      reasons.set(ticker, value.reason?.trim() || reasons.get(ticker) || null);
  for (const [ticker, row] of Object.entries(weekly))
    if (row.status === "Verpasst" || reasons.has(ticker)) reasons.set(ticker, row.reason?.trim() || reasons.get(ticker) || null);
  const missed = [...reasons].map(([ticker, reason]) => ({ ticker, reason })).sort((a, b) => a.ticker.localeCompare(b.ticker));
  return { planned: group(comparable.filter(isPlanned)), unplanned: group(comparable.filter((entry) => !isPlanned(entry))), missed, byDirection: sides.size > 0 };
}

export const missedText = (data: PlanFidelity) => data.missed.map(({ ticker, reason }) => reason ? `${ticker} (${reason})` : ticker).join(", ");

const usd = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero" });
const open = (row: PlanGroup) => row.entries.filter((entry) => entry.open);

/** Lines for the weekly Markdown export (top of "## 4 · Trade-Karten"). */
export function planFidelityLines(data: PlanFidelity | null) {
  if (!data) return [];
  const line = (label: string, row: PlanGroup) => `- Plan gegen Tat, ${label}: ${row.entries.length} Einstiege · ${row.wins} von ${row.closed} geschlossenen im Gewinn · ${usd.format(row.net)} USD realisiert${open(row).length ? ` · offen: ${open(row).map((entry) => entry.ticker).join(", ")}` : ""}`;
  return [line(data.byDirection ? "mit Plan" : "auf der Tagesliste", data.planned), line(data.byDirection ? "ohne Plan" : "nicht auf der Tagesliste", data.unplanned),
    ...(data.missed.length ? [`- Plan gegen Tat, geplant und verpasst: ${missedText(data)}`] : [])];
}
