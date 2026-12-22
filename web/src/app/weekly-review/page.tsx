import { redirect } from "next/navigation";
import { ReviewHeader } from "@/components/review/review-header";
import { WeeklyReviewSection } from "@/components/weekly-review/weekly-review-section";
import { getCurrentTradeDateET, getIsoWeek, getTradingWeekBounds, isValidTradeDate, shiftTradeDate } from "@/lib/trade-date";

const dayMonth = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "long", timeZone: "UTC" });
const at = (day: string) => new Date(`${day}T12:00:00Z`);
/** "14. bis 18. Dezember 2026", or both months when the week crosses one. */
const weekTitle = (start: string, end: string) => `${start.slice(0, 7) === end.slice(0, 7) ? `${Number(start.slice(8))}.` : dayMonth.format(at(start))} bis ${dayMonth.format(at(end))} ${end.slice(0, 4)}`;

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
      <ReviewHeader title={weekTitle(weekStart, weekEnd)} kind="Weekly Review" note={`KW ${isoWeek}`}
        back={{ href: `/daily-review?year=${year}&month=${month}&week=${weekStart}`, label: "Woche" }}
        previous={{ href: `/weekly-review?week=${shiftTradeDate(weekStart, -7)}`, label: "Vorherige Woche" }}
        next={shiftTradeDate(weekStart, 7) <= getCurrentTradeDateET() ? { href: `/weekly-review?week=${shiftTradeDate(weekStart, 7)}`, label: "Nächste Woche" } : undefined} />
      <WeeklyReviewSection monday={weekStart} startReview={edit === "1"} />
    </div>
  );
}
