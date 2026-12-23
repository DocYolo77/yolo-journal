"use client";

import { useEffect, useRef, useState } from "react";
import { GrowText } from "@/components/review/grow-text";
import { updateWatchlistTickerAction, updateWatchlistTickersAction } from "@/app/daily-review/actions";
import { signalOutcome, type TickerCheck } from "@/lib/daily-entry-check";
import type { Pack } from "@/lib/review-package";
import { decisionChoices, needsDecision, normalizeDecision, reasonsFor, signalFor, signalText, skipReasons, type Signal } from "@/lib/stock-coverage";
import type { DailyReviewWatchlistRow } from "@/lib/supabase/types";
import { MiniDailyChart } from "./mini-daily-chart";
import { SidePick } from "./side-pick";
import { RVOL_HIGH, rvolOn, rvolText } from "@/lib/rvol";

type Patch = Partial<Pick<DailyReviewWatchlistRow, "coverage_status" | "coverage_reason" | "note" | "side">>;
const hint: Record<string, string> = { Verpasst: "ungewollt ausgelassen oder den Plan aufgegeben", Skip: "bewusst ausgelassen" };

// Shadowlist per day: for every planned ticker that the system saw trigger
// (or could not check), one decision — Verpasst (not wanted, or the plan was
// given up) or Skip (conscious); Gehandelt comes from the fills. A reason chip
// and a free note are optional. Tickers without a signal need nothing and sit in
// one line, and so do tickers that were in the book at the open or, on a day with
// directions, only watched. What is left can be skipped for one reason with one click.
// The answers live on the watchlist row; the weekly coverage table reads them.
export function WatchlistCoverage({ rows, checks, charts, day, held, watched, planText = "", partial = false, onRowChange }: {
  rows: DailyReviewWatchlistRow[];
  checks: TickerCheck[];
  /** Tickers already in the book when the session opened. */
  held: Set<string>;
  /** Tickers without L or S on a day that has planned directions. */
  watched: Set<string>;
  /** How the planned signals ended, one sentence. */
  planText?: string;
  charts: Pack["charts"];
  day: string;
  /** Import taken before the close: the day's volume is still running. */
  partial?: boolean;
  onRowChange: (id: string, patch: Patch) => void;
}) {
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState<string[]>([]);
  const [skipped, setSkipped] = useState<{ ids: string[]; reason: string } | null>(null);
  // An empty note field only shows on the row being answered right now.
  const [noting, setNoting] = useState<string[]>([]);
  if (!rows.length) return <p className="text-sm text-muted-foreground">Keine Watchlist für diesen Tag.</p>;
  const save = async (row: DailyReviewWatchlistRow, patch: Patch) => {
    const before = Object.fromEntries(Object.keys(patch).map((key) => [key, row[key as keyof Patch] ?? null])) as Patch;
    onRowChange(row.id, patch);
    const result = await updateWatchlistTickerAction(row.id, patch);
    if (result.error) {
      onRowChange(row.id, before);
      setError(result.error);
    } else setError("");
  };
  const items = rows.map((row) => {
    const signal: Signal = signalFor(checks.find((check) => check.ticker === row.ticker.trim().toUpperCase())?.status ?? "?");
    const ticker = row.ticker.trim().toUpperCase();
    return { row, signal, decision: normalizeDecision(row.coverage_status), held: held.has(ticker), watched: watched.has(ticker),
      outcome: signalOutcome(checks.find((check) => check.ticker === ticker)) };
  });
  const untouched = items.filter(({ row, signal, decision }) => signal !== "traded" && !decision && !row.note && !expanded.includes(row.id));
  const inBook = untouched.filter((item) => item.held);
  const onlyWatched = untouched.filter((item) => !item.held && item.watched);
  const quiet = untouched.filter((item) => !item.held && !item.watched && item.signal === "none");
  const listed = items.filter((item) => !inBook.includes(item) && !quiet.includes(item) && !onlyWatched.includes(item));
  const open = listed.filter(({ signal, decision }) => needsDecision(signal) && !decision);
  // The same answer for everything still open; every row stays correctable on its own.
  const saveAll = async (ids: string[], patch: Patch, back: Patch) => {
    ids.forEach((id) => onRowChange(id, patch));
    const result = await updateWatchlistTickersAction(ids, patch);
    if (result.error) {
      ids.forEach((id) => onRowChange(id, back));
      setSkipped(null);
    }
    setError(result.error ?? "");
  };
  const noAnswer: Patch = { coverage_status: null, coverage_reason: null };
  const ticker = (row: DailyReviewWatchlistRow) => {
    const bars = charts[row.ticker.trim().toUpperCase()]?.daily ?? [];
    return (
      <span className="review-why-ticker" tabIndex={0}>
        <strong>{row.ticker}</strong>
        {bars.length > 1 && <span className="review-why-pop" role="tooltip"><MiniDailyChart bars={bars} /></span>}
      </span>
    );
  };
  return (
    <div className="review-why">
      <div>
        <p className="review-field-label">Shadowlist · warum (nicht) gehandelt?</p>
        <p className="text-sm text-muted-foreground">Verpasst heißt ungewollt ausgelassen oder den Plan aufgegeben, Skip heißt bewusst ausgelassen. Grund und Notiz sind optional, das Weekly übernimmt alles.</p>
      </div>
      {planText && <p className="plan-line">{planText}</p>}
      {open.length > 1 && (
        <div className="review-why-all">
          <p>Alle {open.length} offenen auf Skip, Grund:</p>
          <div className="review-why-chips">
            {skipReasons.map((reason) => (
              <button key={reason} type="button" onClick={() => {
                const ids = open.map(({ row }) => row.id);
                setSkipped({ ids, reason });
                void saveAll(ids, { coverage_status: "Skip", coverage_reason: reason }, noAnswer);
              }}>{reason}</button>
            ))}
          </div>
        </div>
      )}
      {skipped && (
        <p className="review-why-done" role="status">
          {skipped.ids.length} Ticker auf Skip gesetzt, Grund: {skipped.reason}.
          <button type="button" className="review-link" onClick={() => { void saveAll(skipped.ids, noAnswer, { coverage_status: "Skip", coverage_reason: skipped.reason }); setSkipped(null); }}>Rückgängig</button>
        </p>
      )}
      {listed.map(({ row, signal, decision, outcome, watched: offPlan }) => (
        <div key={row.id} className="review-why-row" data-open={needsDecision(signal) && !decision}>
          <div className="review-why-head">
            <span className="review-why-name">{ticker(row)}<SidePick ticker={row.ticker} side={row.side ?? null} onPick={(side) => void save(row, { side })} /></span>
            <small data-signal={row.side ? outcome : signal}>{!row.side ? signalText[signal] : signalText[outcome].replace("Signal", row.side === "short" ? "Short-Signal" : "Long-Signal")}</small>
            <Rvol bars={charts[row.ticker.trim().toUpperCase()]?.daily} day={day} partial={partial} />
          </div>
          {signal === "traded" ? <span className="review-why-traded">Gehandelt{offPlan && <span className="review-pill" data-tone="amber">ohne Plan</span>}</span> : (
            <div className="review-why-body">
              <div className="review-why-chips" role="radiogroup" aria-label={`${row.ticker} Entscheidung`}>
                {decisionChoices.map((choice) => (
                  <button key={choice} type="button" role="radio" aria-checked={decision === choice} title={hint[choice]}
                    onClick={() => {
                      setNoting((list) => [...list, row.id]);
                      void save(row, decision === choice ? noAnswer : { coverage_status: choice, coverage_reason: null });
                    }}>
                    {choice}
                  </button>
                ))}
              </div>
              {/* A note without a reason is an answer too; the chips come back while the row is being edited. */}
              {decision && (row.coverage_reason || !row.note || noting.includes(row.id)) && <Reasons row={row} decision={decision} onPick={(reason) => void save(row, { coverage_status: decision, coverage_reason: reason })} />}
              {decision && (row.note || noting.includes(row.id)
                ? <NoteField key={row.id} row={row} onSave={(note) => void save(row, { note })} />
                : <button type="button" className="review-link" onClick={() => setNoting((list) => [...list, row.id])} aria-label={`${row.ticker} Notiz`}>Notiz</button>)}
            </div>
          )}
        </div>
      ))}
      {([["Im Bestand, nichts zu tun:", inBook], ["Ohne Signal, nichts zu tun:", quiet], ["Nur beobachtet, nichts zu tun:", onlyWatched]] as const).map(([label, group]) => group.length > 0 && (
        <div key={label} className="review-why-quiet">
          <span>{label}</span>
          {group.map(({ row }) => (
            <span key={row.id} className="review-why-quiet-item">
              {ticker(row)}
              <button type="button" className="review-link" onClick={() => setExpanded((list) => [...list, row.id])}
                aria-label={`${row.ticker} trotzdem bewerten`}>bewerten</button>
            </span>
          ))}
        </div>
      ))}
      {error && <p className="text-sm text-negative" role="alert">{error}</p>}
    </div>
  );
}

function Rvol({ bars, day, partial }: { bars?: Pack["charts"][string]["daily"]; day: string; partial: boolean }) {
  const rvol = rvolOn(bars, day);
  if (!rvol) return null;
  const high = rvol.value >= RVOL_HIGH;
  return (
    <small className="review-rvol" data-high={high ? (rvol.up ? "up" : "down") : undefined}
      title={`Volumen ÷ Ø der 50 vorherigen Sessions${partial ? " · Session läuft noch" : ""}`}>
      RVOL {rvolText(rvol.value)}{partial ? " · laufend" : ""}
    </small>
  );
}

function Reasons({ row, decision, onPick }: { row: DailyReviewWatchlistRow; decision: string; onPick: (reason: string | null) => void }) {
  const reasons = reasonsFor(decision) ?? [];
  const chosen = row.coverage_reason;
  const list = chosen ? [chosen] : reasons;
  return (
    <div className="review-why-reasons" role="group" aria-label={`${row.ticker} Grund`}>
      {list.map((reason) => (
        <button key={reason} type="button" aria-pressed={chosen === reason}
          title={chosen === reason ? "Klicken, um den Grund zu ändern" : undefined}
          onClick={() => onPick(chosen === reason ? null : reason)}>
          {reason}{chosen === reason ? " ✕" : ""}
        </button>
      ))}
    </div>
  );
}

// Free note on the same watchlist row (the Shadowlist's own note field), saved
// on a short debounce and when the field loses focus.
function NoteField({ row, onSave }: { row: DailyReviewWatchlistRow; onSave: (note: string | null) => void }) {
  const [value, setValue] = useState(row.note ?? "");
  const saved = useRef(row.note ?? "");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flush = (text: string) => {
    if (timer.current) clearTimeout(timer.current);
    if (text.trim() === saved.current.trim()) return;
    saved.current = text;
    onSave(text.trim() ? text : null);
  };
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return (
    <GrowText className="review-why-note" aria-label={`${row.ticker} Notiz`} placeholder="Notiz (optional)" value={value}
      onChange={(event) => {
        const text = event.target.value;
        setValue(text);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => flush(text), 800);
      }}
      onBlur={() => flush(value)} />
  );
}
