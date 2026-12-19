import { getDailyReviewStatus } from "@/lib/daily-review-status";
import { buildMonthlyStatistics, type MonthlyStatistics } from "@/lib/monthly-statistics";
import { readWeeklyGrade } from "@/lib/report-grades";
import { eastern, type Fill } from "@/lib/review-engine";
import { getSupabaseAuthServerClient } from "@/lib/supabase/auth-server";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import type { MonthlyReviewRow } from "@/lib/supabase/types";
import { getCurrentTradeDateET, getIsoWeek, getTradingWeekBounds, isSessionDay, shiftTradeDate } from "@/lib/trade-date";
import { readFocus } from "@/lib/weekly-focus";

export type MonthlyReviewFieldPatch = Partial<Pick<MonthlyReviewRow,
  "clicks" | "went_well" | "went_wrong" | "whats_next" | "best_common" | "worst_prevent" | "one_thing" | "grade" | "grade_note" | "coach">>;

export type MonthlyWeek = { monday: string; isoWeek: number; grade: string; learned: string; done: boolean };
export type MonthlyReviewData = {
  review: MonthlyReviewRow;
  month: string;
  stats: MonthlyStatistics;
  weeks: MonthlyWeek[];
  demonWeeks: Record<string, number>;
  dailyReviewed: number;
  dailySessions: number;
  incomplete: boolean;
};

const lastDayOf = (month: string) => {
  const [year, number] = month.split("-").map(Number);
  return new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10);
};

export async function getOrCreateMonthlyReview(month: string): Promise<{ data: MonthlyReviewRow | null; error: string | null }> {
  const db = getSupabaseAdmin();
  const first = `${month}-01`;
  const existing = await db.from("monthly_reviews").select("*").eq("month", first).maybeSingle();
  if (existing.error) return { data: null, error: "Monthly Review konnte nicht geladen werden. Migration geprüft?" };
  if (existing.data) return { data: existing.data as MonthlyReviewRow, error: null };
  const inserted = await db.from("monthly_reviews").insert({ month: first }).select("*").single();
  if (inserted.error) {
    const retry = await db.from("monthly_reviews").select("*").eq("month", first).maybeSingle();
    return retry.data ? { data: retry.data as MonthlyReviewRow, error: null } : { data: null, error: "Monthly Review konnte nicht angelegt werden." };
  }
  return { data: inserted.data as MonthlyReviewRow, error: null };
}

export async function updateMonthlyReviewFields(id: string, patch: MonthlyReviewFieldPatch): Promise<{ error: string | null }> {
  const { error } = await getSupabaseAdmin().from("monthly_reviews").update(patch).eq("id", id);
  if (error) console.error("updateMonthlyReviewFields failed", error);
  return { error: error ? "Speichern fehlgeschlagen." : null };
}

// Fills from the import archive: later packages repeat earlier executions, the
// newest copy of each fill wins (it carries initial stops saved later).
async function monthFills(from: string, to: string) {
  const db = await getSupabaseAuthServerClient();
  const byId = new Map<string, Fill>();
  const nav: { day: string; opening?: number; closing?: number; equity?: { day: string; value: number }[] }[] = [];
  const pageSize = 20;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await db.from("review_packages")
      .select("day, fills:payload->fills, opening:payload->openingNlvUsd, closing:payload->closingNlvUsd, equity:payload->equity")
      .gte("day", from).lte("day", to).order("day").order("imported_at").range(offset, offset + pageSize - 1);
    if (error) return { fills: [] as Fill[], nav, error: true };
    for (const { day, fills, opening, closing, equity } of data ?? []) {
      const points = (equity as { points?: { day: string; value: number }[] } | null)?.points;
      nav.push({ day: day as string, opening: Number(opening) > 0 ? Number(opening) : undefined,
        closing: Number(closing) > 0 ? Number(closing) : undefined, equity: Array.isArray(points) ? points : undefined });
      if (!Array.isArray(fills)) continue;
      for (const fill of fills as Fill[]) {
        if (!fill || typeof fill.id !== "string" || !Number.isFinite(Date.parse(fill.stamp))) continue;
        const saved = byId.get(fill.id);
        byId.set(fill.id, { ...fill, initial_stop: fill.initial_stop ?? saved?.initial_stop, plannedRiskPct: fill.plannedRiskPct ?? saved?.plannedRiskPct });
      }
    }
    if (!data || data.length < pageSize) break;
  }
  return { fills: [...byId.values()].sort((a, b) => a.stamp.localeCompare(b.stamp) || a.id.localeCompare(b.id)), nav, error: false };
}

export async function getMonthlyReviewData(month: string): Promise<{ data: MonthlyReviewData | null; error: string | null }> {
  const review = await getOrCreateMonthlyReview(month);
  if (!review.data) return { data: null, error: review.error };
  const first = `${month}-01`;
  const last = lastDayOf(month);
  const today = getCurrentTradeDateET();
  const sessionDays: string[] = [];
  for (let day = first; day <= last && day <= today; day = shiftTradeDate(day, 1)) if (isSessionDay(day)) sessionDays.push(day);
  const mondays: string[] = [];
  // Weeks that have not started yet are left out instead of showing as open.
  for (let monday = getTradingWeekBounds(first).weekStart; monday <= last && monday <= today; monday = shiftTradeDate(monday, 7)) mondays.push(monday);

  const db = getSupabaseAdmin();
  const [dailies, weeklies, nlvRows, fills] = await Promise.all([
    db.from("daily_reviews").select("*, daily_review_watchlist(id), daily_review_trades(id), daily_review_guardrails(id)")
      .gte("trade_date", first).lte("trade_date", last),
    db.from("weekly_reviews").select("id, week_start, self_grade, self_grade_begruendung, idea_capture").in("week_start", mondays),
    db.from("daily_reviews").select("trade_date, nlv_close").gte("trade_date", shiftTradeDate(first, -10)).lte("trade_date", last)
      .gt("nlv_close", 0).order("trade_date"),
    monthFills(shiftTradeDate(first, -45), shiftTradeDate(last, 7)),
  ]);
  const weeklyIds = (weeklies.data ?? []).map((row) => row.id as string);
  const demons = weeklyIds.length
    ? await db.from("weekly_review_demons").select("review_id, demon_key").in("review_id", weeklyIds).eq("aktiv", true)
    : { data: [] as { review_id: string; demon_key: string }[], error: null };

  const byDay = new Map((dailies.data ?? []).map((row) => [row.trade_date as string, row]));
  const plans = Object.fromEntries((dailies.data ?? []).filter((row) => row.ticker_plan != null).map((row) => [row.trade_date as string, Number(row.ticker_plan)]));
  const dailyReviewed = sessionDays.filter((day) => {
    const row = byDay.get(day);
    return row ? getDailyReviewStatus(row, day).status !== "missing" : false;
  }).length;
  const weeks: MonthlyWeek[] = mondays.map((monday) => {
    const row = (weeklies.data ?? []).find((item) => item.week_start === monday);
    const grade = row ? readWeeklyGrade(row.self_grade_begruendung, row.self_grade).grade || row.self_grade || "" : "";
    return { monday, isoWeek: getIsoWeek(monday).isoWeek, grade: String(grade), learned: row ? readFocus(row.idea_capture ?? "").focus?.learned ?? "" : "", done: Boolean(grade) };
  });
  const demonWeeks: Record<string, number> = {};
  for (const row of demons.data ?? []) demonWeeks[row.demon_key] = (demonWeeks[row.demon_key] ?? 0) + 1;
  // NLV closes from the journal, completed by the packages' closing values.
  const closes = new Map((nlvRows.data ?? []).map((row) => [row.trade_date as string, Number(row.nlv_close)]));
  for (const row of fills.nav) if (row.closing && row.day <= last) closes.set(row.day, row.closing);
  const nlv = [...closes].sort(([a], [b]) => a.localeCompare(b)).map(([day, value]) => ({ day, value }));
  const monthFillsOnly = fills.fills.filter((fill) => eastern(fill.stamp).slice(0, 10) <= last);
  return {
    data: {
      review: review.data, month,
      stats: { ...buildMonthlyStatistics(monthFillsOnly, month, sessionDays, nlv, plans), ...monthReturn(fills.nav, first, last) },
      weeks, demonWeeks, dailyReviewed, dailySessions: sessionDays.length,
      incomplete: Boolean(fills.error || dailies.error || weeklies.error),
    },
    error: null,
  };
}

// Month return from the packages' indexed equity curve (same series as the daily
// chart, so deposits never count as performance): last point before the month
// to the last point inside it. A package's curve ends the session before its own
// day, so that day is chained on with its opening → closing NLV.
function monthReturn(nav: { day: string; opening?: number; closing?: number; equity?: { day: string; value: number }[] }[], first: string, last: string) {
  const source = [...nav].filter((row) => row.day <= last && row.equity?.length).sort((a, b) => a.day.localeCompare(b.day)).at(-1);
  if (!source?.equity) return {};
  const points = [...source.equity].sort((a, b) => a.day.localeCompare(b.day));
  const base = points.filter((point) => point.day < first).at(-1);
  const end = points.filter((point) => point.day >= first && point.day <= last).at(-1);
  if (!base || !end || !(base.value > 0)) return {};
  let ratio = end.value / base.value;
  let asOf = end.day;
  if (source.day >= first && source.day > end.day && source.opening && source.closing) {
    ratio *= source.closing / source.opening;
    asOf = source.day;
  }
  return { monthPct: (ratio - 1) * 100, monthAsOf: asOf };
}
