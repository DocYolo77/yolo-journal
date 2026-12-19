import { compute, eastern, initialRiskUsd, type Fill } from "@/lib/review-engine";
import type { EquitySeries, Pack } from "@/lib/review-package";
import { adjacentTradingWeekday, shiftTradeDate } from "@/lib/trade-date";
import { DECEMBER_BROKER_SNAPSHOT, DECEMBER_THIRD_WEEK } from "./weekly-performance";
import { inPercent, inUsd, signed } from "./review-visuals";

export function buildWeeklyStatistics(
  packs: Pack[],
  start: string,
  end: string,
  equity?: EquitySeries,
) {
  const distinct = new Map<string, Fill>();
  for (const pack of packs) for (const fill of pack.fills) {
    const saved = distinct.get(fill.id);
    distinct.set(fill.id, { ...fill, initial_stop: fill.initial_stop ?? saved?.initial_stop, plannedRiskPct: fill.plannedRiskPct ?? saved?.plannedRiskPct });
  }
  const fills = [...distinct.values()];
  const days = new Set(packs.map((pack) => pack.day));
  const inWeek = (fill: Fill) => {
    const day = eastern(fill.stamp).slice(0, 10);
    return day >= start && day <= end;
  };
  const executions = fills.filter(inWeek);
  const realized = executions.flatMap((fill) => fill.realized == null ? [] : [fill.realized]);
  const { pulse, incomplete, closedEntries } = compute(fills, end, Infinity);
  const latest = packs.at(-1);
  const closedByWeek = closedEntries.filter((lot) => {
    const closedDay = eastern(lot.closedAt!).slice(0, 10);
    return closedDay >= start && closedDay <= end;
  });
  const closedRisk = closedByWeek.map((lot) => {
    const risk = initialRiskUsd(lot);
    return {
      id: lot.id, ticker: lot.symbol, opened: eastern(lot.stamp), closed: eastern(lot.closedAt!),
      stop: risk == null ? null : lot.initial_stop ?? null, risk, net: lot.net,
      r: risk == null ? null : lot.net / risk,
    };
  });
  const rTotals = closedRisk.flatMap(({ r }) => r == null ? [] : [r]);
  const entries = pulse.filter(inWeek).map((lot) => ({
    id: lot.id,
    ticker: lot.symbol,
    time: eastern(lot.stamp),
    direction: lot.qty > 0 ? "Long" : "Short",
    r: (() => {
      const risk = initialRiskUsd(lot);
      if (!risk) return null;
      if (lot.left <= 1e-8) return lot.net / risk;
      const mark = latest?.positions?.find((row) => row.symbol === lot.symbol)?.markPrice;
      return mark == null ? null : (mark - lot.price) * Math.sign(lot.qty) * lot.left / risk;
    })(),
    open: lot.left > 1e-8,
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
  const breakdown = Array.from({ length: 5 }, (_, offset) => {
    const day = shiftTradeDate(start, offset);
    if (!days.has(day)) return { day, fresh: null, carried: null, net: null, drivers: [] };
    const events = compute(fills, day).events.filter((event) => event.closedEntries.length > 0 || event.realized);
    const tickerNet = new Map<string, number>();
    let fresh = 0, carried = 0, net = 0, allocated = true, complete = true;
    for (const event of events) {
      if (event.realized == null) { complete = false; continue; }
      net += event.realized;
      tickerNet.set(event.symbol, (tickerNet.get(event.symbol) ?? 0) + event.realized);
      if (!event.reduction.length && event.realized !== 0) allocated = false;
      for (const reduction of event.reduction) {
        if (eastern(reduction.opened).slice(0, 10) < start) carried += event.realized * reduction.share;
        else fresh += event.realized * reduction.share;
      }
    }
    const drivers = [...tickerNet].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 3).map(([ticker]) => ticker);
    return { day, fresh: complete && allocated ? fresh : null, carried: complete && allocated ? carried : null, net: complete ? net : null, drivers };
  });
  const nav = packs.flatMap((pack) => pack.closingNlvUsd == null ? [] : [{ day: pack.day, value: pack.closingNlvUsd }]);
  const firstPack = packs.find((pack) => pack.day === start && pack.openingNlvUsd !== undefined);
  if (firstPack?.openingNlvUsd !== undefined) nav.unshift({ day: adjacentTradingWeekday(start, -1), value: firstPack.openingNlvUsd });
  return {
    entries, counts, closed, days: days.size, incomplete, fills: executions.length,
    orders: new Set(executions.map((fill) => [eastern(fill.stamp).slice(0, 10), fill.symbol, fill.order_key].join("/"))).size,
    realized: realized.length && realized.length === executions.length ? realized.reduce((sum, value) => sum + value, 0) : null,
    winners: realized.length && realized.length === executions.length ? realized.filter((value) => value > 0).reduce((sum, value) => sum + value, 0) : null,
    losers: realized.length && realized.length === executions.length ? realized.filter((value) => value < 0).reduce((sum, value) => sum + value, 0) : null,
    curve, nav, breakdown,
    setupR: rTotals.length ? rTotals.reduce((sum, value) => sum + value, 0) : null,
    setupRCoverage: rTotals.length, closedInWeek: closedByWeek.length, closedRisk,
    finalOpen: latest?.positions?.every((row) => row.unrealizedUsd !== undefined)
      ? latest.positions.reduce((sum, row) => sum + (row.unrealizedUsd ?? 0), 0) : null,
  };
}

export type WeeklyStatistics = ReturnType<typeof buildWeeklyStatistics>;

export function weeklyPerformanceMetrics(week: string, stats: WeeklyStatistics | null, days: Array<{ day: string; nlv: number | null }>) {
  const archived = week === "2026-12-14" ? DECEMBER_BROKER_SNAPSHOT : undefined;
  const nav = new Map<string, number>();
  for (const point of days) if (point.nlv != null) nav.set(point.day, point.nlv);
  for (const point of archived?.equity ?? []) nav.set(point.day, point.value);
  for (const point of stats?.nav ?? []) nav.set(point.day, point.value);
  const dollars = nav.size >= 2 && [...nav.keys()].some((day) => day < week);
  const curve = dollars ? [...nav].sort(([a], [b]) => a.localeCompare(b)).map(([day, value]) => ({ day, value })) : stats?.curve ?? [];
  const first = curve[0];
  const last = curve.at(-1);
  const weekPct = first && last && first.day < week && first !== last ? (last.value / first.value - 1) * 100 : null;
  const gains = archived?.gains ?? stats?.winners ?? null;
  const losses = archived?.losses ?? stats?.losers ?? null;
  const won = stats?.counts.won ?? 0;
  const lost = stats?.counts.lost ?? 0;
  const flat = stats?.counts.flat ?? 0;
  const archivedValue = (raw: string) => Number(raw.replace("−", "-").replace(",", "."));
  const breakdown = archived ? DECEMBER_THIRD_WEEK.days.slice(0, 5).map((row, i) => ({
    day: shiftTradeDate(week, i), net: archivedValue(row[1]), fresh: archivedValue(row[2]), carried: archivedValue(row[3]),
    drivers: [row[4].replace("Stand des Brokerabrufs, Freitag vorläufig", "")],
  })) : stats?.breakdown ?? [];
  return {
    curve, dollars, weekPct, gains, losses, won, lost, flat, breakdown,
    setupR: stats?.setupR ?? null, setupRCoverage: stats?.setupRCoverage ?? 0, closedInWeek: stats?.closedInWeek ?? 0,
    closedRisk: stats?.closedRisk ?? [],
    winrate: won + lost + flat ? won / (won + lost + flat) : null,
    profitFactor: gains != null && losses != null && losses < 0 ? gains / Math.abs(losses) : null,
    realized: archived?.cashBalance ?? stats?.realized ?? null,
    floating: stats?.finalOpen ?? archived?.unrealized ?? null,
    importedDays: stats?.days ?? 0,
    navHint: last ? `Bis ${last.day}${last.day < shiftTradeDate(week, 4) || week === "2026-12-14" ? " · vorläufig" : ""}` : "Schluss-NLV fehlt",
  };
}

export function weeklyPerformanceMarkdown(metrics: ReturnType<typeof weeklyPerformanceMetrics>) {
  const m = metrics;
  return [
    "### IBKR-Performance", `- Woche: ${inPercent(m.weekPct)} · Realisiert: ${inUsd(m.realized)}`,
    `- Setup-R geschlossener Trades: ${m.setupR == null ? "—" : signed.format(m.setupR)} (${m.setupRCoverage}/${m.closedInWeek})`,
    `- Profit Factor: ${m.profitFactor?.toFixed(2) ?? "—"} · Winrate: ${inPercent(m.winrate === null ? null : m.winrate * 100)}`,
    `- Wins / Losses / BE: ${m.won} / ${m.lost} / ${m.flat}`,
    ...m.breakdown.map((row) => `- ${row.day}: ${inUsd(row.net)} · diese Woche eröffnet ${inUsd(row.fresh)} · Vorwochenbestand ${inUsd(row.carried)}`),
    ...(m.closedRisk.length ? [
      "\n### Initialrisiko geschlossener Einstiege",
      ...m.closedRisk.map((row) => `- ${row.ticker} · ${row.opened} ET · Initialstop ${row.stop ?? "offen"} · Initialrisiko ${inUsd(row.risk)} · ${inUsd(row.net)} netto · ${row.r == null ? "Setup-R offen" : signed.format(row.r) + " R"}`),
    ] : []),
  ].join("\n");
}
