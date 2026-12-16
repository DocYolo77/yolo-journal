"use server";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { getAggregateBars } from "@/lib/market-data/massive-client";
import { fetchFlexStatementXml } from "@/lib/broker/ibkr-flex-client";
import { extractElements } from "@/lib/broker/ibkr-flex-xml";
import {
  compute,
  eastern,
  type Fill,
  type Snapshot,
} from "@/lib/review-engine";

function date(day: string) {
  if (!/^\d{4}-\d\d-\d\d$/.test(day) || !Number.isFinite(Date.parse(day)))
    throw Error();
  return Date.parse(day);
}
export async function broker(day: string, refresh = false): Promise<Snapshot> {
  const db = getSupabaseAdmin();
  const end = new Date(date(day) + 36 * 3600000).toISOString();
  let notice = "IBKR · gespeicherte Ausführungen";
  if (refresh) {
    if (!process.env.IBKR_FLEX_TOKEN || !process.env.IBKR_FLEX_TRADES_QUERY_ID)
      notice = "IBKR Flex nicht eingerichtet · nur Archiv";
    else
      try {
        const xml = await fetchFlexStatementXml("trades");
        const records = [
          ...extractElements(xml, "TradeConfirm"),
          ...extractElements(xml, "Trade"),
        ].filter((r) => r.assetCategory === "STK" && r.currency === "USD");
        const fills = records.map((r) => {
          const m = r.dateTime?.match(
            /^(\d{4})(\d\d)(\d\d)[; ](\d\d)(\d\d)(\d\d)$/,
          );
          const id = r.ibExecID || r.execID || r.tradeID,
            order_key = r.ibOrderID;
          const qty = Math.abs(Number(r.quantity)),
            price = Number(r.tradePrice || r.price),
            fee = r.ibCommission || r.commission;
          if (
            !m ||
            !id ||
            !["O", "OPEN", "C", "CLOSE"].includes(r.openCloseIndicator) ||
            !order_key ||
            order_key === "0" ||
            !r.symbol ||
            !fee ||
            !Number.isFinite(+fee) ||
            !(price > 0 && qty > 0) ||
            !["BUY", "SELL"].includes(r.buySell)
          )
            throw Error();
          const stamp = new Date(
            m[1] +
              "-" +
              m[2] +
              "-" +
              m[3] +
              "T" +
              m[4] +
              ":" +
              m[5] +
              ":" +
              m[6] +
              "Z",
          ).toISOString();
          return {
            id,
            order_key,
            symbol: r.symbol,
            closing: ["C", "CLOSE"].includes(r.openCloseIndicator),
            stamp,
            qty: r.buySell === "BUY" ? qty : -qty,
            price,
            fee: -Number(fee),
          };
        });
        if (fills.length) {
          const { error } = await db
            .from("journal_executions")
            .upsert(fills, { onConflict: "id" });
          if (error) throw Error();
        }
        notice = fills.length
          ? "Flex abgerufen · Meldungen können verzögert sein"
          : "Keine USD-Aktienfills im Flex-Bericht · Archiv";
      } catch {
        notice = "Flex-Abruf fehlgeschlagen · nur Archiv";
      }
  }
  const all: Fill[] = [];
  for (let i = 0; ; i += 500) {
    const { data, error } = await db
      .from("journal_executions")
      .select("*")
      .lt("stamp", end)
      .order("stamp")
      .order("id")
      .range(i, i + 499);
    if (error)
      return {
        ...compute([], day),
        notice: "Brokerarchiv nicht verfügbar · Migration prüfen",
      };
    all.push(...(data as Fill[]));
    if (data.length < 500) break;
  }
  const result = compute(all, day);
  if (result.incomplete) notice += " · Einstieg fehlt, Historie ergänzen";
  return {
    ...result,
    notice:
      notice +
      (result.events.length
        ? " · letzter Fill " + eastern(result.events.at(-1)!.stamp) + " ET"
        : " · keine Fills für diesen Tag im Archiv"),
  };
}
export async function bars(symbol: string, day: string, daily: boolean) {
  const t = date(day);
  if (!/^[A-Z0-9.\-]{1,14}$/.test(symbol)) return [];
  try {
    return (
      await getAggregateBars({
        ticker: symbol,
        multiplier: daily ? 1 : 5,
        timespan: daily ? "day" : "minute",
        from: new Date(t - (daily ? 400 : 0) * 86400000)
          .toISOString()
          .slice(0, 10),
        to: day,
        sort: "asc",
        limit: 50000,
        adjusted: false,
      })
    ).filter((b) =>
      daily ? eastern(b.t).slice(0, 10) <= day : eastern(b.t).startsWith(day),
    );
  } catch {
    return [];
  }
}
