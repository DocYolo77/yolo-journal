"use client";

import { useState } from "react";
import { updateWatchlistTickerAction } from "@/app/daily-review/actions";
import type { TickerCheck } from "@/lib/daily-entry-check";
import { coverageLabel, reasonsFor } from "@/lib/stock-coverage";
import type { DailyReviewWatchlistRow } from "@/lib/supabase/types";

type Patch = Pick<DailyReviewWatchlistRow, "coverage_status" | "coverage_reason">;
const choices = ["Verpasst", "Fehlschlag", "Guter Skip", "Schwach"] as const;

// "Warum (nicht) gehandelt?" — one click per watchlist ticker and day. The
// system status from the review package is the preselection; a click stores
// the answer on the watchlist row, and the weekly coverage table reads it.
export function WatchlistCoverage({ rows, checks, onRowChange }: {
  rows: DailyReviewWatchlistRow[];
  checks: TickerCheck[];
  onRowChange: (id: string, patch: Patch) => void;
}) {
  const [error, setError] = useState("");
  if (!rows.length) return <p className="text-sm text-muted-foreground">Keine Watchlist für diesen Tag.</p>;
  const save = async (row: DailyReviewWatchlistRow, patch: Patch) => {
    const before = { coverage_status: row.coverage_status ?? null, coverage_reason: row.coverage_reason ?? null };
    onRowChange(row.id, patch);
    const result = await updateWatchlistTickerAction(row.id, patch);
    if (result.error) {
      onRowChange(row.id, before);
      setError(result.error);
    } else setError("");
  };
  return (
    <div className="review-why">
      <div>
        <p className="review-field-label">Warum (nicht) gehandelt?</p>
        <p className="text-sm text-muted-foreground">Einmal pro Ticker anklicken. Vorausgewählt ist der System-Check, das Weekly übernimmt deine Antwort.</p>
      </div>
      {rows.map((row) => {
        const code = checks.find((check) => check.ticker === row.ticker.trim().toUpperCase())?.status;
        const system = coverageLabel(code);
        const traded = code === "G";
        const status = row.coverage_status ?? (system && system !== "Offen" && system !== "Gehandelt" ? system : null);
        const reasons = traded ? null : reasonsFor(status ?? undefined);
        const confirmed = Boolean(row.coverage_status);
        return (
          <div key={row.id} className="review-why-row" data-open={Boolean(reasons && !row.coverage_reason)}>
            <div className="review-why-head">
              <strong>{row.ticker}</strong>
              <small>{traded ? "Gehandelt" : system ? `System: ${system}` : "Kein System-Check"}{confirmed ? " · bestätigt" : ""}</small>
            </div>
            {!traded && (
              <div className="review-why-chips" role="radiogroup" aria-label={`${row.ticker} Status`}>
                {choices.map((choice) => (
                  <button key={choice} type="button" role="radio" aria-checked={status === choice}
                    data-suggested={status === choice && !confirmed ? "true" : undefined}
                    onClick={() => void save(row, confirmed && status === choice
                      ? { coverage_status: null, coverage_reason: null }
                      : { coverage_status: choice, coverage_reason: status === choice ? row.coverage_reason ?? null : null })}>
                    {choice}
                  </button>
                ))}
              </div>
            )}
            {reasons && (
              <div className="review-why-reasons" role="group" aria-label={`${row.ticker} Grund`}>
                {(row.coverage_reason && reasons.includes(row.coverage_reason) ? [row.coverage_reason] : reasons).map((reason) => (
                  <button key={reason} type="button" aria-pressed={row.coverage_reason === reason}
                    title={row.coverage_reason === reason ? "Klicken, um den Grund zu ändern" : undefined}
                    onClick={() => void save(row, { coverage_status: status, coverage_reason: row.coverage_reason === reason ? null : reason })}>
                    {reason}{row.coverage_reason === reason ? " ✕" : ""}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}
      {error && <p className="text-sm text-negative" role="alert">{error}</p>}
    </div>
  );
}
