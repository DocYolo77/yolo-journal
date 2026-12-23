import { readWeeklyGrade } from "@/lib/report-grades";
import { NavLink as Link } from "@/components/review/nav-link";
import { getDailyReviewStatus } from "@/lib/daily-review-status";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { getIsoWeek, getTradingWeekBounds, isMarketHoliday, shiftTradeDate } from "@/lib/trade-date";

const monthFormat = new Intl.DateTimeFormat("de-DE", { month: "long", timeZone: "UTC" });
const weekdayFormat = new Intl.DateTimeFormat("de-DE", { weekday: "long", timeZone: "UTC" });
const dayFormat = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", timeZone: "UTC" });
const navItem = "rounded-full border px-3.5 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const inactive = "border-border bg-surface hover:bg-surface-hover";
const active = "border-accent bg-accent/10 text-accent";
const statusStyles = {
  complete: { label: "Fertig", color: "bg-positive/10 text-positive" },
  partial: { label: "Lückenhaft", color: "bg-accent/10 text-accent" },
  missing: { label: "Fehlt", color: "bg-negative/10 text-negative" },
  open: { label: "Offen", color: "bg-surface-hover text-muted-foreground" },
  upcoming: { label: "Bevorstehend", color: "bg-surface-hover text-muted-foreground" },
  holiday: { label: "Börse geschlossen", color: "bg-surface-hover text-muted-foreground" },
  unknown: { label: "Status unbekannt", color: "bg-surface-hover text-muted-foreground" },
};

function formatWeek(monday: string) {
  const friday = shiftTradeDate(monday, 4);
  return `${dayFormat.format(new Date(monday))}–${dayFormat.format(new Date(friday))}`;
}

export async function DailyReviewOverview({ today, year, month, week }: {
  today: string;
  year?: string;
  month?: string;
  week?: string;
}) {
  const [currentYear, currentMonth] = today.split("-");
  const currentWeek = getTradingWeekBounds(today).weekStart;
  const db = getSupabaseAdmin();
  const [oldest, newest, oldestLegacy] = await Promise.all([
    db.from("daily_reviews").select("trade_date").order("trade_date").limit(1).maybeSingle(),
    db.from("daily_reviews").select("trade_date").order("trade_date", { ascending: false }).limit(1).maybeSingle(),
    db.from("daily_reviews_legacy").select("trade_date").order("trade_date").limit(1).maybeSingle(),
  ]);
  const firstYear = Math.min(
    Number(currentYear),
    Number(oldest.data?.trade_date.slice(0, 4) ?? currentYear),
    Number(oldestLegacy.data?.trade_date.slice(0, 4) ?? currentYear),
  );
  const lastYear = Math.max(Number(currentYear), Number(newest.data?.trade_date.slice(0, 4) ?? currentYear));
  const years = Array.from({ length: lastYear - firstYear + 1 }, (_, index) => String(lastYear - index));
  const selectedYear = year && years.includes(year) ? year : currentYear;
  const months = Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, "0"));
  const selectedMonth = month && months.includes(month) ? month : selectedYear === currentYear ? currentMonth : "01";
  const monthStart = `${selectedYear}-${selectedMonth}-01`;
  const firstMonday = getTradingWeekBounds(monthStart).weekStart;
  const weeks = [];
  for (let monday = firstMonday; monday.slice(0, 7) <= monthStart.slice(0, 7); monday = shiftTradeDate(monday, 7)) {
    weeks.push(monday);
  }
  const selectedWeek = week && weeks.includes(week) ? week : weeks.includes(currentWeek) ? currentWeek : firstMonday;
  const friday = shiftTradeDate(selectedWeek, 4);
  const { isoYear, isoWeek } = getIsoWeek(selectedWeek);
  const [currentReviews, legacyReviews, weeklyReview] = await Promise.all([
    db.from("daily_reviews").select(`
      trade_date, risk_pct, r_value_usd, nlv_close, self_grade, traction_recent_trades,
      personal_state, focus_level, session_plan, opportunity_spike, portfolio_management,
      trades_notes, what_went_well, what_went_wrong, what_to_improve, what_to_repeat, guardrails_note,
      post_session_review, market_context, reminders, primary_goal, intraday_note,
      plays, doing, being, coach, daily_review_watchlist(id), daily_review_trades(id),
      daily_review_guardrails(id)
    `).gte("trade_date", selectedWeek).lte("trade_date", friday),
    db.from("daily_reviews_legacy").select("trade_date, status").gte("trade_date", selectedWeek).lte("trade_date", friday),
    db.from("weekly_reviews").select("self_grade,self_grade_begruendung,regel,brueche,regime,satz_der_woche,mental_text,hauptbefund,good_trade_text,worst_trade_text,gemeinsame_eigenschaften,regel_konkret")
      .eq("iso_year", isoYear).eq("iso_week", isoWeek).maybeSingle(),
  ]);
  const weekly = weeklyReview.data;
  const hasWeeklyReflection = weekly && Object.values(weekly).some((value) => typeof value === "string" && value.trim());
  const weeklyBadge = weeklyReview.error ? statusStyles.unknown
    : !hasWeeklyReflection ? selectedWeek >= currentWeek ? statusStyles.open : statusStyles.missing
    : (readWeeklyGrade(weekly.self_grade_begruendung, weekly.self_grade).grade || weekly.self_grade) ? statusStyles.complete : statusStyles.partial;
  const currentByDate = new Map(currentReviews.data?.map((row) => [row.trade_date, getDailyReviewStatus(row, row.trade_date)]));
  const legacyByDate = new Map(legacyReviews.data?.map((row) => [row.trade_date, row.status]));
  const days = Array.from({ length: 5 }, (_, index) => shiftTradeDate(selectedWeek, index));
  const statusUnavailable = Boolean(currentReviews.error || legacyReviews.error);

  return (
    <div className="rv-overview">
      <header className="rv-head"><div><h1>Reviews</h1><p>Woche wählen, Tag öffnen</p></div></header>
      <div className="space-y-5">
        <nav aria-label="Jahr" className="flex flex-wrap items-center gap-2">
          {years.map((item) => (
            <Link key={item} href={`/daily-review?year=${item}`} aria-current={item === selectedYear ? "true" : undefined}
              className={`${navItem} ${item === selectedYear ? active : inactive}`}>{item}</Link>
          ))}
          {(selectedWeek !== currentWeek || selectedMonth !== currentMonth || selectedYear !== currentYear) && (
            <Link href="/daily-review" className="ml-auto text-sm font-medium text-accent hover:underline">Aktuelle Woche</Link>
          )}
        </nav>
        <nav aria-label="Monat" className="flex flex-wrap gap-2">
          {months.map((item) => (
            <Link key={item} href={`/daily-review?year=${selectedYear}&month=${item}`}
              aria-current={item === selectedMonth ? "true" : undefined}
              className={`${navItem} ${item === selectedMonth ? active : inactive}`}>
              {monthFormat.format(new Date(`${selectedYear}-${item}-01`))}
            </Link>
          ))}
        </nav>
        <nav aria-label="Kalenderwoche" className="flex flex-wrap items-start gap-2 border-t border-border pt-5">
          {weeks.map((monday) => (
            <Link key={monday} href={`/daily-review?year=${selectedYear}&month=${selectedMonth}&week=${monday}`}
              aria-current={monday === selectedWeek ? "true" : undefined}
              className={`${navItem} ${monday === selectedWeek ? active : inactive}`}>
              KW {getIsoWeek(monday).isoWeek} · {formatWeek(monday)}
            </Link>
          ))}
          <Link href={`/monthly-review?month=${selectedYear}-${selectedMonth}&week=${selectedWeek}`}
            className={`${navItem} ${inactive} ml-auto`}>
            Monthly Review
          </Link>
        </nav>
        <section aria-labelledby="review-week" className="overflow-hidden rounded-2xl border border-border bg-surface">
          <h2 id="review-week" className="px-4 py-3 font-semibold">KW {getIsoWeek(selectedWeek).isoWeek} · {formatWeek(selectedWeek)}</h2>
          {(oldest.error || newest.error || oldestLegacy.error || statusUnavailable) && (
            <p className="border-t border-border px-4 py-3 text-sm text-negative">Der Status gespeicherter Reviews konnte nicht vollständig geladen werden.</p>
          )}
          <ul className="divide-y divide-border border-t border-border">
            {days.map((date) => {
              // NYSE holiday: no review to open, just a quiet line.
              if (isMarketHoliday(date)) return (
                <li key={date} className="flex items-center justify-between gap-3 px-4 py-4 text-muted-foreground">
                  <span className="font-medium">{weekdayFormat.format(new Date(date))}, {dayFormat.format(new Date(date))}</span>
                  <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${statusStyles.holiday.color}`}>{statusStyles.holiday.label}</span>
                </li>
              );
              const review = currentByDate.get(date);
              const legacy = legacyByDate.get(date);
              const archived = Boolean(legacy && (!review || review.status === "missing"));
              let status: keyof typeof statusStyles = review?.status ?? "missing";
              if (statusUnavailable) status = "unknown";
              else if (archived) status = legacy === "COMPLETED" ? "complete" : "partial";
              else if (status === "missing" && date >= today) status = date === today ? "open" : "upcoming";
              const badge = statusStyles[status];
              return (
                <li key={date}>
                  <Link href={archived ? `/analyse?from=${date}&to=${date}` : `/daily-review?date=${date}`}
                    className="flex items-center justify-between gap-3 px-4 py-4 hover:bg-surface-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent">
                    <span className="min-w-0">
                      <span className="font-medium">
                        {weekdayFormat.format(new Date(date))}, {dayFormat.format(new Date(date))}
                        {date === today && <span className="ml-2 text-xs font-semibold text-accent">Heute</span>}
                      </span>
                      {status === "partial" && !archived && review?.missing.length ? (
                        <span className="mt-1 block text-xs text-muted-foreground">Offen · {review.missing.join(", ")}</span>
                      ) : null}
                    </span>
                    <span className="flex shrink-0 items-center gap-2 text-sm text-muted-foreground">
                      <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${badge.color}`}>{badge.label}</span>
                      <span aria-hidden="true">{archived ? "alte Fassung →" : "→"}</span>
                    </span>
                  </Link>
                </li>
              );
            })}
            <li id="weekly-review" className="scroll-mt-4">
              <Link href={`/weekly-review?week=${selectedWeek}`}
                className="flex items-center justify-between gap-3 px-4 py-4 hover:bg-surface-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent">
                <span className="font-bold">Weekly Review</span>
                <span className="flex shrink-0 items-center gap-2 text-sm text-muted-foreground">
                  <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${weeklyBadge.color}`}>{weeklyBadge.label}</span>
                  <span aria-hidden="true">→</span>
                </span>
              </Link>
            </li>
          </ul>
        </section>
      </div>
    </div>
  );
}
