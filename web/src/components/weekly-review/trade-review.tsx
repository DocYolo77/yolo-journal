"use client";

import { useMemo, useState, type ReactNode } from "react";
import { eastern } from "@/lib/review-engine";
import { signed } from "@/lib/review-visuals";
import type { PlanFidelity } from "@/lib/plan-fidelity";
import type { WeeklyReviewTradeRow } from "@/lib/supabase/types";
import { TRADE_GRADE_DIMENSIONS, gradeDistribution, gradeLabel, requiredGradeFields, type TradeGradeField } from "@/lib/trade-grades";
import { PlanVersusAction } from "./plan-versus-action";
import { TradeDeck } from "./trade-deck";
import type { WeeklyChart, WeeklyEntry } from "./weekly-charts";

type Stat = { id: string; r: number | null; status: string; open: boolean };
export type TradeRow = { entry: WeeklyEntry; stat?: Stat; trade?: WeeklyReviewTradeRow; rated: number };
const weekday = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "UTC" });

// Small intraday line of the entry session with the entry marked — enough
// to recognise the trade at a glance before opening it.
function Sparkline({ chart, stamp, positive }: { chart?: WeeklyChart["chart"]; stamp: string; positive: boolean | null }) {
  const bars = (chart?.m5 ?? []).filter((bar) => {
    const time = eastern(new Date(bar.t).toISOString()).slice(11, 16);
    return time >= "09:30" && time < "16:00" && eastern(new Date(bar.t).toISOString()).slice(0, 10) === eastern(stamp).slice(0, 10);
  });
  if (bars.length < 3) return <span className="review-spark review-spark-empty">Keine m5-Daten</span>;
  const width = 220, height = 54, pad = 4;
  const lows = bars.map((bar) => bar.l), highs = bars.map((bar) => bar.h);
  const min = Math.min(...lows), max = Math.max(...highs);
  const x = (i: number) => pad + (i / (bars.length - 1)) * (width - pad * 2);
  const y = (value: number) => height - pad - ((value - min) / (max - min || 1)) * (height - pad * 2);
  const entryTime = new Date(stamp).getTime();
  const entryIndex = Math.max(0, bars.findLastIndex((bar) => bar.t <= entryTime));
  const path = bars.map((bar, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(bar.c).toFixed(1)}`).join(" ");
  return (
    <svg className="review-spark" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
      <path d={path} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <line x1={x(entryIndex)} x2={x(entryIndex)} y1={pad} y2={height - pad} className="review-spark-entry" />
      <circle cx={x(entryIndex)} cy={y(bars[entryIndex].c)} r="3.2" className={positive == null ? "review-spark-dot" : positive ? "review-spark-dot review-spark-win" : "review-spark-dot review-spark-loss"} />
    </svg>
  );
}

// How often A–D was given per question this week.
function GradeOverview({ trades }: { trades: WeeklyReviewTradeRow[] }) {
  const { dimensions } = gradeDistribution(trades);
  if (!dimensions.some((dimension) => dimension.total)) return null;
  return (
    <div className="plan-panel">
      <h3>Noten der Woche</h3>
      {dimensions.map((dimension) => (
        <div key={dimension.field} className="grade-dist" title={dimension.question}>
          <strong>{dimension.label}</strong>
          <span className="review-grade-bar" role="img" aria-label={`A ${dimension.counts.A}, B ${dimension.counts.B}, C ${dimension.counts.C}, D ${dimension.counts.D}`}>
            {(["A", "B", "C", "D"] as const).map((grade) => dimension.counts[grade]
              ? <i key={grade} data-grade={grade} style={{ flexGrow: dimension.counts[grade] }}>{grade} {dimension.counts[grade]}</i> : null)}
            {!dimension.total && <em>noch keine Noten</em>}
          </span>
          <span className="grade-avg">{dimension.total ? `Ø ${gradeLabel(dimension.average)}` : ""}</span>
        </div>
      ))}
    </div>
  );
}

// The weekly trade review has two views: "Bewerten" shows one trade at a time
// (trade-deck.tsx), "Übersicht" the whole week. An ungraded trade shows no R
// anywhere in this chapter.
export function TradeReview({ entries, charts, trades, stats, plan, weekStart, onGrade, renderChart, renderNotes, reading = false }: {
  /** Finished week: the overview first, a trade opens as a card without inputs. */
  reading?: boolean;
  entries: WeeklyEntry[];
  weekStart: string;
  charts: WeeklyChart[];
  trades: WeeklyReviewTradeRow[];
  stats: Stat[];
  plan: PlanFidelity | null;
  onGrade: (id: string, field: TradeGradeField, value: string) => void;
  renderChart: (entry: WeeklyEntry, exits?: boolean) => ReactNode;
  renderNotes: (entry: WeeklyEntry) => ReactNode;
}) {
  const required = useMemo(() => requiredGradeFields(weekStart), [weekStart]);
  const rows: TradeRow[] = useMemo(() => [...entries].sort((a, b) => a.fill.stamp.localeCompare(b.fill.stamp)).map((entry) => {
    const trade = trades.find((item) => item.id === entry.id);
    return { entry, trade, stat: stats.find((item) => item.id === entry.fill.id), rated: trade ? required.filter((field) => trade[field]).length : 0 };
  }), [entries, required, stats, trades]);
  const isRated = (row: TradeRow) => row.rated >= required.length;
  const ratedCount = rows.filter(isRated).length;
  const [index, setIndex] = useState(() => Math.max(0, rows.findIndex((row) => !isRated(row))));
  const [view, setView] = useState<"deck" | "week">(() => !reading && rows.some((row) => !isRated(row)) ? "deck" : "week");
  const [byR, setByR] = useState(true);
  const [all, setAll] = useState(!reading);
  // Sorted by R, ungraded trades go last: their order must not give away the result.
  const listed = byR ? [...rows].sort((a, b) => Number(isRated(b)) - Number(isRated(a)) || (isRated(a) ? (b.stat?.r ?? -Infinity) - (a.stat?.r ?? -Infinity) : 0)) : rows;

  // Reading a finished week: the four best and the four worst tell the story.
  const withR = listed.filter((row) => isRated(row) && row.stat?.r != null);
  const extremes = !all && byR && withR.length > 8 ? [...withR.slice(0, 4), ...withR.slice(-4)] : null;
  const shown = extremes ?? listed;

  return (
    <div className="review-gallery-wrap">
      <div className="review-gallery-bar">
        {reading ? view === "deck" && <button type="button" onClick={() => setView("week")}>Zurück zur Übersicht</button>
          : <div className="review-segmented" role="group" aria-label="Ansicht">
            <button type="button" aria-pressed={view === "deck"} onClick={() => setView("deck")}>Bewerten</button>
            <button type="button" aria-pressed={view === "week"} onClick={() => setView("week")}>Übersicht</button>
          </div>}
        <span className="review-gallery-count">{ratedCount} von {rows.length} Trades bewertet</span>
      </div>
      {view === "deck" ? (
        <TradeDeck reading={reading} rows={rows} index={Math.min(index, rows.length - 1)} onIndex={setIndex} required={required} onGrade={onGrade}
          onFinish={() => setView("week")} renderChart={(row, exits) => renderChart(row.entry, exits)} renderNotes={(row) => renderNotes(row.entry)} />
      ) : (
        <>
          <div className="plan-panels">
            <PlanVersusAction data={plan} />
            <GradeOverview trades={trades} />
          </div>
          <div className="review-gallery-bar">
            <h3 className="review-subhead">{extremes ? "Die vier besten und die vier schlechtesten" : "Alle Trades"}</h3>
            <div className="review-segmented" role="group" aria-label="Sortierung">
              <button type="button" aria-pressed={byR} onClick={() => setByR(true)}>Nach R</button>
              <button type="button" aria-pressed={!byR} onClick={() => setByR(false)}>Nach Zeit</button>
            </div>
            {extremes && <button type="button" className="review-link" onClick={() => setAll(true)}>Alle {rows.length} zeigen</button>}
          </div>
          <div className="review-gallery">
            {shown.map((row) => {
              const { entry, stat, trade } = row;
              const r = isRated(row) ? stat?.r ?? null : null;
              const chart = charts.find((item) => item.day === entry.day && item.ticker === entry.ticker)?.chart;
              return (
                <button key={entry.id} type="button" className="review-trade" onClick={() => { setIndex(rows.indexOf(row)); setView("deck"); }}
                  aria-label={`${entry.ticker} vom ${weekday.format(new Date(`${entry.day}T12:00:00Z`))} öffnen`}>
                  <span className="review-trade-head">
                    <strong>{entry.ticker}</strong>
                    <small>{entry.fill.qty > 0 ? "Long" : "Short"}, {weekday.format(new Date(`${entry.day}T12:00:00Z`))}</small>
                    <b className={r == null ? "" : r > 0 ? "text-positive" : r < 0 ? "text-negative" : ""}>
                      {!isRated(row) ? "verdeckt" : r == null ? "ohne R" : `${signed.format(r)} R`}</b>
                  </span>
                  <span className="review-spark-box"><Sparkline chart={chart} stamp={entry.fill.stamp} positive={r == null ? null : r > 0} /></span>
                  <span className="review-trade-letters">
                    {TRADE_GRADE_DIMENSIONS.map(({ field, label }) => (
                      <span key={field}><small title={label}>{field === "grade_management" ? "Mgmt" : label}</small><i data-grade={trade?.[field] ?? undefined}>{trade?.[field] ?? "–"}</i></span>
                    ))}
                  </span>
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
