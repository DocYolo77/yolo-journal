import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { WeeklyReviewSection } from "@/components/weekly-review/weekly-review-section";
import { getIsoWeek, getTradingWeekBounds, isValidTradeDate, shiftTradeDate } from "@/lib/trade-date";

export const dynamic = "force-dynamic";

export default async function WeeklyReviewPage({ searchParams }: {
  searchParams: Promise<{ week?: string; edit?: string }>;
}) {
  const { week, edit } = await searchParams;
  if (typeof week !== "string" || !isValidTradeDate(week) || shiftTradeDate(week, 0) !== week) {
    redirect("/daily-review");
  }
  const { weekStart, weekEnd } = getTradingWeekBounds(week);
  const [year, month] = week.split("-");
  const { isoWeek } = getIsoWeek(weekStart);
  return (
    <div>
      <PageHeader title="Weekly Review" description={`KW ${isoWeek} · ${weekStart} bis ${weekEnd}`} />
      <Link href={`/daily-review?year=${year}&month=${month}&week=${weekStart}`} className="mb-4 inline-block text-sm text-accent hover:underline">
        ← Zur Wochenübersicht
      </Link>
      <WeeklyReviewSection monday={weekStart} startReview={edit === "1"} />
    </div>
  );
}
