import { normalizeDecision, readCoverage } from "@/lib/stock-coverage";
import type { WeeklyStatistics } from "@/lib/weekly-statistics";

// Plan gegen Tat (2026-12-22) replaces the former "Execution Gap" line, which
// compared the trader's own grades (calm vs. pressure). Grades only exist for
// trades that were taken, so that line could not see a planned trade that was
// left out, and it read as "no gap" in a week the trader called enormous.
// This compares what was planned (the ticker was on that day's watchlist)
// with what was done (the fills). Nothing is typed for it, nothing is judged.
type Entry = WeeklyStatistics["entries"][number];
export type PlanGroup = { entries: Entry[]; closed: number; wins: number; net: number };
export type PlanFidelity = { planned: PlanGroup; unplanned: PlanGroup; missed: string[] };

type DayWatchlist = { day: string; tickers: string[]; coverage?: Record<string, { status: string | null; side?: "long" | "short" | null }> };

const group = (entries: Entry[]): PlanGroup => {
  const closed = entries.filter((entry) => !entry.open);
  return { entries, closed: closed.length, wins: closed.filter((entry) => entry.status === "Gewinn").length,
    net: closed.reduce((sum, entry) => sum + entry.net, 0) };
};

/** Days without a watchlist are left out: without a plan there is nothing to compare. */
export function planFidelity(entries: Entry[], watchlists: DayWatchlist[], weeklyCoverage?: string | null): PlanFidelity | null {
  const byDay = new Map(watchlists.filter((row) => row.tickers.length).map((row) => [row.day, new Set(row.tickers.map((ticker) => ticker.trim().toUpperCase()))]));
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
  const daily = watchlists.flatMap((row) => Object.entries(row.coverage ?? {})
    .filter(([, value]) => normalizeDecision(value.status) === "Verpasst").map(([ticker]) => ticker));
  const missed = [...new Set([...daily.filter((ticker) => !weekly[ticker]?.status || weekly[ticker].status === "Verpasst"),
    ...Object.entries(weekly).filter(([, row]) => row.status === "Verpasst").map(([ticker]) => ticker)])].sort();
  return { planned: group(comparable.filter(isPlanned)), unplanned: group(comparable.filter((entry) => !isPlanned(entry))), missed };
}

const usd = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero" });
const open = (row: PlanGroup) => row.entries.filter((entry) => entry.open);

/** Lines for the weekly Markdown export (top of "## 4 · Trade-Karten"). */
export function planFidelityLines(data: PlanFidelity | null) {
  if (!data) return [];
  const line = (label: string, row: PlanGroup) => `- Plan gegen Tat, ${label}: ${row.entries.length} Einstiege · ${row.wins} von ${row.closed} geschlossenen im Gewinn · ${usd.format(row.net)} USD realisiert${open(row).length ? ` · offen: ${open(row).map((entry) => entry.ticker).join(", ")}` : ""}`;
  return [line("auf der Tagesliste", data.planned), line("nicht auf der Tagesliste", data.unplanned),
    ...(data.missed.length ? [`- Plan gegen Tat, geplant und verpasst: ${data.missed.join(", ")}`] : [])];
}
