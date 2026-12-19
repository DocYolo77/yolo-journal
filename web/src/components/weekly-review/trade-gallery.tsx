"use client";

import { useState, type ReactNode } from "react";
import { GradePicker } from "@/components/review/grade-picker";
import { eastern } from "@/lib/review-engine";
import { signed } from "@/lib/review-visuals";
import type { WeeklyReviewTradeRow } from "@/lib/supabase/types";
import type { WeeklyChart, WeeklyEntry } from "./weekly-charts";

type GradeField = "grade_selektion" | "grade_entry" | "grade_management";
type Stat = { id: string; r: number | null; status: string; open: boolean };
const weekday = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "UTC" });

// Small intraday line of the entry session with the entry marked — enough
// to recognise the trade at a glance before opening the full replay.
function Sparkline({ chart, stamp, positive }: { chart?: WeeklyChart["chart"]; stamp: string; positive: boolean | null }) {
  const bars = (chart?.m5 ?? []).filter((bar) => {
    const time = eastern(new Date(bar.t).toISOString()).slice(11, 16);
    return time >= "09:30" && time < "16:00" && eastern(new Date(bar.t).toISOString()).slice(0, 10) === eastern(stamp).slice(0, 10);
  });
  if (bars.length < 3) return <div className="review-spark review-spark-empty">Keine m5-Daten</div>;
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

export function TradeGallery({
  entries,
  charts,
  trades,
  stats,
  onGrade,
  renderDetail,
}: {
  entries: WeeklyEntry[];
  charts: WeeklyChart[];
  trades: WeeklyReviewTradeRow[];
  stats: Stat[];
  onGrade: (id: string, field: GradeField, value: string) => void;
  renderDetail: (entry: WeeklyEntry) => ReactNode;
}) {
  const [order, setOrder] = useState<"r" | "time">("r");
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const rows = entries.map((entry) => {
    const stat = stats.find((item) => item.id === entry.fill.id);
    const trade = trades.find((item) => item.id === entry.id);
    const grades = trade ? [trade.grade_selektion, trade.grade_entry, trade.grade_management] : [];
    return { entry, stat, trade, rated: grades.filter(Boolean).length };
  });
  const sorted = [...rows].sort((a, b) => order === "time"
    ? a.entry.fill.stamp.localeCompare(b.entry.fill.stamp)
    : (b.stat?.r ?? -Infinity) - (a.stat?.r ?? -Infinity));
  const visible = onlyOpen ? sorted.filter((row) => row.rated < 3) : sorted;
  const ratedCount = rows.filter((row) => row.rated === 3).length;
  const current = rows.find((row) => row.entry.id === selected);

  // Opening a card shows the full replay below the gallery and scrolls there.
  const toggle = (id: string) => {
    const next = selected === id ? null : id;
    setSelected(next);
    if (next) requestAnimationFrame(() => document.getElementById(`trade-${next}`)?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };
  return (
    <div className="review-gallery-wrap">
      <div className="review-gallery-bar">
        <div className="review-segmented" role="group" aria-label="Sortierung">
          <button type="button" aria-pressed={order === "r"} onClick={() => setOrder("r")}>Nach R</button>
          <button type="button" aria-pressed={order === "time"} onClick={() => setOrder("time")}>Chronologisch</button>
        </div>
        <button type="button" aria-pressed={onlyOpen} onClick={() => setOnlyOpen(!onlyOpen)}>Nur unbewertete</button>
        <span className="review-gallery-count">{ratedCount}/{rows.length} Trades vollständig bewertet</span>
      </div>
      <div className="review-gallery">
        {visible.map(({ entry, stat, trade }, index) => {
          const r = stat?.r ?? null;
          const tone = r == null ? null : r > 0;
          const chart = charts.find((item) => item.day === entry.day && item.ticker === entry.ticker)?.chart;
          const highlight = order === "r" && (index < 3 ? "top" : index >= visible.length - 3 ? "flop" : undefined);
          return (
            <article key={entry.id} className="review-trade" data-selected={selected === entry.id ? "true" : undefined} data-highlight={highlight}>
              <header>
                <strong>{entry.ticker}</strong>
                <span className="review-pill" data-tone={entry.fill.qty > 0 ? undefined : "amber"}>{entry.fill.qty > 0 ? "Long" : "Short"}</span>
                <small>{weekday.format(new Date(`${entry.day}T12:00:00Z`))} · {eastern(entry.fill.stamp).slice(11, 16)}</small>
              </header>
              <div className="review-trade-result">
                <span className={r == null ? "" : r > 0 ? "text-positive" : r < 0 ? "text-negative" : ""}>{r == null ? "R —" : `${signed.format(r)} R`}</span>
                <small>{stat?.status ?? ""}{stat?.open && stat.status !== "Offen" ? " · offen" : ""}</small>
              </div>
              <button type="button" className={tone == null ? "review-spark-box" : tone ? "review-spark-box review-spark-up" : "review-spark-box review-spark-down"}
                aria-label={`${entry.ticker}: Chart und Notizen öffnen`} onClick={() => toggle(entry.id)}>
                <Sparkline chart={chart} stamp={entry.fill.stamp} positive={tone} />
              </button>
              {trade ? (
                <div className="review-trade-grades">
                  {([["grade_selektion", "Selektion"], ["grade_entry", "Entry"], ["grade_management", "Management"]] as const).map(([field, label]) => (
                    <div key={field}>
                      <small>{label}</small>
                      <GradePicker size="sm" label={`${entry.ticker} ${label}`} value={trade[field] ?? ""} onChange={(value) => onGrade(trade.id, field, value)} />
                    </div>
                  ))}
                </div>
              ) : <p className="review-missing">Trade-Karte wird angelegt …</p>}
              <button type="button" className="review-trade-open" aria-expanded={selected === entry.id}
                onClick={() => toggle(entry.id)}>
                {selected === entry.id ? "Details schließen" : "Chart & Notizen"}
              </button>
            </article>
          );
        })}
      </div>
      {current && (
        <div className="review-trade-detail" id={`trade-${current.entry.id}`}>
          <div className="review-trade-detail-head">
            <strong>{current.entry.ticker} · {eastern(current.entry.fill.stamp)} ET</strong>
            <button type="button" onClick={() => setSelected(null)}>Schließen</button>
          </div>
          {renderDetail(current.entry)}
        </div>
      )}
    </div>
  );
}
