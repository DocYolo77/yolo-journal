"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode, type TouchEvent } from "react";
import { GradePicker } from "@/components/review/grade-picker";
import { GradeChip } from "@/components/review/grade-chip";
import { eastern } from "@/lib/review-engine";
import { signed } from "@/lib/review-visuals";
import { TRADE_GRADE_DIMENSIONS, type TradeGradeField } from "@/lib/trade-grades";
import type { TradeRow } from "./trade-review";

const weekday = new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "2-digit", month: "2-digit", timeZone: "UTC" });

// One trade at a time: chart, four questions, then the result. The R value
// stays covered until the grades are set, and the exits stay off the chart until
// it is Management's turn, so the outcome cannot colour the judgement of name,
// day and moment. Keys: A–D grade the next open question, ← → turn
// the page. On the phone a swipe turns the page.
export function TradeDeck({ rows, index, onIndex, required, onGrade, onFinish, renderChart, renderNotes, reading = false }: {
  /** Shows the grades instead of asking for them; the result stays covered while grades are missing. */
  reading?: boolean;
  rows: TradeRow[];
  index: number;
  onIndex: (index: number) => void;
  required: TradeGradeField[];
  onGrade: (id: string, field: TradeGradeField, value: string) => void;
  onFinish: () => void;
  renderChart: (row: TradeRow, exits: boolean) => ReactNode;
  renderNotes: (row: TradeRow) => ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const nextButton = useRef<HTMLButtonElement>(null);
  const [peeked, setPeeked] = useState<string | null>(null);
  const [direction, setDirection] = useState<"next" | "back">("next");
  const row = rows[index];
  const trade = row.trade;
  const rated = Boolean(trade) && required.every((field) => trade![field]);
  const openField = trade ? TRADE_GRADE_DIMENSIONS.find(({ field }) => !trade[field])?.field : undefined;
  const revealed = rated || peeked === row.entry.id;
  const exits = revealed || (Boolean(trade) && TRADE_GRADE_DIMENSIONS.every(({ field }) => field === "grade_management" || trade![field]));
  const openCount = rows.filter((item) => item.rated < required.length).length;
  const nextOpen = rows.findIndex((item, i) => i > index && item.rated < required.length);
  const firstOpen = rows.findIndex((item, i) => i !== index && item.rated < required.length);

  const go = useCallback((target: number) => {
    if (target < 0 || target >= rows.length || target === index) return;
    setDirection(target > index ? "next" : "back");
    onIndex(target);
  }, [index, onIndex, rows.length]);
  const forward = () => {
    const target = nextOpen >= 0 ? nextOpen : firstOpen;
    if (target >= 0) go(target); else onFinish();
  };

  const grade = useCallback((field: TradeGradeField, value: string) => {
    if (!trade) return;
    onGrade(trade.id, field, value);
    // The last missing grade uncovers the result; Enter then turns the page.
    if (value && required.every((item) => item === field || trade[item])) requestAnimationFrame(() => nextButton.current?.focus({ preventScroll: true }));
  }, [onGrade, required, trade]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable]")) return;
      const box = root.current?.getBoundingClientRect();
      if (!box || !box.height || box.bottom < 160 || box.top > window.innerHeight * 0.75) return;
      if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        event.preventDefault();
        go(index + (event.key === "ArrowRight" ? 1 : -1));
      } else if (!reading && /^[a-d]$/i.test(event.key) && openField) {
        event.preventDefault();
        grade(openField, event.key.toUpperCase());
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, grade, index, openField, reading]);

  const touch = useRef<{ x: number; y: number } | null>(null);
  const onTouchStart = (event: TouchEvent) => {
    const target = event.target as HTMLElement;
    touch.current = target.closest("input, textarea, select, svg, .controls") ? null : { x: event.touches[0].clientX, y: event.touches[0].clientY };
  };
  const onTouchEnd = (event: TouchEvent) => {
    if (!touch.current) return;
    const dx = event.changedTouches[0].clientX - touch.current.x, dy = event.changedTouches[0].clientY - touch.current.y;
    touch.current = null;
    if (Math.abs(dx) > 64 && Math.abs(dy) < 48) go(index + (dx < 0 ? 1 : -1));
  };

  const { entry, stat } = row;
  const long = entry.fill.qty > 0;
  return (
    <div className="deck" ref={root}>
      <div className="deck-strip" role="group" aria-label="Trades der Woche">
        {rows.map((item, i) => (
          <button key={item.entry.id} type="button" aria-current={i === index ? "true" : undefined} data-rated={item.rated >= required.length ? "true" : item.rated ? "part" : undefined}
            aria-label={`Trade ${i + 1}: ${item.entry.ticker}, ${item.rated >= required.length ? "bewertet" : "offen"}`} title={item.entry.ticker} onClick={() => go(i)} />
        ))}
      </div>
      <article key={entry.id} className="deck-card" data-direction={direction} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        <header className="deck-head">
          <div>
            <h3>{entry.ticker} <span className="review-pill" data-tone={long ? undefined : "amber"}>{long ? "Long" : "Short"}</span></h3>
            <p>{weekday.format(new Date(`${entry.day}T12:00:00Z`))}, {eastern(entry.fill.stamp).slice(11, 16)} ET</p>
          </div>
          <div className="deck-turn">
            <span>{index + 1} von {rows.length}</span>
            <button type="button" aria-label="Vorheriger Trade" disabled={index === 0} onClick={() => go(index - 1)}><Arrow back /></button>
            <button type="button" aria-label="Nächster Trade" disabled={index === rows.length - 1} onClick={() => go(index + 1)}><Arrow /></button>
          </div>
        </header>
        <div className="deck-body">
          <div className="deck-chart">{renderChart(row, exits)}</div>
          <div className="deck-side">
            {trade ? (
              <div className="deck-questions">
                {TRADE_GRADE_DIMENSIONS.map(({ field, label, question }) => (
                  reading ? <div key={field} className="deck-given"><strong>{label}</strong>{trade[field] ? <GradeChip grade={trade[field]} /> : <span className="text-muted-foreground">offen</span>}</div>
                  : <div key={field} data-active={openField === field ? "true" : undefined}>
                    <p><strong>{label}</strong>{question}</p>
                    <GradePicker label={`${entry.ticker} ${label}`} value={trade[field] ?? ""} onChange={(value) => grade(field, value)} />
                  </div>
                ))}
              </div>
            ) : <p className="review-missing">Trade-Karte wird angelegt …</p>}
            <div className="deck-result" data-revealed={revealed ? "true" : undefined}>
              {revealed ? (
                <p>
                  <strong className={stat?.r == null ? undefined : stat.r > 0 ? "text-positive" : stat.r < 0 ? "text-negative" : undefined}>
                    {stat?.r == null ? "Ohne R" : `${signed.format(stat.r)} R`}</strong>
                  <span>{stat?.r == null ? `${stat?.status ?? "Ergebnis offen"}, Initialstop fehlt im Paket` : stat.status}</span>
                </p>
              ) : (
                <p className="deck-covered">
                  <span>{exits ? "Exit im Chart. Das Ergebnis kommt nach Management." : "Exit und Ergebnis sind noch verdeckt."}</span>
                  <button type="button" className="review-link" onClick={() => setPeeked(entry.id)}>Jetzt zeigen</button>
                </p>
              )}
              {!reading && <button ref={nextButton} type="button" className="deck-next" data-primary={rated ? "true" : undefined} onClick={forward}>
                {rated && openCount === 0 ? "Zur Wochenübersicht" : rated ? "Nächster offener Trade" : "Später bewerten"}
              </button>}
            </div>
          </div>
        </div>
        {renderNotes(row)}
      </article>
      {!reading && <p className="deck-keys">Tasten: <kbd>A</kbd> bis <kbd>D</kbd> benoten die markierte Frage, <kbd>←</kbd> <kbd>→</kbd> blättern.</p>}
    </div>
  );
}

function Arrow({ back = false }: { back?: boolean }) {
  return <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={back ? "M10 3.5L5.5 8l4.5 4.5" : "M6 3.5L10.5 8 6 12.5"} />
  </svg>;
}
