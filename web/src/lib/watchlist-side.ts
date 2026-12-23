// Planned direction of a watchlist ticker (daily_review_watchlist.side).
export type Side = "long" | "short";
export const sideLabel: Record<Side, string> = { long: "Long", short: "Short" };
export const asSide = (value: string | null | undefined): Side | null => value === "long" || value === "short" ? value : null;

/** Tickers that were only watched: on a day with at least one planned direction,
 *  every ticker without L or S. A day without any direction (all days before
 *  2026-12-23, or a morning without a click) keeps its whole list as the plan. */
export function watchedOnly(rows: { ticker: string; side?: Side | null }[]): Set<string> {
  return rows.some((row) => row.side)
    ? new Set(rows.filter((row) => !row.side).map((row) => row.ticker.trim().toUpperCase())) : new Set();
}

/** The day's list for the exports: the plan and, apart from it, what was only watched. */
export function watchlistLines<Row extends { ticker: string; side?: Side | null }>(rows: Row[],
  name = (row: Row) => row.side ? `${row.ticker} (${sideLabel[row.side]})` : row.ticker): [label: string, text: string][] {
  const watched = watchedOnly(rows);
  const isWatched = (row: Row) => watched.has(row.ticker.trim().toUpperCase());
  const list = (part: Row[]) => part.map(name).join(", ");
  return ([[watched.size ? "Geplant" : "Watchlist", list(rows.filter((row) => !isWatched(row)))], ["Nur beobachtet", list(rows.filter(isWatched))]] as [string, string][])
    .filter(([, text]) => text);
}

/** Setups that are played short; without the word "Short" next to them the direction stays open. */
const shortSetup = /\b(loss|break ?down|reject|fade|parabolic)\b/i;

/**
 * Directions the trader already wrote into his plan, so they need no click per
 * ticker. A line counts when it names watchlist tickers and exactly one of
 * Long/Short ("ANT  SHORT  SVWAP Loss", "Short Watch · NTSK, PANW",
 * "allenfalls Shorts bei ANT oder LSCC"). A row of the plan table without a
 * direction ("ZS  Tight Consolidation  Ausbruch über das PDH") is a long, because
 * shorts are always marked as one. A ticker named with both directions stays open.
 */
export function sidesFromPlan(plan: string, tickers: string[]): Record<string, Side> {
  const known = new Set(tickers.map((ticker) => ticker.trim().toUpperCase()).filter(Boolean));
  const found = new Map<string, Side | "both">();
  for (const line of plan.split(/\r?\n/)) {
    const long = /\blongs?\b/i.test(line), short = /\bshorts?\b/i.test(line);
    // Ticker, setup, gameplan. Two cells are a note on an open position, not a plan.
    const cells = line.split(/[\t|]/).map((cell) => cell.trim()).filter(Boolean);
    const row = !long && !short && cells.length >= 3 && !shortSetup.test(cells[1]);
    if (long === short && !row) continue;
    const side: Side = short ? "short" : "long";
    // One-letter tickers (S, U) are ordinary words or initials in a sentence;
    // they only count in a list or table line.
    const listed = /[,\t|·]/.test(line);
    for (const word of (row ? cells[0] : line).match(/\b[A-Z][A-Z0-9.]*\b/g) ?? []) {
      const ticker = word.replace(/\.+$/, "");
      if (!known.has(ticker) || (ticker.length === 1 && !listed)) continue;
      const before = found.get(ticker);
      found.set(ticker, before && before !== side ? "both" : side);
    }
  }
  return Object.fromEntries([...found].filter((entry): entry is [string, Side] => entry[1] !== "both"));
}
