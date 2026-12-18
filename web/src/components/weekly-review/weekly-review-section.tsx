import { createHash } from "node:crypto";
import Link from "next/link";
import { broker } from "@/app/daily-review/feeds";
import { getWeeklyReviewData, getWeeklyTickerSuggestions } from "@/lib/data/weekly-review";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import type { WeeklyReviewTradeRow } from "@/lib/supabase/types";
import { shiftTradeDate } from "@/lib/trade-date";
import type { WeeklyChart, WeeklyEntry } from "./weekly-charts";
import { WeeklyReviewForm } from "./weekly-review-form";

export async function WeeklyReviewSection({ monday, startReview }: {
  monday: string;
  startReview: boolean;
}) {
  const { data, error } = await getWeeklyReviewData(monday, shiftTradeDate(monday, 4), startReview);

  if (error) return <p className="text-sm text-negative">{error}</p>;
  if (!data) {
    return (
      <Link prefetch={false} href={`/weekly-review?week=${monday}&edit=1`}
        className="inline-flex rounded-md border border-border px-3 py-2 text-sm font-medium hover:bg-surface-hover">
        Weekly Review beginnen
      </Link>
    );
  }

  const [tickerSuggestions, charts] = await Promise.all([
    getWeeklyTickerSuggestions(),
    monday < "2026-12-14" ? null : Promise.all(Array.from({ length: 5 }, async (_, offset) => {
      const day = shiftTradeDate(monday, offset);
      const studies = data.studies.filter((study) => study.day === day);
      const snapshot = await broker(day).catch(() => null);
      const events = snapshot?.events ?? [];
      const tickers = new Set([...studies.map((study) => study.ticker), ...events.map((event) => event.symbol)]);
      return Array.from(tickers, (ticker): WeeklyChart => ({
        day, ticker, chart: snapshot?.local?.charts[ticker],
        events: events.filter((event) => event.symbol === ticker),
      }));
    })).then((days) => days.flat()),
  ]);

  const entries: WeeklyEntry[] = (charts ?? []).flatMap((chart) => chart.events.flatMap((fill) => {
    if (fill.ignored || !/^(Entry |Add |Exit → )/.test(fill.action)) return [];
    const key = createHash("sha256").update(JSON.stringify([data.review.id, chart.day, chart.ticker, fill.order_key, Math.sign(fill.qty)])).digest("hex");
    const id = `${key.slice(0, 8)}-${key.slice(8, 12)}-${key.slice(12, 16)}-${key.slice(16, 20)}-${key.slice(20, 32)}`;
    return [{ id, day: chart.day, ticker: chart.ticker, fill }];
  }));

  const existing = new Set(data.trades.map((trade) => trade.id));
  const missing = entries.filter((entry) => !existing.has(entry.id));
  let entryError = false;
  if (missing.length) {
    const db = getSupabaseAdmin();
    const { error: saveError } = await db.from("weekly_review_trades").upsert(missing.map(({ id, ticker, fill }) => ({
      id, review_id: data.review.id, ticker, seite: fill.qty > 0 ? "Long" : "Short",
    })), { onConflict: "id", ignoreDuplicates: true });
    const { data: saved, error: loadError } = await db.from("weekly_review_trades")
      .select("*").eq("review_id", data.review.id).in("id", missing.map((entry) => entry.id));
    if (saveError || loadError) entryError = true;
    data.trades.push(...((saved ?? []) as WeeklyReviewTradeRow[]));
  }

  return <>
    {entryError && <p className="text-sm text-negative">Einige Eingabefelder für automatische Trade-Karten konnten nicht geladen werden.</p>}
    <WeeklyReviewForm {...data} charts={charts} entries={entries} tickerSuggestions={tickerSuggestions} />
  </>;
}
