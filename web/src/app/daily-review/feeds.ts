"use server";
import { getSupabaseAuthServerClient } from "@/lib/supabase/auth-server";
import { compute, dailySessionDate, eastern, type Snapshot } from "@/lib/review-engine";
import { maxBytes, parseEquity, parsePack, type Pack } from "@/lib/review-package";
import { checkDailyEntries } from "@/lib/daily-entry-check";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { getAggregateBars } from "@/lib/market-data/massive-client";
import { portfolioOf } from "@/lib/portfolio";
import { adjacentTradingWeekday, shiftTradeDate } from "@/lib/trade-date";
import { visualDailyStart } from "@/lib/review-visuals";
import { createHash } from "node:crypto";
// The newest package that still parses. Versions hold up to 800 KB each and a
// day can have nine of them, so an older one is only fetched when needed.
async function latest(day: string) {
  const db = await getSupabaseAuthServerClient();
  for (let version = 0; version < 4; version++) {
    const { data, error } = await db
      .from("review_packages")
      .select("payload,digest")
      .eq("day", day)
      .order("imported_at", { ascending: false })
      .range(version, version);
    if (error) throw Error("Importarchiv nicht erreichbar");
    const row = data?.[0];
    if (!row) return null;
    try {
      const { entryChecks, ...core } = row.payload as Pack;
      return { pack: { ...parsePack(JSON.stringify(core), day), entryChecks }, digest: row.digest };
    } catch {
      console.warn("Ungültiges Review-Importpaket im Archiv", day);
    }
  }
  return null;
}
export async function uploadPackage(day: string, raw: string) {
  let pack: Pack;
  try {
    pack = parsePack(raw, day);
  } catch (error) {
    return error instanceof Error && error.message ? error.message : "Ungültige Datei oder falscher Handelstag.";
  }
  const db = await getSupabaseAuthServerClient();
  const current = await latest(day);
  if (current && Date.parse(current.pack.asOf) > Date.parse(pack.asOf))
    return "Ein neuerer Datenstand ist bereits vorhanden.";
  if (current) {
    const savedEntries = new Map(current.pack.fills.map((fill) => [fill.id, fill]));
    pack.fills = pack.fills.map((fill) => {
      const saved = savedEntries.get(fill.id);
      return { ...fill, initial_stop: saved?.initial_stop ?? fill.initial_stop, plannedRiskPct: saved?.plannedRiskPct ?? fill.plannedRiskPct };
    });
  }
  if (eastern(pack.asOf) >= day + " 16:00:00") {
    const { data: { user } } = await db.auth.getUser();
    if (!user) return "Bitte erneut anmelden.";
    const journal = getSupabaseAdmin();
    const { data, error } = await journal.from("daily_reviews")
      .select("plays,daily_review_watchlist(ticker)").eq("trade_date", day).maybeSingle();
    if (error) return "Watchlist konnte nicht geprüft werden.";
    const tickers = Array.from(new Set((data?.daily_review_watchlist ?? []).map(({ ticker }) => ticker.trim().toUpperCase()).filter(Boolean)));
    let studyTickers: string[] = [];
    try {
      const plays: unknown = JSON.parse(data?.plays ?? "[]");
      if (Array.isArray(plays)) {
        studyTickers = plays.flatMap((play) => {
          const ticker = Array.isArray(play) && typeof play[0] === "string" ? play[0].trim().toUpperCase() : "";
          return /^[A-Z0-9][A-Z0-9.-]{0,13}$/.test(ticker) ? [ticker] : [];
        });
      }
    } catch {
      // Older reviews may store study notes as plain text.
    }
    // Everything the Charts tab offers as a chip should have candles: the day's
    // fills, open positions and the recent trades shown under Traktion.
    const recent = compute(pack.fills, day);
    const tradedTickers = [
      ...recent.events.map((event) => event.symbol),
      ...recent.pulse.map((entry) => entry.symbol),
      ...(pack.positions ?? []).map((position) => position.symbol),
    ].map((ticker) => ticker.trim().toUpperCase()).filter((ticker) => /^[A-Z0-9][A-Z0-9.-]{0,13}$/.test(ticker));
    const chartTickers = [...new Set(["QQQ", "SPY", ...tickers, ...studyTickers, ...tradedTickers])];
    if (process.env.MASSIVE_API_KEY) {
      for (let i = 0; i < chartTickers.length; i += 4) {
        await Promise.all(chartTickers.slice(i, i + 4).map(async (ticker) => {
          const chart = pack.charts[ticker];
          const regular = chart?.m5.filter((bar) => {
            const time = eastern(bar.t).slice(11, 16);
            return time >= "09:30" && time < "16:00";
          });
          const hasDailyHistory = chart?.daily.some((bar) => dailySessionDate(bar.t) < day);
          if (regular?.length === 78 && hasDailyHistory) return;
          const [m5, daily] = await Promise.all([
            regular?.length === 78 ? chart!.m5 : getAggregateBars({
              ticker, multiplier: 5, timespan: "minute", from: day, to: day, adjusted: false, sort: "asc",
            }).catch(() => chart?.m5 ?? []),
            hasDailyHistory ? chart!.daily : getAggregateBars({
              ticker, multiplier: 1, timespan: "day", from: shiftTradeDate(day, -140), to: day, adjusted: false, sort: "asc",
            }).catch(() => chart?.daily ?? []),
          ]);
          if (m5.length || daily.length) {
            const asOf = Date.parse(pack.asOf);
            const candidate = {
              ...chart,
              m5: m5.filter((bar) => bar.t + 300000 <= asOf),
              daily: daily.filter((bar) => bar.t <= asOf),
            };
            const charts = { ...pack.charts, [ticker]: candidate };
            const rawCandidate = JSON.stringify({ ...pack, charts });
            if (Buffer.byteLength(rawCandidate) <= maxBytes) {
              try {
                pack.charts = parsePack(rawCandidate, day).charts;
              } catch {
                // Preserve validated imported bars when the fallback feed is incomplete.
              }
            }
          }
        }));
      }
    }
    pack.entryChecks = checkDailyEntries(pack, tickers);
  }
  const digest = createHash("sha256")
    .update(JSON.stringify(pack))
    .digest("hex");
  if (current?.digest === digest) return "Bereits importiert.";
  const { error } = await db
    .from("review_packages")
    .insert({ day, payload: pack, digest });
  if (error && error.code !== "23505")
    return "Import fehlgeschlagen. Anmeldung und Migration prüfen.";
  // The broker's closing value replaces a number typed by hand.
  if (pack.closingNlvUsd !== undefined) {
    const journal = getSupabaseAdmin();
    const { error: closeError } = await journal.from("daily_reviews")
      .update({ nlv_close: pack.closingNlvUsd }).eq("trade_date", day);
    if (closeError) return "Import gespeichert. NLV Close konnte nicht übernommen werden.";
  }
  return error ? "Bereits im Archiv." : "Import gespeichert.";
}
export async function saveEntryRisk(day: string, fillId: string, stop: number | null, plan: number | null) {
  const db = await getSupabaseAuthServerClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return "Bitte erneut anmelden.";
  const current = await latest(day);
  if (!current) return "IBKR-Import fehlt.";
  const { pack } = current;
  const entry = compute(pack.fills, day, Infinity).pulse.find((lot) => lot.id === fillId);
  if (!entry) return "Einstieg fehlt.";
  if (stop !== null && (!Number.isFinite(stop) || stop <= 0 ||
      (entry.price - stop) * Math.sign(entry.qty) <= 0 || (entry.initial_stop !== undefined && entry.initial_stop !== stop))) {
    return "Initialstop muss zur Einstiegsrichtung passen. Ein bereits belegter Initialstop bleibt fixiert.";
  }
  if (plan !== null && ![0.25, 0.5, 1].includes(plan)) return "Ungültiger Risk State.";
  const fills = pack.fills.map((fill) => fill.order_key === entry.order_key && fill.symbol === entry.symbol &&
    eastern(fill.stamp).slice(0, 10) === eastern(entry.stamp).slice(0, 10) && Math.sign(fill.qty) === Math.sign(entry.qty)
    ? { ...fill, initial_stop: stop ?? fill.initial_stop, plannedRiskPct: plan ?? fill.plannedRiskPct }
    : fill);
  const payload = { ...pack, fills };
  const digest = createHash("sha256").update(JSON.stringify(payload)).digest("hex");
  if (digest === current.digest) return null;
  const { error } = await db.from("review_packages").insert({ day, payload, digest });
  return error && error.code !== "23505" ? "Initialrisiko konnte nicht gespeichert werden." : null;
}
export async function broker(day: string): Promise<Snapshot> {
  const current = await latest(day);
  let openingNlvUsd = current?.pack.openingNlvUsd;
  let openingNlvSource: Snapshot["openingNlvSource"] = openingNlvUsd == null ? undefined : "IBKR";
  let before: Pack | undefined;
  if (day >= visualDailyStart && openingNlvUsd === undefined) {
    const previousDay = adjacentTradingWeekday(day, -1);
    const previous = await latest(previousDay).catch(() => null);
    before = previous?.pack;
    if (previous?.pack.closingNlvUsd !== undefined) {
      openingNlvUsd = previous.pack.closingNlvUsd;
      openingNlvSource = "IBKR";
    } else {
      const { data } = await getSupabaseAdmin().from("daily_reviews").select("nlv_close")
        .eq("trade_date", previousDay).gt("nlv_close", 0).maybeSingle();
      openingNlvUsd = data?.nlv_close ?? undefined;
      if (openingNlvUsd !== undefined) openingNlvSource = "Journal";
    }
  }
  let equity = current?.pack.equity;
  if (!equity) {
    const db = await getSupabaseAuthServerClient();
    const { data } = await db
      .from("review_packages")
      .select("equity:payload->equity")
      .gte("day", day.slice(0, 4) + "-01-01")
      .lte("day", day)
      .not("payload->equity", "is", "null")
      .order("day", { ascending: false })
      .order("imported_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    equity = parseEquity(data?.equity, day);
  }
  if (!current)
    return {
      ...compute([], day),
      openingNlvUsd,
      openingNlvSource,
      equity,
      // The morning starts with the book of the night before, measured against today's base.
      before: (before && portfolioOf({ ...compute(before.fills, before.day), local: before, openingNlvUsd, notice: "" })) ?? undefined,
      notice: "Noch kein lokaler Import für diesen Tag.",
    };
  const { pack } = current;
  const result = compute(pack.fills, day);
  const missing = [...new Set(result.events.map((f) => f.symbol))].filter(
    (s) => !pack.charts[s]?.daily.length || !pack.charts[s]?.m5.length,
  );
  return {
    ...result,
    openingNlvUsd,
    openingNlvSource,
    equity,
    local: pack,
    notice:
      "IBKR · lokaler Import · Stand " +
      eastern(pack.asOf) +
      " ET" +
      (result.incomplete ? " · Historie unvollständig" : "") +
      (missing.length
        ? " · Charts unvollständig für " + missing.join(", ")
        : ""),
  };
}
