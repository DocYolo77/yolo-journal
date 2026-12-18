import { compute, eastern, type Fill } from "@/lib/review-engine";
import type { EquitySeries, Pack } from "@/lib/review-package";

export function buildWeeklyStatistics(
  packs: Pack[],
  start: string,
  end: string,
  equity?: EquitySeries,
) {
  const fills = [...new Map(packs.flatMap((pack) => pack.fills.map((fill) => [fill.id, fill] as const))).values()];
  const days = new Set(packs.map((pack) => pack.day));
  const inWeek = (fill: Fill) => {
    const day = eastern(fill.stamp).slice(0, 10);
    return day >= start && day <= end;
  };
  const executions = fills.filter(inWeek);
  const realized = executions.flatMap((fill) => fill.realized == null ? [] : [fill.realized]);
  const { pulse, incomplete } = compute(fills, end, Infinity);
  const entries = pulse.filter(inWeek).map((lot) => ({
    id: lot.id,
    ticker: lot.symbol,
    time: eastern(lot.stamp),
    direction: lot.qty > 0 ? "Long" : "Short",
    status: lot.left > 1e-8 ? lot.partial ? "Teilgewinn" : "Offen" : Math.abs(lot.gross) <= 0.01 * Math.abs(lot.qty) + 1e-8 ||
      Math.abs(lot.net) < 1e-8 ? "BE" : lot.net > 0 ? "Gewinn" : "Verlust",
  }));
  const counts = {
    won: entries.filter((entry) => entry.status === "Gewinn").length,
    lost: entries.filter((entry) => entry.status === "Verlust").length,
    flat: entries.filter((entry) => entry.status === "BE").length,
    open: entries.filter((entry) => entry.status === "Offen" || entry.status === "Teilgewinn").length,
  };
  const closed = counts.won + counts.lost + counts.flat;
  const previous = equity?.points.filter((point) => point.day < start).at(-1);
  const points = equity?.points.filter((point) => point.day >= start && point.day <= end) ?? [];
  const curve = previous ? [previous, ...points] : points;
  return {
    entries, counts, closed, days: days.size, incomplete, fills: executions.length,
    orders: new Set(executions.map((fill) => [eastern(fill.stamp).slice(0, 10), fill.symbol, fill.order_key].join("/"))).size,
    realized: realized.length && realized.length === executions.length ? realized.reduce((sum, value) => sum + value, 0) : null,
    winners: realized.length && realized.length === executions.length ? realized.filter((value) => value > 0).reduce((sum, value) => sum + value, 0) : null,
    losers: realized.length && realized.length === executions.length ? realized.filter((value) => value < 0).reduce((sum, value) => sum + value, 0) : null,
    curve,
  };
}

export type WeeklyStatistics = ReturnType<typeof buildWeeklyStatistics>;
