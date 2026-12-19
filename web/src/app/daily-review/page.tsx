import { redirect } from "next/navigation";
import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";
import { DailyReviewForm } from "@/components/daily-review/daily-review-form";
import { DailyReviewOverview } from "@/components/daily-review/daily-review-overview";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { initialFocus, readFocus } from "@/lib/weekly-focus";
import { getDailyReviewData, getFieldSuggestions } from "@/lib/data/daily-review";
import { getReviewSeconds } from "@/lib/data/review-time";
import { adjacentTradingWeekday, getCurrentTradeDateET, getTradingWeekBounds, isSessionDay, isValidTradeDate, shiftTradeDate } from "@/lib/trade-date";

// Always reflects the live state of the selected date's review — a
// pure capture tool, no draft/final distinction, never a build-time snapshot.
export const dynamic = "force-dynamic";

export default async function DailyReviewPage({ searchParams }: {
  searchParams: Promise<{ date?: string; year?: string; month?: string; week?: string; weekly?: string }>;
}) {
  const { date, year, month, week, weekly } = await searchParams;
  const today = getCurrentTradeDateET();
  if (!date || typeof date !== "string" || !isValidTradeDate(date) || shiftTradeDate(date, 0) !== date) {
    if (weekly === "edit" && typeof week === "string" && isValidTradeDate(week)) redirect(`/weekly-review?week=${week}&edit=1`);
    return <DailyReviewOverview today={today} year={year} month={month} week={week} />;
  }
  const tradeDate = date;
  const [reviewYear, reviewMonth] = tradeDate.split("-");
  const { weekStart } = getTradingWeekBounds(tradeDate);
  const overviewHref = `/daily-review?year=${reviewYear}&month=${reviewMonth}&week=${weekStart}`;
  // Weekends and NYSE holidays have no review: back to the week overview.
  if (!isSessionDay(tradeDate)) redirect(overviewHref);
  const showToday = tradeDate !== today && isSessionDay(today);

  const dateLabel = new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(`${tradeDate}T12:00:00Z`));
  const dateNav = (
    <div className="review-datebar">
      <Link href={overviewHref} className="review-link">← Wochenübersicht</Link>
      <div className="review-datebar-day">
        <Link prefetch={false} href={`/daily-review?date=${adjacentTradingWeekday(tradeDate, -1)}`} aria-label="Vorheriger Handelstag" className="review-link">←</Link>
        <strong>{dateLabel}</strong>
        <Link prefetch={false} href={`/daily-review?date=${showToday ? today : adjacentTradingWeekday(tradeDate, 1)}`}
          aria-label={showToday ? "Heute" : "Nächster Handelstag"} className="review-link">{showToday ? "Heute →" : "→"}</Link>
      </div>
    </div>
  );

  const pastWeek = shiftTradeDate(weekStart, -7);
  const olderWeek = shiftTradeDate(weekStart, -14);
  const [dataResult, setupSuggestions, triggerSuggestions, stopLogicSuggestions, weeklyFocusRows, reviewSeconds] = await Promise.all([
    getDailyReviewData(tradeDate),
    getFieldSuggestions("setup"),
    getFieldSuggestions("trigger_tactic"),
    getFieldSuggestions("stop_logic"),
    getSupabaseAdmin().from("weekly_reviews").select("week_start,idea_capture")
      .in("week_start", [weekStart, pastWeek, olderWeek]),
    getReviewSeconds(tradeDate, "daily"),
  ]);

  if (dataResult.error || !dataResult.data) {
    return (
      <div>
        <PageHeader title="Daily Review" description={`Trade-Datum: ${tradeDate}`} />
        {dateNav}
        <p className="rounded-md border border-negative/40 bg-negative/10 px-3 py-2 text-sm text-negative">
          {dataResult.error ?? "Daily Review konnte nicht geladen werden."}
        </p>
      </div>
    );
  }

  const { review, watchlist, trades, guardrails } = dataResult.data;
  const focusAt = (week: string) => readFocus(weeklyFocusRows.data?.find((row) => row.week_start === week)?.idea_capture).focus;
  const weeklyFocus = focusAt(weekStart) ?? initialFocus(focusAt(pastWeek), focusAt(olderWeek));
  const habits = [...new Set(weeklyFocus.habits.map((habit) => habit.behavior.trim()).filter(Boolean))];

  return (
    <div className="sand-review">
      <PageHeader
        title="Daily Review"
        description="Tagesjournal · Automatische Speicherung"
      />
      {dateNav}
      <DailyReviewForm
        key={tradeDate}
        tradeDate={tradeDate}
        focusHabits={habits}
        reviewSeconds={reviewSeconds}
        review={review}
        watchlist={watchlist}
        trades={trades}
        guardrails={guardrails}
        tradeFieldSuggestions={{ setup: setupSuggestions, trigger_tactic: triggerSuggestions, stop_logic: stopLogicSuggestions }}
      />
    </div>
  );
}
