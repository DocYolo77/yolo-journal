// Planned direction of a watchlist ticker (daily_review_watchlist.side).
export type Side = "long" | "short";
export const sideLabel: Record<Side, string> = { long: "Long", short: "Short" };
export const asSide = (value: string | null | undefined): Side | null => value === "long" || value === "short" ? value : null;

/**
 * Directions the trader already wrote into his plan, so they need no click per
 * ticker. A line counts when it names watchlist tickers and exactly one of
 * Long/Short ("ANT  SHORT  SVWAP Loss", "Short Watch · NTSK, PANW",
 * "allenfalls Shorts bei ANT oder LSCC"). A ticker named with both directions
 * stays open.
 */
export function sidesFromPlan(plan: string, tickers: string[]): Record<string, Side> {
  const known = new Set(tickers.map((ticker) => ticker.trim().toUpperCase()).filter(Boolean));
  const found = new Map<string, Side | "both">();
  for (const line of plan.split(/\r?\n/)) {
    const long = /\blongs?\b/i.test(line), short = /\bshorts?\b/i.test(line);
    if (long === short) continue;
    const side: Side = short ? "short" : "long";
    // One-letter tickers (S, U) are ordinary words or initials in a sentence;
    // they only count in a list or table line.
    const listed = /[,\t|·]/.test(line);
    for (const word of line.match(/\b[A-Z][A-Z0-9.]*\b/g) ?? []) {
      const ticker = word.replace(/\.+$/, "");
      if (!known.has(ticker) || (ticker.length === 1 && !listed)) continue;
      const before = found.get(ticker);
      found.set(ticker, before && before !== side ? "both" : side);
    }
  }
  return Object.fromEntries([...found].filter((entry): entry is [string, Side] => entry[1] !== "both"));
}
