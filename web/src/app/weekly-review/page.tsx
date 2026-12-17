import { redirect } from "next/navigation";
import { getTradingWeekBounds, isValidTradeDate, shiftTradeDate } from "@/lib/trade-date";

export default async function WeeklyReviewPage({ searchParams }: {
  searchParams: Promise<{ week?: string }>;
}) {
  const { week } = await searchParams;
  if (typeof week !== "string" || !isValidTradeDate(week) || shiftTradeDate(week, 0) !== week) {
    redirect("/daily-review#weekly-review");
  }
  const [year, month] = week.split("-");
  const { weekStart } = getTradingWeekBounds(week);
  redirect(`/daily-review?year=${year}&month=${month}&week=${weekStart}#weekly-review`);
}
