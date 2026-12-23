import type { DailyEntryChecks } from "@/lib/daily-entry-check";
import { compute, dailySessionDate, eastern, type Fill } from "./review-engine";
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
// Package check. readPack collects every problem with its place in the JSON
// instead of stopping at the first one, so the import box can list them all at
// once and the feeding model knows exactly what to fix. Acceptance rules are
// unchanged: any error rejects the package. Warnings (packWarnings) never
// reject; they name gaps that silently weaken the review (no initial stop →
// no R, no closing NLV → no day % …).
const maxListed = 14;

export class PackError extends Error {
  constructor(readonly problems: string[]) {
    super(problems.length === 1 ? problems[0] : `${problems.length} Probleme im Paket:\n${problems.slice(0, maxListed).join("\n")}`
      + (problems.length > maxListed ? `\n… und ${problems.length - maxListed} weitere` : ""));
  }
}

export function parsePack(raw: string, day: string): Pack {
  const errors: string[] = [];
  const pack = readPack(raw, day, errors);
  if (errors.length || !pack) throw new PackError(errors.length ? errors : ["Ungültiges Paket."]);
  return pack;
}

/** Full check for the import box: all errors, and warnings for a valid package. */
export function inspectPack(raw: string, day: string): { pack: Pack | null; errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const pack = readPack(raw, day, errors);
  if (errors.length || !pack) return { pack: null, errors: errors.length ? errors : ["Ungültiges Paket."], warnings: [] };
  return { pack, errors, warnings: packWarnings(pack, day) };
}

function readPack(raw: string, day: string, errors: string[]): Pack | null {
  const fail = (message: string) => { errors.push(message); return undefined; };
  if (new TextEncoder().encode(raw).length > maxBytes) {
    fail("Datei zu groß (max. 800 KB).");
    return null;
  }
  let p: Pack;
  try {
    p = JSON.parse(raw);
  } catch (error) {
    fail(`Keine gültige JSON-Datei${error instanceof Error && error.message ? ` (${error.message})` : ""}.`);
    return null;
  }
  if (!p || typeof p !== "object" || Array.isArray(p)) {
    fail("Oberste Ebene muss ein JSON-Objekt sein.");
    return null;
  }
  if (p.version !== 1) fail(`version muss 1 sein (ist ${JSON.stringify(p.version) ?? "nicht gesetzt"}).`);
  if (!Array.isArray(p.fills)) fail("fills fehlt oder ist keine Liste (leere Liste [] ist erlaubt).");
  if (!p.charts || typeof p.charts !== "object" || Array.isArray(p.charts)) fail("charts fehlt oder ist kein Objekt (leeres Objekt {} ist erlaubt).");
  if (!/^\d{4}-\d\d-\d\d$/.test(day)) fail("Geöffnetes Datum ist ungültig.");
  if (p.day !== day) {
    fail(`Falscher Handelstag: day ist ${JSON.stringify(p.day) ?? "nicht gesetzt"}, geöffnet ist ${day}. Öffne zuerst das passende Datum.`);
    return null;
  }
  const asOfValid = typeof p.asOf === "string" && Number.isFinite(Date.parse(p.asOf));
  if (!asOfValid) fail("asOf fehlt oder ist kein gültiger Zeitstempel (ISO, z. B. 2026-12-18T21:00:00Z).");
  else if (eastern(p.asOf).slice(0, 10) !== day) fail(`asOf liegt nicht am Handelstag (ET): ${eastern(p.asOf)} ET.`);
  const asOf = asOfValid ? Date.parse(p.asOf) : Infinity;
  const symbol = (s: string) =>
    typeof s === "string" && /^[A-Z0-9][A-Z0-9.-]{0,13}$/.test(s);
  const positive = (n: number) => Number.isFinite(n) && n > 0;
  if (p.closingNlvUsd !== undefined) {
    if (!positive(p.closingNlvUsd)) fail("closingNlvUsd muss eine Zahl > 0 sein.");
    else if (asOfValid && eastern(p.asOf) < day + " 16:00:00") fail(`closingNlvUsd nur mit asOf nach 16:00 ET erlaubt (asOf ist ${eastern(p.asOf).slice(11, 16)} ET).`);
  }
  if (p.openingNlvUsd !== undefined && !positive(p.openingNlvUsd)) fail("openingNlvUsd muss eine Zahl > 0 sein.");
  const ids = new Set<string>();
  const fills: Fill[] = [];
  (Array.isArray(p.fills) ? p.fills : []).forEach((f, i) => {
    const where = `fills[${i}]${f && typeof f.symbol === "string" ? ` (${f.symbol})` : ""}`;
    if (!f || typeof f !== "object") return void fail(`${where}: ist kein Objekt.`);
    const problems: string[] = [];
    if (!symbol(f.symbol)) problems.push("symbol ungültig (Großbuchstaben, z. B. MU)");
    if (typeof f.id !== "string" || !/^[\w.:-]{1,100}$/.test(f.id)) problems.push("id fehlt oder enthält unerlaubte Zeichen");
    else if (ids.has(f.id)) problems.push(`id ${f.id} doppelt`);
    if (typeof f.order_key !== "string" || !/^[\w.:-]{1,100}$/.test(f.order_key)) problems.push("order_key fehlt oder enthält unerlaubte Zeichen");
    if (!positive(f.price)) problems.push("price muss > 0 sein");
    if (f.initial_stop !== undefined && !positive(f.initial_stop)) problems.push("initial_stop muss > 0 sein oder weggelassen werden");
    if (!Number.isFinite(f.qty) || !f.qty) problems.push("qty fehlt oder ist 0 (Kauf positiv, Verkauf negativ)");
    if (!Number.isFinite(f.fee)) problems.push("fee fehlt (0 ist erlaubt)");
    if (typeof f.stamp !== "string" || !Number.isFinite(Date.parse(f.stamp))) problems.push("stamp ist kein gültiger Zeitstempel");
    else if (Date.parse(f.stamp) > asOf) problems.push("stamp liegt nach asOf");
    if (problems.length) return void fail(`${where}: ${problems.join(", ")}.`);
    ids.add(f.id);
    fills.push({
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
    });
  });
  const charts: Pack["charts"] = {};
  const chartInput = p.charts && typeof p.charts === "object" && !Array.isArray(p.charts) ? p.charts : {};
  for (const [s, c] of Object.entries(chartInput)) {
    if (!symbol(s)) { fail(`charts.${s}: Tickername ungültig.`); continue; }
    if (!c || typeof c !== "object") { fail(`charts.${s}: ist kein Objekt mit daily und m5.`); continue; }
    if (c.stop !== undefined && !positive(c.stop)) fail(`charts.${s}.stop muss > 0 sein oder weggelassen werden.`);
    function rows(a: Bar[], daily: boolean) {
      const where = `charts.${s}.${daily ? "daily" : "m5"}`;
      if (!Array.isArray(a)) {
        fail(`${where} fehlt oder ist keine Liste (leere Liste [] ist erlaubt).`);
        return [];
      }
      let bad = 0;
      let first = "";
      const checked = a.map((b, i) => {
        const problem = !b ? "keine Kerze"
          : !Number.isSafeInteger(b.t) || b.t < 0 ? "t ist kein Zeitstempel in Millisekunden"
          : b.t > asOf ? "t liegt nach asOf"
          : i && a[i - 1]?.t >= b.t ? "nicht aufsteigend sortiert oder doppelt"
          : !daily && !eastern(b.t).startsWith(day) ? "nicht am Handelstag"
          : !daily && b.t % 300000 !== 0 ? "nicht auf dem 5-Minuten-Raster"
          : ![b.o, b.h, b.l, b.c].every(positive) ? "o/h/l/c müssen > 0 sein"
          : b.h < Math.max(b.o, b.c) || b.l > Math.min(b.o, b.c) ? "h/l passen nicht zu o/c"
          : !Number.isFinite(b.v) || b.v < 0 ? "v fehlt oder ist negativ"
          : b.vw !== undefined && !positive(b.vw) ? "vw muss > 0 sein oder weggelassen werden"
          : "";
        if (problem) { bad++; first ||= `${where}[${i}]: ${problem}`; return null; }
        const { t, o, h, l, c, v, vw } = b;
        return { t, o, h, l, c, v, vw };
      });
      if (bad) {
        fail(bad === 1 ? `${first}.` : `${first} (insgesamt ${bad} fehlerhafte Kerzen).`);
        return [];
      }
      return checked as Bar[];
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
  let positions: ImportedPosition[] | null = null;
  if (p.positions !== null && !Array.isArray(p.positions)) fail("positions fehlt: Liste der offenen Bestände oder null, wenn unbekannt.");
  else if (Array.isArray(p.positions))
    positions = p.positions.flatMap((x, i) => {
      if (!x || !symbol(x.symbol) || !Number.isFinite(x.qty)) {
        fail(`positions[${i}]: symbol oder qty ungültig.`);
        return [];
      }
      return [{
        symbol: x.symbol, qty: x.qty,
        markPrice: x.markPrice !== undefined && positive(x.markPrice) ? x.markPrice : undefined,
        unrealizedUsd: Number.isFinite(x.unrealizedUsd) ? x.unrealizedUsd : undefined,
        stopPrice: x.stopPrice !== undefined && positive(x.stopPrice) ? x.stopPrice : undefined,
        stopReference: x.stopReference !== undefined && positive(x.stopReference) ? x.stopReference : undefined,
        stopQty: x.stopQty !== undefined && positive(x.stopQty) ? x.stopQty : undefined,
        stopAtEntry: typeof x.stopAtEntry === "boolean" ? x.stopAtEntry : undefined,
      }];
    });
  const equity = parseEquity(p.equity, day);
  if (p.equity !== undefined && !equity) fail("equity.points ungültig: mindestens 2 Punkte {day, value}, aufsteigend, alle vor dem Handelstag, value > 0.");
  if (errors.length) return null;
  return { version: 1, day, asOf: p.asOf, fills, charts, positions, equity, closingNlvUsd: p.closingNlvUsd, openingNlvUsd: p.openingNlvUsd };
}

/** Gaps that do not reject the package but weaken the review. */
export function packWarnings(pack: Pack, day: string): string[] {
  const warnings: string[] = [];
  const list = (items: string[]) => [...new Set(items)].join(", ");
  const { events } = compute(pack.fills, day);
  const noStop = events.filter((event) => !event.ignored && /^(Entry|Add) /.test(event.action) && event.initial_stop === undefined);
  if (noStop.length) warnings.push(`${noStop.length} Einstieg${noStop.length === 1 ? "" : "e"} ohne initial_stop (${list(noStop.map((event) => event.symbol))}): kein R, bis der Stop nachgetragen ist.`);
  const orphans = events.filter((event) => event.action.startsWith("Abbau"));
  if (orphans.length) warnings.push(`Schluss ohne Einstieg in der Historie (${list(orphans.map((event) => event.symbol))}): die Fills-Historie reicht nicht weit genug zurück.`);
  const traded = [...new Set(pack.fills.filter((fill) => eastern(fill.stamp).startsWith(day)).map((fill) => fill.symbol))];
  const noChart = traded.filter((ticker) => !pack.charts[ticker]);
  if (noChart.length) warnings.push(`Kein Chartsatz für gehandelte Ticker (${list(noChart)}): das Replay nutzt den Massive-Fallback.`);
  const noM5 = traded.filter((ticker) => pack.charts[ticker] && !pack.charts[ticker].m5.length);
  if (noM5.length) warnings.push(`Keine m5-Kerzen für gehandelte Ticker (${list(noM5)}).`);
  const short = Object.entries(pack.charts).filter(([, chart]) => chart.daily.length > 0 && chart.daily.length < 51);
  if (short.length) warnings.push(`Weniger als 51 Tageskerzen, RVOL fehlt: ${short.map(([ticker, chart]) => `${ticker} (${chart.daily.length})`).join(", ")}.`);
  const closed = eastern(pack.asOf) >= day + " 16:00:00";
  if (!closed) warnings.push(`Datenstand vor Börsenschluss (${eastern(pack.asOf).slice(11, 16)} ET): der Tag ist noch nicht vollständig.`);
  if (closed && pack.closingNlvUsd === undefined) warnings.push("closingNlvUsd fehlt: Tages-% und Monatsrendite bleiben unvollständig.");
  if (pack.openingNlvUsd === undefined) warnings.push("openingNlvUsd fehlt: der heutige Tag lässt sich nicht an die Equity-Kurve anhängen.");
  if (!pack.equity) warnings.push("equity fehlt: Equity-Chart und Monatsrendite ohne Verlauf.");
  if (pack.positions === null) warnings.push("positions ist null: offene Bestände unbekannt, Heat nicht berechenbar.");
  // Same stop sources as the heat calculation: documented stop, IBKR REPLACED
  // stop (stopReference) or a documented stop at entry.
  const unprotected = (pack.positions ?? []).filter((position) => position.qty
    && position.stopPrice === undefined && position.stopReference === undefined && !position.stopAtEntry);
  const unpriced = (pack.positions ?? []).filter((position) => position.qty && position.markPrice === undefined);
  if (unpriced.length) warnings.push(`Offene Position ohne markPrice (${list(unpriced.map((position) => position.symbol))}): offener Gewinn und Heat fehlen.`);
  if (unprotected.length) warnings.push(`Offene Position ohne Stop (${list(unprotected.map((position) => position.symbol))}): Heat unvollständig.`);
  return warnings;
}
