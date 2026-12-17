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

  const tickerSuggestions = await getWeeklyTickerSuggestions();
  return <WeeklyReviewForm {...data} tickerSuggestions={tickerSuggestions} />;
}
