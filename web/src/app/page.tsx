import { NavLink as Link } from "@/components/review/nav-link";
import "./home.css";
import { getHomeStats, type DayStatus, type HomeDay } from "@/lib/data/review-stats";
import { formatDuration } from "@/lib/data/review-time";

// Start page: where the journal stands today — streak, review time, the
// current week and the last half year at a glance, plus one click into
// the review that is due. Reads only; nothing is written here.
export const dynamic = "force-dynamic";

const longDate = new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const shortDay = new Intl.DateTimeFormat("de-DE", { weekday: "short", timeZone: "UTC" });
const dayMonth = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", timeZone: "UTC" });
const monthName = new Intl.DateTimeFormat("de-DE", { month: "short", timeZone: "UTC" });
const statusText: Record<DayStatus, string> = {
  complete: "Fertig", partial: "Lückenhaft", missing: "Fehlt", holiday: "Börse geschlossen", upcoming: "Bevorstehend",
};
// Week tiles are narrow: short words that fit, the long one stays in the tooltip.
const tileText: Record<DayStatus, string> = {
  complete: "Fertig", partial: "Lücken", missing: "Fehlt", holiday: "Zu", upcoming: "Offen",
};
const utc = (day: string) => new Date(`${day}T12:00:00Z`);

function FlameIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3c.5 3.2 4.8 5.4 4.8 10a4.8 4.8 0 0 1-9.6 0c0-2.3 1.2-3.6 2.3-4.8.3 1.7 1.2 2.6 2.1 2.9C11 8.6 11.3 5.6 12 3Z" />
    </svg>
  );
}

function ClockIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 2M9.5 2.5h5" />
    </svg>
  );
}

// One block per calendar month; a week that crosses a month boundary is
// split, so every month starts in its own column with a gap before it.
function Heatmap({ days, year }: { days: HomeDay[]; year?: string }) {
  const months: { key: string; label: string; weeks: (HomeDay | null)[][] }[] = [];
  for (const entry of days) {
    const key = entry.day.slice(0, 7);
    const weekday = utc(entry.day).getUTCDay() - 1;
    if (weekday < 0 || weekday > 4) continue;
    let month = months.at(-1);
    if (!month || month.key !== key) {
      month = { key, label: monthName.format(utc(entry.day)).replace(".", ""), weeks: [] };
      months.push(month);
    }
    let week = month.weeks.at(-1);
    if (!week || week.slice(weekday).some(Boolean)) {
      week = [null, null, null, null, null];
      month.weeks.push(week);
    }
    week[weekday] = entry;
  }
  return (
    <div className="home-heat" data-year={year ? "true" : undefined} role="img" aria-label={year ? `Review-Status ${year}` : "Review-Status der letzten 26 Wochen"}>
      <div className="home-heat-days" aria-hidden="true">
        <span />
        {["Mo", "Di", "Mi", "Do", "Fr"].map((label) => <span key={label}>{label}</span>)}
      </div>
      <div className="home-heat-scroll"><div className="home-heat-months">
        {months.map((month, index) => (
          <div key={month.key} className="home-heat-block">
            <span className="home-heat-month" aria-hidden="true">
              {month.weeks.length > 1 || index === months.length - 1 ? month.label : ""}
            </span>
            <div className="home-heat-weeks">
              {month.weeks.map((week, weekIndex) => (
                <div key={weekIndex} className="home-heat-week">
                  {week.map((entry, slot) => entry ? (
                    <Link key={entry.day} href={`/daily-review?date=${entry.day}`} className="home-heat-cell" data-status={entry.status}
                      title={`${dayMonth.format(utc(entry.day))} · ${statusText[entry.status]}${entry.seconds ? ` · ${formatDuration(entry.seconds)} Review` : ""}`}>
                      <span className="sr-only">{entry.day} {statusText[entry.status]}</span>
                    </Link>
                  ) : <i key={slot} className="home-heat-gap" />)}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div></div>
    </div>
  );
}

export default async function HomePage() {
  const stats = await getHomeStats();
  const due = stats.days.find((entry) => entry.day === stats.reviewDay);
  const recentSessions = stats.days.filter((entry) => entry.status !== "holiday" && entry.status !== "upcoming").slice(-10);
  const maxWeek = Math.max(1, ...stats.recentWeeks.map((week) => week.seconds));
  // Mon–Thu the review that is due is usually last week's; from Friday on it is this week's.
  const weekday = utc(stats.today).getUTCDay();
  const weeklyTarget = weekday >= 1 && weekday <= 4 && !stats.lastWeeklyDone ? stats.lastWeekStart : stats.weekStart;

  return (
    <div className="home">
      <header className="home-head">
        <p className="home-eyebrow">{longDate.format(utc(stats.today))} · KW {stats.isoWeek}</p>
        <h1>Dein Journal</h1>
      </header>

      <div className="home-grid">
        <section className="home-card home-streak">
          <div className="home-card-title"><FlameIcon /><span>Journaling-Streak</span></div>
          <p className="home-big">{stats.streak}<small>{stats.streak === 1 ? "Handelstag" : "Handelstage"} in Folge</small></p>
          <div className="home-streak-dots" aria-label="Die letzten zehn Sessions">
            {recentSessions.map((entry) => (
              <span key={entry.day} data-status={entry.status} title={`${dayMonth.format(utc(entry.day))} · ${statusText[entry.status]}`} />
            ))}
          </div>
          <p className="home-sub">{stats.completeInStreak} davon vollständig · Rekord {stats.best}</p>
        </section>

        <section className="home-card">
          <div className="home-card-title"><ClockIcon /><span>Review-Zeit</span></div>
          <p className="home-big">{formatDuration(stats.weekSeconds)}<small>diese Woche</small></p>
          <div className="home-bars" aria-label="Review-Zeit der letzten acht Wochen">
            {stats.recentWeeks.map((week) => (
              <div key={week.monday} title={`KW ${week.isoWeek} · ${formatDuration(week.seconds)}`}>
                <i style={{ height: `${Math.max(week.seconds ? 6 : 2, (week.seconds / maxWeek) * 100)}%` }} data-current={week.monday === stats.weekStart ? "true" : undefined} />
                <small>{week.isoWeek}</small>
              </div>
            ))}
          </div>
          <p className="home-sub">Heute {formatDuration(stats.todaySeconds)} · seit Start der Zählung {formatDuration(stats.totalSeconds)}</p>
        </section>

        <section className="home-card home-week">
          <div className="home-card-title"><span>Diese Woche</span></div>
          <div className="home-week-days">
            {stats.thisWeek.map((entry) => (
              <Link key={entry.day} href={`/daily-review?date=${entry.day}`} data-status={entry.status}
                aria-current={entry.day === stats.today ? "date" : undefined} title={`${dayMonth.format(utc(entry.day))} · ${statusText[entry.status]}`}>
                <strong>{shortDay.format(utc(entry.day)).replace(".", "")}</strong>
                <small>{tileText[entry.status]}</small>
              </Link>
            ))}
          </div>
          <Link href={`/weekly-review?week=${stats.weekStart}`} className="home-weekly" data-done={stats.weeklyDone ? "true" : undefined}>
            <span>Weekly Review KW {stats.isoWeek}</span>
            <small>{stats.weeklyDone ? "Fertig" : "Offen"}</small>
          </Link>
        </section>
      </div>

      <div className="home-actions">
        <Link href={`/daily-review?date=${stats.reviewDay}`} className="home-cta home-cta-primary">
          <span>Daily Review · {shortDay.format(utc(stats.reviewDay)).replace(".", "")} {dayMonth.format(utc(stats.reviewDay))}</span>
          <small>{due?.status === "complete" ? "Fertig — im Lesemodus ansehen" : due?.missing.length ? `Offen: ${due.missing.join(", ")}` : due?.status === "missing" || due?.status === "upcoming" ? "Noch nicht begonnen" : "Weiter ausfüllen"}</small>
        </Link>
        <Link href={`/weekly-review?week=${weeklyTarget}`} className="home-cta">
          <span>Weekly Review</span>
          <small>{weeklyTarget === stats.weekStart ? `KW ${stats.isoWeek}${stats.weeklyDone ? " · fertig" : ""}` : "Vorwoche noch offen"}</small>
        </Link>
        <Link href="/daily-review" className="home-cta">
          <span>Kalender & Archiv</span>
          <small>Alle Wochen und Monate</small>
        </Link>
      </div>

      <section className="home-card">
        <div className="home-card-title home-card-title-split">
          <span>{stats.live ? `Jahr ${stats.year}` : "Letzte 26 Wochen"}</span>
          <small>{stats.reviewedDays} von {stats.sessionCount} Sessions reviewt · {stats.weeklyCount} Weekly Reviews</small>
        </div>
        <Heatmap days={stats.days} year={stats.live ? stats.year : undefined} />
        {!stats.live && <p className="home-phase">Lernphase bis 31.12.2026. Ab dem 1. Januar 2027 zeigt die Übersicht das ganze Jahr, Streak und Rekord starten dann neu.</p>}
        <div className="home-legend">
          {(stats.live ? ["complete", "partial", "missing", "holiday", "upcoming"] as const : ["complete", "partial", "missing", "holiday"] as const).map((status) => (
            <span key={status}><i data-status={status} />{statusText[status]}</span>
          ))}
        </div>
      </section>
    </div>
  );
}
