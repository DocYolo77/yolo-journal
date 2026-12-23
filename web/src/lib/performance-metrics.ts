import { alternatePerformance, eastern, initialRiskUsd, type Snapshot } from "./review-engine";
import { inPercent, inUsd, signed } from "./review-visuals";

type OpenEntry = Snapshot["openEntries"][number];

export function tradeRiskLimit(dailyLimit: number | null, tradeLimit?: number) {
  if (tradeLimit === undefined) return dailyLimit;
  return dailyLimit === null ? tradeLimit : Math.min(tradeLimit, dailyLimit);
}

export function exceedsTradeRisk(actualPct: number | null, limitPct: number | null) {
  if (actualPct === null || limitPct === null) return null;
  return actualPct - limitPct > 0.1 + 1e-8;
}

export function reviewMetrics(snapshot: Snapshot, recordedClose: number | null, plan: number | null = null) {
  const { base, close, net, realized, positionChange, percent } = alternatePerformance(snapshot, recordedClose);
  const positions = snapshot.local?.positions;
  const rows = (positions ?? []).map((position) => {
    const lots = snapshot.openEntries.filter((entry) => entry.symbol === position.symbol && Math.sign(entry.qty) === Math.sign(position.qty));
    const size = Math.abs(position.qty);
    const direction = Math.sign(position.qty);
    const matched = lots.length > 0 && Math.abs(lots.reduce((sum, lot) => sum + lot.left, 0) - size) < 1e-6;
    const entry = matched ? lots.reduce((sum, lot) => sum + lot.price * lot.left, 0) / size : null;
    const activeStop = position.stopPrice ?? position.stopReference ?? (position.stopAtEntry && entry != null ? entry : null);
    const fullStop = activeStop != null && (position.stopQty == null || position.stopQty >= size - 1e-8);
    const risk = lots.map(initialRiskUsd);
    const initial = matched && risk.every((value) => value != null) ? risk.reduce<number>((sum, value) => sum + (value ?? 0), 0) : null;
    const floating = position.unrealizedUsd ?? null;
    const floatingR = initial && floating != null ? floating / initial : null;
    const limits = lots.map((lot, index) => {
      const currentDay = eastern(lot.stamp).startsWith(snapshot.local?.day ?? "!");
      const limit = tradeRiskLimit(currentDay ? plan : null, lot.plannedRiskPct);
      return { exceeds: exceedsTradeRisk(currentDay ? percent(risk[index]) : null, limit) };
    });
    // Against the initial stops of its entries. IBKR only knows the present stop, so
    // this is what tells a trailed stop from one that was moved further away.
    const initialStops = lots.flatMap((lot) => lot.initial_stop === undefined ? [] : [lot.initial_stop]);
    return {
      symbol: position.symbol, qty: position.qty, activeStop,
      entry, mark: position.markPrice ?? null,
      since: lots.length ? lots.map((lot) => eastern(lot.stamp).slice(0, 10)).sort()[0] : null,
      partialStop: activeStop != null && !fullStop,
      secured: fullStop && activeStop != null && entry != null && (activeStop - entry) * direction >= -1e-6,
      widened: fullStop && activeStop != null && initialStops.length > 0 && initialStops.every((stop) => (activeStop - stop) * direction < -1e-6),
      reduced: lots.some((lot) => lot.partial),
      offPlan: matched && limits.some(({ exceeds }) => exceeds === true),
      heat: fullStop && activeStop != null && position.markPrice !== undefined ? (position.markPrice - activeStop) * direction * size : null,
      entryRisk: fullStop && activeStop != null && entry != null ? (entry - activeStop) * direction * size : null,
      initial, initialPct: percent(initial), floating, floatingPct: percent(floating), floatingR,
    };
  });
  const total = (key: "floating" | "floatingR" | "heat" | "entryRisk") => {
    const values = rows.flatMap((row) => row[key] == null ? [] : [row[key]]);
    return { value: values.length || positions?.length === 0 ? values.reduce((sum, value) => sum + value, 0) : null, covered: values.length };
  };
  const exits = snapshot.events.filter((event) => event.closedEntries.length > 0);
  const closed = snapshot.closedEntries.filter((lot) => lot.closedAt && eastern(lot.closedAt).startsWith(snapshot.local?.day ?? "!"));
  const realizedR = snapshot.performance.measuredR ? snapshot.performance.gainsR + snapshot.performance.lossesR : null;
  // The R sum only knows exits of trades with an initial stop. The rest is named,
  // so a day with a gap does not look better than it was.
  const reducedToday = [...snapshot.closedEntries, ...snapshot.openEntries].filter((lot) => lot.reducedToday);
  const withoutStop = reducedToday.filter((lot) => initialRiskUsd(lot) === null);
  const realizedRCover = { covered: reducedToday.length - withoutStop.length, total: reducedToday.length, withoutStop };
  const entries = snapshot.events.filter((event) => /^(Entry|Add) /.test(event.action)).map((event) => {
    const initial = initialRiskUsd(event);
    return { stamp: event.stamp, order: event.order_key, ticker: event.symbol, entry: event.price,
      size: Math.abs(event.qty), initialStop: event.initial_stop ?? null, initial,
      initialPct: percent(initial), plannedPct: tradeRiskLimit(plan, event.plannedRiskPct) };
  });
  return {
    base, close, net, realized, positionChange, netPct: percent(net), realizedPct: percent(realized),
    positionChangePct: percent(positionChange), rows, floating: total("floating"), floatingR: total("floatingR"),
    heat: total("heat"), entryRisk: total("entryRisk"), hasPositions: positions != null,
    realizedR, realizedRCover, activity: snapshot.performance, closed, exits, entries,
  };
}

export function tractionR(lot: OpenEntry, snapshot: Snapshot) {
  const risk = initialRiskUsd(lot);
  if (!risk) return null;
  if (lot.left <= 1e-8) return lot.net / risk;
  const position = snapshot.local?.positions?.find((row) => row.symbol === lot.symbol);
  if (!position || position.markPrice == null) return null;
  const marked = Math.abs(Math.abs(position.qty) - lot.left) < 1e-8 && position.unrealizedUsd !== undefined
    ? position.unrealizedUsd : (position.markPrice - lot.price) * Math.sign(lot.qty) * lot.left;
  return marked / risk;
}

export function performanceLines(metrics: ReturnType<typeof reviewMetrics>) {
  const m = metrics;
  const r = (value: number | null) => value == null ? "—" : `${signed.format(value)} R`;
  return [
    `Tagesbasis: ${inUsd(m.base)} · 1 %: ${inUsd(m.base == null ? null : m.base / 100)}`,
    `Netto: ${inUsd(m.net)} · ${inPercent(m.netPct)}`,
    `Realisiert: ${inUsd(m.realized)} · ${inPercent(m.realizedPct)} · ${r(m.realizedR)}${m.realizedRCover.withoutStop.length
      ? ` (${m.realizedRCover.covered} von ${m.realizedRCover.total} Trades, ohne ${m.realizedRCover.withoutStop.map((lot) => lot.symbol).join(", ")}: Initialstop fehlt)` : ""}`,
    `Offene Positionen (Δ heute): ${inUsd(m.positionChange)} · ${inPercent(m.positionChangePct)}`,
    `Floating seit Entry: ${inUsd(m.floating.value)} · ${r(m.floatingR.value)} (${m.floatingR.covered}/${m.rows.length})`,
    `Heat ab Kurs: ${inUsd(m.heat.value)} · ${inPercent(m.heat.value == null || !m.base ? null : m.heat.value / m.base * 100)}${!m.hasPositions || m.heat.covered < m.rows.length ? " (unvollständig)" : ""} · Offenes Risiko ab Entry: ${inUsd(m.entryRisk.value)}`,
    ...m.entries.map((entry) => `${entry.ticker} ${eastern(entry.stamp).slice(11)} ET: Initialstop ${entry.initialStop ?? "—"} · ${inUsd(entry.initial)} · ${inPercent(entry.initialPct)} · Trade-Limit ${inPercent(entry.plannedPct)}`),
    ...m.rows.map((row) => `${row.symbol}: Initial ${inUsd(row.initial)} · ${inPercent(row.initialPct)} · Floating ${inUsd(row.floating)} · Stop ${row.activeStop ?? "fehlt"}`),
  ];
}
