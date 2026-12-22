import { getDailyReviewStatus } from "@/lib/daily-review-status";
import { readWeeklyGrade } from "@/lib/report-grades";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { getCurrentTradeDateET, getIsoWeek, getTradingWeekBounds, isMarketHoliday, isSessionDay, isTradingWeekday,
  JOURNAL_LIVE_START, shiftTradeDate } from "@/lib/trade-date";
import { getReviewTimeByDay } from "./review-time";

export type DayStatus = "complete" | "partial" | "missing" | "holiday" | "upcoming";
export type HomeDay = { day: string; status: DayStatus; seconds: number; missing: string[] };

const WEEKS = 26;

export { isSessionDay };

export async function getHomeStats() {
  const today = getCurrentTradeDateET();
  const { weekStart } = getTradingWeekBounds(today);
  // From the live start on, the heatmap shows the whole calendar year and the
  // streak, record and session count start fresh on January 1st; before
  // that (learning phase) it is the last 26 weeks.
  const live = today >= JOURNAL_LIVE_START;
  const year = today.slice(0, 4);
  const firstMonday = live ? getTradingWeekBounds(`${year}-01-01`).weekStart : shiftTradeDate(weekStart, -(WEEKS - 1) * 7);
  const lastDay = live ? `${year}-12-31` : shiftTradeDate(weekStart, 4);
  const countFrom = live ? `${year}-01-01` : null;
  const db = getSupabaseAdmin();
  const [reviews, weeklies, time] = await Promise.all([
    db.from("daily_reviews")
      .select("*, daily_review_watchlist(id), daily_review_trades(id), daily_review_guardrails(id)")
      .gte("trade_date", firstMonday).lte("trade_date", lastDay),
    db.from("weekly_reviews").select("week_start, self_grade, self_grade_begruendung").gte("week_start", firstMonday),
    getReviewTimeByDay(firstMonday),
  ]);
  const byDay = new Map((reviews.data ?? []).map((row) => [row.trade_date as string, row]));

  const days: HomeDay[] = [];
  for (let day = firstMonday; day <= lastDay; day = shiftTradeDate(day, 1)) {
    if (!isTradingWeekday(day) || (live && day.slice(0, 4) !== year)) continue;
    const seconds = time.get(day) ?? 0;
    if (isMarketHoliday(day)) { days.push({ day, status: "holiday", seconds, missing: [] }); continue; }
    if (day > today) { days.push({ day, status: "upcoming", seconds, missing: [] }); continue; }
    const row = byDay.get(day);
    const result = row ? getDailyReviewStatus(row, day) : { status: "missing" as const, missing: [] as string[] };
    // Today is open until it is over: an unstarted review is not "missing" yet.
    const status = day === today && result.status === "missing" ? "upcoming" : result.status;
    days.push({ day, status, seconds, missing: [...result.missing] });
  }

  // Streak: consecutive sessions with a started review, counted back from
  // the latest session. Today does not break it while it is still open.
  const firstReviewed = days.find((entry) => entry.status === "complete" || entry.status === "partial")?.day ?? today;
  const sessions = days.filter((entry) => entry.status !== "holiday" && entry.status !== "upcoming"
    && entry.day >= (countFrom ?? firstReviewed));
  let streak = 0, completeInStreak = 0;
  for (let i = sessions.length - 1; i >= 0; i--) {
    const entry = sessions[i];
    if (entry.status === "missing") {
      if (entry.day === today) continue;
      break;
    }
    streak++;
    if (entry.status === "complete") completeInStreak++;
  }
  let best = 0, run = 0;
  for (const entry of sessions) {
    run = entry.status === "missing" ? 0 : run + 1;
    best = Math.max(best, run);
  }

  const weekSeconds = Array.from({ length: 7 }, (_, offset) => time.get(shiftTradeDate(weekStart, offset)) ?? 0)
    .reduce((sum, value) => sum + value, 0);
  const totalSeconds = [...time.values()].reduce((sum, value) => sum + value, 0);
  const recentWeeks = Array.from({ length: 8 }, (_, i) => {
    const monday = shiftTradeDate(weekStart, (i - 7) * 7);
    const seconds = Array.from({ length: 7 }, (_, offset) => time.get(shiftTradeDate(monday, offset)) ?? 0)
      .reduce((sum, value) => sum + value, 0);
    return { monday, seconds, isoWeek: getIsoWeek(monday).isoWeek };
  });
  const weeklyDone = new Map((weeklies.data ?? []).map((row) => [row.week_start as string,
    Boolean(readWeeklyGrade(row.self_grade_begruendung, row.self_grade).grade || row.self_grade)]));
  const reviewDay = isSessionDay(today) ? today : [...sessions].reverse().find((entry) => entry.day <= today)?.day ?? today;
  const lastWeekStart = shiftTradeDate(weekStart, -7);

  return {
    today,
    reviewDay,
    weekStart,
    isoWeek: getIsoWeek(weekStart).isoWeek,
    days,
    thisWeek: days.filter((entry) => entry.day >= weekStart && entry.day <= shiftTradeDate(weekStart, 4)),
    live,
    year,
    streak,
    completeInStreak,
    best,
    todaySeconds: time.get(today) ?? 0,
    weekSeconds,
    totalSeconds,
    recentWeeks,
    weeklyDone: weeklyDone.get(weekStart) ?? false,
    lastWeekStart,
    lastWeeklyDone: weeklyDone.get(lastWeekStart) ?? false,
    weeklyCount: [...weeklyDone.values()].filter(Boolean).length,
    reviewedDays: sessions.filter((entry) => entry.status !== "missing").length,
    sessionCount: sessions.length,
  };
}
