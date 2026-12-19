import type { DailyEntryChecks } from "@/lib/daily-entry-check";
import { dailySessionDate, eastern, type Fill } from "./review-engine";
import type { MassiveAggBar as Bar } from "./market-data/massive-client";
export type EquitySeries = { points: { day: string; value: number }[] };

export function parseEquity(
  input: unknown,
  day: string,
): EquitySeries | undefined {
  if (!input || typeof input !== "object" || !("points" in input)) return;
  const { points } = input;
  if (!Array.isArray(points) || points.length < 2 || points.length > 366)
    return;
  const parsed: EquitySeries["points"] = [];
  for (const point of points) {
    if (
      !point ||
      typeof point.day !== "string" ||
      !/^\d{4}-\d\d-\d\d$/.test(point.day) ||
      Number(point.day.slice(0, 4)) < Number(day.slice(0, 4)) - 1 ||
      point.day >= day ||
      !Number.isFinite(point.value) ||
      point.value <= 0 ||
      (parsed.length && parsed[parsed.length - 1].day >= point.day)
    )
      return;
    parsed.push({ day: point.day, value: point.value });
  }
  return { points: parsed };
}

export type ImportedPosition = {
  symbol: string;
  qty: number;
  markPrice?: number;
  unrealizedUsd?: number;
  stopPrice?: number;
  stopReference?: number;
  stopQty?: number;
  stopAtEntry?: boolean;
};
export type Pack = {
  version: 1;
  day: string;
  asOf: string;
  fills: Fill[];
  positions: ImportedPosition[] | null;
  charts: Record<string, { daily: Bar[]; m5: Bar[]; stop?: number }>;
  equity?: EquitySeries;
  closingNlvUsd?: number;
  openingNlvUsd?: number;
  entryChecks?: DailyEntryChecks;
};
export const maxBytes = 800000;
export function parsePack(raw: string, day: string): Pack {
  const bad = () => {
    throw Error("Ungültiges Paket. Bitte den lokalen Export prüfen.");
  };
  if (new TextEncoder().encode(raw).length > maxBytes)
    throw Error("Datei zu groß (max. 800 KB).");
  let p: Pack;
  try {
    p = JSON.parse(raw);
  } catch {
    throw Error("Keine gültige JSON-Datei.");
  }
  if (
    !p ||
    p.version !== 1 ||
    !Array.isArray(p.fills) ||
    !p.charts ||
    typeof p.charts !== "object" ||
    Array.isArray(p.charts)
  )
    return bad();
  if (p.day !== day)
    throw Error("Falscher Handelstag. Öffne zuerst das passende Datum.");
  if (
    !/^\d{4}-\d\d-\d\d$/.test(day) ||
    typeof p.asOf !== "string" ||
    !Number.isFinite(Date.parse(p.asOf)) ||
    eastern(p.asOf).slice(0, 10) !== day
  )
    return bad();
  const symbol = (s: string) =>
    typeof s === "string" && /^[A-Z0-9][A-Z0-9.-]{0,13}$/.test(s);
  const positive = (n: number) => Number.isFinite(n) && n > 0;
  if (p.closingNlvUsd !== undefined &&
      (!positive(p.closingNlvUsd) || eastern(p.asOf) < day + " 16:00:00")) return bad();
  if (p.openingNlvUsd !== undefined && !positive(p.openingNlvUsd)) return bad();
  const ids = new Set<string>();
  const fills = p.fills.map((f) => {
    if (
      !f ||
      !symbol(f.symbol) ||
      ![f.id, f.order_key].every(
        (x) => typeof x === "string" && /^[\w.:-]{1,100}$/.test(x),
      ) ||
      ids.has(f.id) ||
      !positive(f.price) ||
      (f.initial_stop !== undefined && !positive(f.initial_stop)) ||
      !Number.isFinite(f.qty) ||
      !f.qty ||
      !Number.isFinite(f.fee) ||
      typeof f.stamp !== "string" ||
      !Number.isFinite(Date.parse(f.stamp)) ||
      Date.parse(f.stamp) > Date.parse(p.asOf)
    )
      return bad();
    ids.add(f.id);
    return {
      id: f.id,
      order_key: f.order_key,
      stamp: new Date(f.stamp).toISOString(),
      symbol: f.symbol,
      price: f.price,
      qty: f.qty,
      fee: f.fee,
      initial_stop: f.initial_stop,
      plannedRiskPct: Number.isFinite(f.plannedRiskPct) && f.plannedRiskPct! > 0 ? f.plannedRiskPct : undefined,
      realized: Number.isFinite(f.realized) ? f.realized : undefined,
      ignored: f.ignored === true,
      closing: f.closing === true,
      order_type: typeof f.order_type === "string" && /^[A-Z _-]{1,24}$/.test(f.order_type) ? f.order_type : undefined,
    };
  });
  const charts: Pack["charts"] = {};
  for (const [s, c] of Object.entries(p.charts)) {
    if (!symbol(s) || !c || (c.stop !== undefined && !positive(c.stop)))
      return bad();
    function rows(a: Bar[], daily: boolean) {
      if (!Array.isArray(a)) return bad();
      return a.map((b, i) => {
        if (
          !b ||
          !Number.isSafeInteger(b.t) ||
          b.t < 0 ||
          b.t > Date.parse(p.asOf) ||
          (i && a[i - 1].t >= b.t) ||
          (!daily && (!eastern(b.t).startsWith(day) || b.t % 300000 !== 0)) ||
          ![b.o, b.h, b.l, b.c].every(positive) ||
          b.h < Math.max(b.o, b.c) ||
          b.l > Math.min(b.o, b.c) ||
          !Number.isFinite(b.v) ||
          b.v < 0 ||
          (b.vw !== undefined && !positive(b.vw))
        )
          return bad();
        const { t, o, h, l, c, v, vw } = b;
        return { t, o, h, l, c, v, vw };
      });
    }
    const dailyDays = new Set<string>();
    charts[s] = {
      daily: rows(c.daily, true).filter((bar) => {
        const session = dailySessionDate(bar.t);
        if (dailyDays.has(session)) return false;
        dailyDays.add(session);
        return true;
      }),
      m5: rows(c.m5, false),
      stop: c.stop,
    };
  }
  if (p.positions !== null && !Array.isArray(p.positions)) return bad();
  const positions =
    p.positions?.map((x) => {
      if (!x || !symbol(x.symbol) || !Number.isFinite(x.qty)) return bad();
      return {
        symbol: x.symbol, qty: x.qty,
        markPrice: x.markPrice !== undefined && positive(x.markPrice) ? x.markPrice : undefined,
        unrealizedUsd: Number.isFinite(x.unrealizedUsd) ? x.unrealizedUsd : undefined,
        stopPrice: x.stopPrice !== undefined && positive(x.stopPrice) ? x.stopPrice : undefined,
        stopReference: x.stopReference !== undefined && positive(x.stopReference) ? x.stopReference : undefined,
        stopQty: x.stopQty !== undefined && positive(x.stopQty) ? x.stopQty : undefined,
        stopAtEntry: typeof x.stopAtEntry === "boolean" ? x.stopAtEntry : undefined,
      };
    }) ?? null;
  const equity = parseEquity(p.equity, day);
  if (p.equity !== undefined && !equity) return bad();
  return { version: 1, day, asOf: p.asOf, fills, charts, positions, equity, closingNlvUsd: p.closingNlvUsd, openingNlvUsd: p.openingNlvUsd };
}
