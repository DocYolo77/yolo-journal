"use client";

import { useEffect, useRef, useState } from "react";
import { GrowText } from "@/components/review/grow-text";
import { updateWatchlistTickerAction } from "@/app/daily-review/actions";
import type { TickerCheck } from "@/lib/daily-entry-check";
import type { Pack } from "@/lib/review-package";
import { decisionChoices, needsDecision, normalizeDecision, reasonsFor, signalFor, signalText, type Signal } from "@/lib/stock-coverage";
import type { DailyReviewWatchlistRow } from "@/lib/supabase/types";
import { MiniDailyChart } from "./mini-daily-chart";
import { RVOL_HIGH, rvolOn, rvolText } from "@/lib/rvol";

type Patch = Partial<Pick<DailyReviewWatchlistRow, "coverage_status" | "coverage_reason" | "note">>;
const hint: Record<string, string> = { Verpasst: "unbewusst ausgelassen", Skip: "bewusst ausgelassen" };

// Shadowlist per day: for every watchlist ticker that the system saw trigger
// (or could not check), one decision — Verpasst (unconscious) or Skip
// (conscious); Gehandelt comes from the fills. A reason chip and a free note
// are optional. Tickers without a signal need nothing and sit in one line.
// The answers live on the watchlist row; the weekly coverage table reads them.
export function WatchlistCoverage({ rows, checks, charts, day, partial = false, onRowChange }: {
  rows: DailyReviewWatchlistRow[];
  checks: TickerCheck[];
  charts: Pack["charts"];
  day: string;
  /** Import taken before the close: the day's volume is still running. */
  partial?: boolean;
  onRowChange: (id: string, patch: Patch) => void;
}) {
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState<string[]>([]);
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
    return { row, signal, decision: normalizeDecision(row.coverage_status) };
  });
  const quiet = items.filter(({ row, signal, decision }) => signal === "none" && !decision && !row.note && !expanded.includes(row.id));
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
        <p className="text-sm text-muted-foreground">Verpasst = unbewusst ausgelassen · Skip = bewusst ausgelassen. Grund und Notiz sind optional, das Weekly übernimmt alles.</p>
      </div>
      {items.filter((item) => !quiet.includes(item)).map(({ row, signal, decision }) => (
        <div key={row.id} className="review-why-row" data-open={needsDecision(signal) && !decision}>
          <div className="review-why-head">
            {ticker(row)}
            <small data-signal={signal}>{signalText[signal]}</small>
            <Rvol bars={charts[row.ticker.trim().toUpperCase()]?.daily} day={day} partial={partial} />
          </div>
          {signal === "traded" ? <span className="review-why-traded">Genommen · Details im Trades-Kapitel</span> : (
            <div className="review-why-body">
              <div className="review-why-chips" role="radiogroup" aria-label={`${row.ticker} Entscheidung`}>
                {decisionChoices.map((choice) => (
                  <button key={choice} type="button" role="radio" aria-checked={decision === choice} title={hint[choice]}
                    onClick={() => void save(row, decision === choice
                      ? { coverage_status: null, coverage_reason: null }
                      : { coverage_status: choice, coverage_reason: null })}>
                    {choice}
                  </button>
                ))}
              </div>
              {decision && <Reasons row={row} decision={decision} onPick={(reason) => void save(row, { coverage_status: decision, coverage_reason: reason })} />}
              {decision && <NoteField key={row.id} row={row} onSave={(note) => void save(row, { note })} />}
            </div>
          )}
        </div>
      ))}
      {quiet.length > 0 && (
        <p className="review-why-quiet">
          <span>Ohne Signal, nichts zu tun:</span>
          {quiet.map(({ row }) => (
            <span key={row.id} className="review-why-quiet-item">
              {ticker(row)}
              <button type="button" className="review-link" onClick={() => setExpanded((list) => [...list, row.id])}
                aria-label={`${row.ticker} trotzdem bewerten`}>bewerten</button>
            </span>
          ))}
        </p>
      )}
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
