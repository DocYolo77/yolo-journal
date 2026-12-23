import { redirect } from "next/navigation";
import { ReviewHeader } from "@/components/review/review-header";
import { DailyReviewForm } from "@/components/daily-review/daily-review-form";
import { DailyReviewOverview } from "@/components/daily-review/daily-review-overview";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { initialFocus, readFocus } from "@/lib/weekly-focus";
import { getCarriedSentence, getDailyReviewData, getFieldSuggestions } from "@/lib/data/daily-review";
import { getReviewSeconds } from "@/lib/data/review-time";
import { hasReviewPackage } from "@/lib/data/review-package-status";
import { broker } from "./feeds";
import { adjacentTradingWeekday, getCurrentTradeDateET, getIsoWeek, getTradingWeekBounds, isSessionDay, isValidTradeDate, shiftTradeDate } from "@/lib/trade-date";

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
  const header = (
    <ReviewHeader title={dateLabel} kind="Daily Review" note={`KW ${getIsoWeek(weekStart).isoWeek}`}
      back={{ href: overviewHref, label: "Woche" }}
      today={showToday ? { href: `/daily-review?date=${today}`, label: "Heute" } : undefined}
      previous={{ href: `/daily-review?date=${adjacentTradingWeekday(tradeDate, -1)}`, label: "Vorheriger Handelstag" }}
      next={{ href: `/daily-review?date=${adjacentTradingWeekday(tradeDate, 1)}`, label: "Nächster Handelstag" }} />
  );

  // Started here and handed over as a promise: the text fields render at once,
  // the broker data follows without a second round trip from the browser.
  const initialSnapshot = broker(tradeDate).catch(() => null);
  const pastWeek = shiftTradeDate(weekStart, -7);
  const olderWeek = shiftTradeDate(weekStart, -14);
  const [dataResult, setupSuggestions, triggerSuggestions, stopLogicSuggestions, weeklyFocusRows, reviewSeconds, carried, imported] = await Promise.all([
    getDailyReviewData(tradeDate),
    getFieldSuggestions("setup"),
    getFieldSuggestions("trigger_tactic"),
    getFieldSuggestions("stop_logic"),
    getSupabaseAdmin().from("weekly_reviews").select("week_start,idea_capture")
      .in("week_start", [weekStart, pastWeek, olderWeek]),
    getReviewSeconds(tradeDate, "daily"),
    getCarriedSentence(tradeDate),
    hasReviewPackage(tradeDate).catch(() => true),
  ]);

  if (dataResult.error || !dataResult.data) {
    return (
      <div>
        {header}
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
      {header}
      <DailyReviewForm
        key={tradeDate}
        tradeDate={tradeDate}
        focusHabits={habits}
        carried={carried}
        imported={imported}
        initialSnapshot={initialSnapshot}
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
