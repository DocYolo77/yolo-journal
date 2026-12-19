import { redirect } from "next/navigation";
import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";
import { DailyReviewForm } from "@/components/daily-review/daily-review-form";
import { DailyReviewOverview } from "@/components/daily-review/daily-review-overview";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { initialFocus, readFocus } from "@/lib/weekly-focus";
import { getDailyReviewData, getFieldSuggestions } from "@/lib/data/daily-review";
import { adjacentTradingWeekday, getCurrentTradeDateET, getTradingWeekBounds, isTradingWeekday, isValidTradeDate, shiftTradeDate } from "@/lib/trade-date";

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
  if (!isTradingWeekday(tradeDate)) redirect(overviewHref);
  const showToday = tradeDate !== today && isTradingWeekday(today);

  const dateNav = (
    <div className="mb-4 flex flex-col gap-3 text-sm">
      <Link href={overviewHref} className="inline-flex self-start font-medium text-accent hover:underline">
        ← Zur Wochenübersicht
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link prefetch={false} href={`/daily-review?date=${adjacentTradingWeekday(tradeDate, -1)}`} className="text-muted-foreground hover:text-foreground">
          ← Vorheriger Tag
        </Link>
        <span className="text-foreground">{tradeDate}</span>
        <Link prefetch={false} href={`/daily-review?date=${showToday ? today : adjacentTradingWeekday(tradeDate, 1)}`} className="text-muted-foreground hover:text-foreground">
          {showToday ? "Heute →" : "Nächster Handelstag →"}
        </Link>
      </div>
    </div>
  );

  const pastWeek = shiftTradeDate(weekStart, -7);
  const olderWeek = shiftTradeDate(weekStart, -14);
  const [dataResult, setupSuggestions, triggerSuggestions, stopLogicSuggestions, weeklyFocusRows] = await Promise.all([
    getDailyReviewData(tradeDate),
    getFieldSuggestions("setup"),
    getFieldSuggestions("trigger_tactic"),
    getFieldSuggestions("stop_logic"),
    getSupabaseAdmin().from("weekly_reviews").select("week_start,idea_capture")
      .in("week_start", [weekStart, pastWeek, olderWeek]),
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
        review={review}
        watchlist={watchlist}
        trades={trades}
        guardrails={guardrails}
        tradeFieldSuggestions={{ setup: setupSuggestions, trigger_tactic: triggerSuggestions, stop_logic: stopLogicSuggestions }}
      />
    </div>
  );
}
