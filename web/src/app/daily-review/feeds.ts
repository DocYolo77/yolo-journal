"use server";
import { getSupabaseAuthServerClient } from "@/lib/supabase/auth-server";
import { compute, eastern, type Snapshot } from "@/lib/review-engine";
import { parseEquity, parsePack, type Pack } from "@/lib/review-package";
import { checkDailyEntries } from "@/lib/daily-entry-check";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { getAggregateBars } from "@/lib/market-data/massive-client";
import { shiftTradeDate } from "@/lib/trade-date";
import { createHash } from "node:crypto";
async function latest(day: string) {
  const db = await getSupabaseAuthServerClient();
  const { data, error } = await db
    .from("review_packages")
    .select("payload,digest")
    .eq("day", day)
    .order("imported_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw Error("Importarchiv nicht erreichbar");
  return data
    ? {
        pack: (() => {
          const { entryChecks, ...core } = data.payload as Pack;
          return { ...parsePack(JSON.stringify(core), day), entryChecks };
        })(),
        digest: data.digest,
      }
    : null;
}
export async function uploadPackage(day: string, raw: string) {
  let pack: Pack;
  try {
    pack = parsePack(raw, day);
  } catch {
    return "Ungültige Datei oder falscher Handelstag.";
  }
  const db = await getSupabaseAuthServerClient();
  if (eastern(pack.asOf) >= day + " 16:00:00") {
    const { data: { user } } = await db.auth.getUser();
    if (!user) return "Bitte erneut anmelden.";
    const journal = getSupabaseAdmin();
    const { data, error } = await journal.from("daily_reviews")
      .select("daily_review_watchlist(ticker)").eq("trade_date", day).maybeSingle();
    if (error) return "Watchlist konnte nicht geprüft werden.";
    const tickers = Array.from(new Set((data?.daily_review_watchlist ?? []).map(({ ticker }) => ticker.trim().toUpperCase()).filter(Boolean)));
    const checkCharts = { ...pack.charts };
    if (process.env.MASSIVE_API_KEY) {
      for (let i = 0; i < tickers.length; i += 4) {
        await Promise.all(tickers.slice(i, i + 4).map(async (ticker) => {
          const chart = checkCharts[ticker];
          const regular = chart?.m5.filter((bar) => {
            const time = eastern(bar.t).slice(11, 16);
            return time >= "09:30" && time < "16:00";
          });
          const hasPreviousClose = chart?.daily.some((bar) => eastern(bar.t).slice(0, 10) < day);
          if (regular?.length === 78 && hasPreviousClose) return;
          const [m5, daily] = await Promise.all([
            regular?.length === 78 ? chart!.m5 : getAggregateBars({
              ticker, multiplier: 5, timespan: "minute", from: day, to: day, adjusted: false, sort: "asc",
            }).catch(() => chart?.m5 ?? []),
            hasPreviousClose ? chart!.daily : getAggregateBars({
              ticker, multiplier: 1, timespan: "day", from: shiftTradeDate(day, -8), to: day, adjusted: false, sort: "asc",
            }).catch(() => chart?.daily ?? []),
          ]);
          checkCharts[ticker] = { ...chart, m5, daily };
        }));
      }
    }
    pack.entryChecks = checkDailyEntries({ ...pack, charts: checkCharts }, tickers);
  }
  const digest = createHash("sha256")
    .update(JSON.stringify(pack))
    .digest("hex");
  const current = await latest(day);
  if (current?.digest === digest) return "Bereits importiert.";
  if (current && Date.parse(current.pack.asOf) > Date.parse(pack.asOf))
    return "Ein neuerer Datenstand ist bereits vorhanden.";
  const { error } = await db
    .from("review_packages")
    .insert({ day, payload: pack, digest });
  return error
    ? error.code === "23505"
      ? "Bereits im Archiv."
      : "Import fehlgeschlagen. Anmeldung und Migration prüfen."
    : "Import gespeichert.";
}
export async function broker(day: string): Promise<Snapshot> {
  const current = await latest(day);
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
      equity,
      notice: "Noch kein lokaler Import für diesen Tag.",
    };
  const { pack } = current;
  const result = compute(pack.fills, day);
  const missing = [...new Set(result.events.map((f) => f.symbol))].filter(
    (s) => !pack.charts[s]?.daily.length || !pack.charts[s]?.m5.length,
  );
  return {
    ...result,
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
