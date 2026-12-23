import { useWidth } from "@/components/review/use-width";
import { WEEKLY_DEMON_ITEMS } from "@/lib/validation/weekly-review";
import { shiftTradeDate } from "@/lib/trade-date";
import { inPercent } from "@/lib/review-visuals";
import type { WeeklyReviewData } from "@/lib/data/weekly-review";
import type { weeklyPerformanceMetrics } from "@/lib/weekly-statistics";

export type DemonWeek = { week: string; active: string[]; documented: boolean };
export const comparedWeeks = (history: DemonWeek[]) => history.filter((row) => row.documented || row.active.length);
/** The daily focus scale ended on 2026-12-23: only weeks that were rated keep the chart. */
export const hasFocusChart = (daily: WeeklyReviewData["dailyMental"]) => daily.filter((row) => row.focus != null).length >= 3;

export function WeeklyMentalVisuals({ week, daily, performance, history }: {
  week: string;
  daily: WeeklyReviewData["dailyMental"];
  performance: ReturnType<typeof weeklyPerformanceMetrics>;
  history: DemonWeek[];
}) {
  const days = Array.from({ length: 5 }, (_, i) => {
    const day = shiftTradeDate(week, i);
    const focus = daily.find((row) => row.day === day)?.focus ?? null;
    const point = performance.curve.findIndex((item) => item.day === day);
    const change = point > 0 && (i === 0 || performance.curve[point - 1].day === shiftTradeDate(day, -1))
      ? (performance.curve[point].value / performance.curve[point - 1].value - 1) * 100 : null;
    return { day, focus, change };
  });
  const compared = comparedWeeks(history);
  const rated = hasFocusChart(daily);
  const height = Math.max(0.5, ...days.map(({ change }) => Math.abs(change ?? 0)));
  const [measure, width] = useWidth(680);
  const step = Math.min(150, width / 5);
  const x = (i: number) => (i + 0.5) * step;
  const y = (focus: number) => 122 - (focus - 1) * 24;
  return <div className="space-y-4">
    {rated && <figure className="review-kpi">
      <figcaption className="review-eyebrow">Fokus (1–5) und Tagesergebnis</figcaption>
      <div ref={measure}><svg viewBox={`0 0 ${width} 150`} fontSize="12" role="img" aria-label="Fokus als Linie, Tagesergebnis als Balken von Montag bis Freitag">
        <path d={`M0 69H${step * 5}`} stroke="var(--border)" />
        {days.map(({ day, change, focus }, i) => <g key={day}>
          <title>{`${day} · Fokus ${focus ?? "—"} · ${inPercent(change)}`}</title>
          {change != null && <rect x={x(i) - 25} y={change >= 0 ? 69 - change / height * 45 : 69} width={50}
            height={Math.max(1, Math.abs(change) / height * 45)} rx={3} fill={change < 0 ? "var(--review-fall)" : "var(--review-rise)"} opacity=".6" />}
          {focus != null && i > 0 && days[i - 1].focus != null && <line x1={x(i - 1)} y1={y(days[i - 1].focus!)} x2={x(i)} y2={y(focus)} stroke="var(--accent)" strokeWidth="2" />}
          {focus != null && <><circle cx={x(i)} cy={y(focus)} r={4.5} fill="var(--accent)" /><text x={x(i)} y={y(focus) - 9} textAnchor="middle" fontWeight={650}>{focus}</text></>}
          <text x={x(i)} y={138} textAnchor="middle">{["Mo", "Di", "Mi", "Do", "Fr"][i]}</text>
        </g>)}
      </svg></div>
    </figure>}
    {compared.length > 1 && <div className="overflow-x-auto">
      <table className="review-table review-heatmap">
        <caption className="review-eyebrow text-left">Demon Finder · {compared.length} dokumentierte Wochen</caption>
        <thead><tr><th scope="col">Muster</th>{compared.map(({ week: key }) => <th scope="col" key={key} title={key}>{key.slice(8)}.{key.slice(5, 7)}.</th>)}</tr></thead>
        <tbody>{WEEKLY_DEMON_ITEMS.map((item) => <tr key={item.key}><th scope="row">{item.label}</th>
          {compared.map(({ week: key, active, documented }) => <td key={key}>
            <span className="review-demon-cell" data-active={active.includes(item.key)} title={`${key} · ${active.includes(item.key) ? "angekreuzt" : documented ? "frei" : "kein Eintrag"}`}>
              {active.includes(item.key) ? "●" : documented ? "·" : "—"}</span>
          </td>)}
        </tr>)}</tbody>
      </table>
    </div>}
  </div>;
}
