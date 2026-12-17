import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { getIsoWeek, getTradingWeekBounds, shiftTradeDate } from "@/lib/trade-date";

const monthFormat = new Intl.DateTimeFormat("de-DE", { month: "long", timeZone: "UTC" });
const weekdayFormat = new Intl.DateTimeFormat("de-DE", { weekday: "long", timeZone: "UTC" });
const dayFormat = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", timeZone: "UTC" });
const navItem = "rounded-md border px-3 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const inactive = "border-border bg-surface hover:bg-surface-hover";
const active = "border-accent bg-accent/10 text-accent";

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
  const [oldest, newest] = await Promise.all([
    db.from("daily_reviews").select("trade_date").order("trade_date").limit(1).maybeSingle(),
    db.from("daily_reviews").select("trade_date").order("trade_date", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const firstYear = Math.min(Number(currentYear), Number(oldest.data?.trade_date.slice(0, 4) ?? currentYear));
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
  const sunday = shiftTradeDate(selectedWeek, 6);
  const { data, error } = await db.from("daily_reviews").select("trade_date").gte("trade_date", selectedWeek).lte("trade_date", sunday);
  const existing = new Set(data?.map((row) => row.trade_date));
  const days = Array.from({ length: 7 }, (_, index) => shiftTradeDate(selectedWeek, index))
    .filter((date, index) => index < 5 || date === today || existing.has(date));

  return (
    <div>
      <PageHeader title="Daily Review" description="Wochenübersicht" />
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
        <nav aria-label="Kalenderwoche" className="flex flex-wrap gap-2 border-t border-border pt-5">
          {weeks.map((monday) => (
            <Link key={monday} href={`/daily-review?year=${selectedYear}&month=${selectedMonth}&week=${monday}`}
              aria-current={monday === selectedWeek ? "true" : undefined}
              className={`${navItem} ${monday === selectedWeek ? active : inactive}`}>
              KW {getIsoWeek(monday).isoWeek} · {formatWeek(monday)}
            </Link>
          ))}
        </nav>
        <section aria-labelledby="review-week" className="overflow-hidden rounded-lg border border-border bg-surface">
          <h2 id="review-week" className="px-4 py-3 font-semibold">KW {getIsoWeek(selectedWeek).isoWeek} · {formatWeek(selectedWeek)}</h2>
          {(oldest.error || newest.error || error) && (
            <p className="border-t border-border px-4 py-3 text-sm text-negative">Der Status gespeicherter Reviews konnte nicht vollständig geladen werden.</p>
          )}
          <ul className="divide-y divide-border border-t border-border">
            {days.map((date) => (
              <li key={date}>
                <Link prefetch={false} href={`/daily-review?date=${date}`}
                  className="flex items-center justify-between gap-3 px-4 py-4 hover:bg-surface-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent">
                  <span className="font-medium">
                    {weekdayFormat.format(new Date(date))}, {dayFormat.format(new Date(date))}
                    {date === today && <span className="ml-2 text-xs font-semibold text-accent">Heute</span>}
                  </span>
                  <span className="text-right text-sm text-muted-foreground">
                    {error || existing.has(date) ? "Öffnen" : "Anlegen"} →
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
