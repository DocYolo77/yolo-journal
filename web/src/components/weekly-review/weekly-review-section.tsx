import { broker } from "@/app/daily-review/feeds";
import type { WeeklyChart } from "./weekly-charts";
import Link from "next/link";
import { getWeeklyReviewData, getWeeklyTickerSuggestions } from "@/lib/data/weekly-review";
import { shiftTradeDate } from "@/lib/trade-date";
import { WeeklyReviewForm } from "./weekly-review-form";

export async function WeeklyReviewSection({ monday, overviewHref, startReview }: {
  monday: string;
  overviewHref: string;
  startReview: boolean;
}) {
  const { data, error } = await getWeeklyReviewData(monday, shiftTradeDate(monday, 4), startReview);

  if (error) return <p className="text-sm text-negative">{error}</p>;
  if (!data) {
    return (
      <Link prefetch={false} href={`${overviewHref}&weekly=edit#weekly-review`}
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
  return <WeeklyReviewForm {...data} charts={charts} tickerSuggestions={tickerSuggestions} />;
}
