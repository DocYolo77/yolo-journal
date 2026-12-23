import { compute, dailySessionDate, eastern } from "@/lib/review-engine";
import type { Pack } from "@/lib/review-package";
import type { Side } from "@/lib/watchlist-side";

export const entryModels = ["m5 ORB", "m15 ORB", "m30 ORB", "SVWAP Reclaim"] as const;
export type EntryModel = typeof entryModels[number];
/** The same four models by direction: a short breaks the opening low or loses the session VWAP. */
export const modelLabel = (model: EntryModel, side: Side | null | undefined) =>
  side !== "short" ? model : model === "SVWAP Reclaim" ? "SVWAP Loss" : `${model} short`;
export type StopCheck = { reference: string; level: number; stopped: boolean | null };
export type EntryCheck = {
  model: EntryModel;
  time: string;
  level: number;
  stopped: boolean | null;
  stops: StopCheck[];
};
export type TickerCheck = {
  ticker: string;
  /** Missing in packages stored before 2026-12-23: those checks are long checks. */
  side?: Side;
  status: "G" | "V" | "F" | "S" | "x" | "?";
  entries: EntryCheck[];
  fidelity: "system" | "off-system" | null;
  rank: number | null;
  complete: boolean;
};
export type DailyEntryChecks = { day: string; items: TickerCheck[] };
export type SignalOutcome = "held" | "failed" | "none" | "unknown";
/** What became of the signal itself. The status of a traded ticker is "G" and hides it. */
export const signalOutcome = (check: Pick<TickerCheck, "entries" | "complete"> | undefined): SignalOutcome =>
  !check?.complete ? "unknown"
    : check.entries.some((entry) => entry.stopped === false) ? "held"
    : !check.entries.length ? "none"
    : check.entries.every((entry) => entry.stopped === true) ? "failed" : "unknown";
const barMs = 300_000;

// One check for both directions: for a short the candles are mirrored at zero
// (high and low swap, prices turn negative), the long rules run unchanged and
// the levels are turned back at the end.
export function checkDailyEntries(pack: Pack, watchlist: string[], sides: Record<string, Side | null | undefined> = {}): DailyEntryChecks {
  const events = compute(pack.fills, pack.day).events.filter((event) => !event.ignored && /^(Entry |Add |Exit → )/.test(event.action));
  const closed = eastern(pack.asOf) >= pack.day + " 16:00:00";
  const tickers = Array.from(new Set(watchlist.map((ticker) => ticker.trim().toUpperCase()).filter(Boolean)));
  const prepared = tickers.map((ticker) => {
    const chart = pack.charts[ticker];
    const session = chart?.m5.filter((bar) => {
      const t = eastern(bar.t);
      return t.slice(0, 10) === pack.day && t.slice(11, 16) >= "09:30" && t.slice(11, 16) < "16:00";
    }) ?? [];
    const previous = chart?.daily.findLast((bar) => dailySessionDate(bar.t) < pack.day);
    const complete = closed && session.length === 78 && session.every((bar, i) => !i || bar.t === session[i - 1].t + barMs) && eastern(session[0].t).endsWith("09:30:00");
    const side: Side = sides[ticker] === "short" ? "short" : "long";
    const bars = side === "long" ? session
      : session.map((bar) => ({ ...bar, o: -bar.o, h: -bar.l, l: -bar.h, c: -bar.c, vw: bar.vw ? -bar.vw : undefined }));
    return { ticker, side, bars, complete, change: complete && previous ? session[77].c / previous.c - 1 : null };
  });
  // Strongest first; a planned short is ranked from the weak end of the same list.
  const ranked = prepared.filter((item) => item.change !== null)
    .sort((a, b) => b.change! - a.change! || a.ticker.localeCompare(b.ticker));
  const fullRank = ranked.length === tickers.length;

  return { day: pack.day, items: prepared.map(({ ticker, side, bars, complete }) => {
    const dir = side === "short" ? -1 : 1;
    const short = side === "short";
    const fill = events.find((event) => event.symbol === ticker);
    const position = ranked.findIndex((item) => item.ticker === ticker);
    const rank = fullRank && position >= 0 ? short ? ranked.length - position : position + 1 : null;
    const entries: EntryCheck[] = [];
    const times: number[] = [];
    if (complete) {
      function record(model: EntryModel, index: number, level: number, refs: [string, number][], reclaim = false) {
        const bar = bars[index];
        const stamp = bar.t + (reclaim ? barMs : 0);
        const stops = refs.map(([reference, price]): StopCheck => {
          const later = bars.slice(index + 1).some((next) => next.l <= price);
          return { reference, level: dir * price, stopped: later ? true : !reclaim && bar.l <= price ? null : false };
        });
        const stopped = stops.every((stop) => stop.stopped === true) ? true : stops.every((stop) => stop.stopped === false) ? false : null;
        entries.push({ model, time: eastern(stamp).slice(11, 16), level: dir * level, stopped, stops });
        times.push(stamp);
      }
      for (const [model, num] of [["m5 ORB", 1], ["m15 ORB", 3], ["m30 ORB", 6]] as const) {
        const opening = bars.slice(0, num);
        const level = Math.max(...opening.map((bar) => bar.h));
        const i = bars.findIndex((bar, j) => j >= num && bar.h > level);
        if (i >= 0) record(model, i, level, [
          [short ? "ORH" : "ORL", Math.min(...opening.map((bar) => bar.l))],
          [short ? "HoD vor Triggerkerze" : "LoD vor Triggerkerze", Math.min(...bars.slice(0, i).map((bar) => bar.l))],
        ]);
      }
      let volume = 0, dollars = 0, prior: number | null = null, swing: number | null = null;
      for (const [i, bar] of bars.entries()) {
        volume += bar.v;
        dollars += bar.v * (bar.vw || (bar.h + bar.l + bar.c) / 3);
        if (!volume) continue;
        if (i >= 3 && bars[i - 2].l < bars[i - 3].l && bars[i - 2].l < bars[i - 1].l) swing = bars[i - 2].l;
        const vwap = dollars / volume;
        if (prior !== null && prior < 0 && bar.c > vwap && i < bars.length - 1) {
          const refs: [string, number][] = [
            [short ? "HoD zum Loss" : "LoD zum Reclaim", Math.min(...bars.slice(0, i + 1).map((b) => b.l))],
            [short ? "Loss-Kerze" : "Reclaim-Kerze", bar.l]];
          if (swing !== null) refs.push([short ? "Bestätigtes Swing-High" : "Bestätigtes Swing-Low", swing]);
          record("SVWAP Reclaim", i, bar.c, refs, true);
          break;
        }
        prior = bar.c - vwap;
      }
    }
    const planned = fill && Math.sign(fill.qty) === dir;
    const match = planned && entries.some((entry, i) => {
      const slip = (fill.price - entry.level) * dir;
      return Date.parse(fill.stamp) >= times[i] && Date.parse(fill.stamp) - times[i] <= 300_000 && slip >= 0 && slip <= entry.level * 0.0025;
    });
    const status = fill ? "G" : !complete ? "?" : entries.some((entry) => entry.stopped === false) ? "V"
      : entries.length ? entries.every((entry) => entry.stopped === true) ? "F" : "?"
      : rank === null ? "?" : rank <= 3 ? "S" : "x";
    return { ticker, side, status, entries, complete, fidelity: planned && complete ? match ? "system" : "off-system" : null, rank };
  }) };
}

/** The package's stored checks, with the direction of the watchlist applied. A
 *  ticker planned as a short, or added after the import, is checked here from
 *  the candles of the package; nothing is written back. */
export function entryChecksFor(pack: Pack | undefined, rows: { ticker: string; side?: Side | null }[]): DailyEntryChecks | null {
  if (!pack?.entryChecks) return null;
  const stored = new Map(pack.entryChecks.items.map((item) => [item.ticker, item]));
  const sides = Object.fromEntries(rows.map((row) => [row.ticker.trim().toUpperCase(), row.side]));
  const tickers = Object.keys(sides).filter(Boolean);
  if (tickers.every((ticker) => stored.has(ticker) && sides[ticker] !== "short")) return pack.entryChecks;
  const fresh = new Map(checkDailyEntries(pack, [...new Set([...tickers, ...stored.keys()])], sides).items.map((item) => [item.ticker, item]));
  return { day: pack.day, items: [...new Set([...stored.keys(), ...tickers])].map((ticker) =>
    sides[ticker] === "short" || !stored.has(ticker) ? fresh.get(ticker)! : stored.get(ticker)!) };
}
