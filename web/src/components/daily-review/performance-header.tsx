import { useEffect, useState } from "react";
import { saveEntryRisk } from "@/app/daily-review/feeds";
import { initialRiskUsd, type Snapshot } from "@/lib/review-engine";
import { reviewMetrics } from "@/lib/performance-metrics";
import { decimal, inPercent, inUsd, signed, tone } from "@/lib/review-visuals";
import { GradeChip } from "@/components/review/grade-chip";
import { SignedRBar } from "./risk-bars";
import { TICKER_GUIDELINE, slotState, slotTickers } from "@/lib/slots";

// Ticker slots used today against the own premarket plan (red when above it)
// and the guideline of three (amber when above it without breaking the plan).
function SlotPill({ tickers, plan }: { tickers: string[]; plan: number | null }) {
  const state = slotState(tickers.length, plan);
  const limit = plan ?? TICKER_GUIDELINE;
  const note = state === "plan" ? " · über Plan" : state === "guideline" ? " · über Richtzahl" : "";
  return <span className="review-pill" data-tone={state === "plan" ? "red" : state === "guideline" ? "amber" : undefined}
    title={[tickers.length ? `Neue Ticker heute: ${tickers.join(", ")}` : "Heute kein neuer Ticker",
      plan != null ? `Plan vor der Session: ${plan}` : "Kein Ticker-Plan gesetzt", `Richtzahl ${TICKER_GUIDELINE}`].join(" · ")}>
    Slots {tickers.length}/{limit}{note}{tickers.length ? ` · ${tickers.join(", ")}` : ""}
  </span>;
}

function RiskEntryEditor({ day, entry, onSaved, stopOnly = false }: {
  day: string; entry: Snapshot["openEntries"][number]; onSaved: () => void;
  /** Right where the R is missing: ask for the stop and nothing else. */
  stopOnly?: boolean;
}) {
  const [message, setMessage] = useState("");
  return <form className="review-inline" onSubmit={async (event) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const stop = String(values.get("stop") ?? "").trim();
    const plan = String(values.get("plan") ?? "").trim();
    setMessage("Speichert …");
    try {
      const error = await saveEntryRisk(day, entry.id, stop ? Number(stop.replace(",", ".")) : null, plan ? Number(plan) : null);
      setMessage(error ?? "Gespeichert");
      if (!error) onSaved();
    } catch { setMessage("Speichern fehlgeschlagen."); }
  }}>
    <span>{stopOnly ? `${entry.symbol}, Entry ${decimal.format(entry.price)}` : `${entry.symbol} · ${entry.price.toFixed(3)} USD`}</span>
    {entry.initial_stop === undefined && <input name="stop" aria-label={`${entry.symbol} Initialstop`} inputMode="decimal" placeholder="Initialstop USD" />}
    {!stopOnly && <select name="plan" aria-label={`${entry.symbol} geplanter Risk State`} defaultValue={entry.plannedRiskPct ?? ""}>
      <option value="">Risk State</option><option value="0.25">0,25 %</option><option value="0.5">0,5 %</option><option value="1">1 %</option>
    </select>}
    <button type="submit">Speichern</button>
    {message && <small role="status">{message}</small>}
  </form>;
}

export function PerformanceHeader({ snapshot, nlv, override, grade, guardrails, breached, plan, tickerPlan, reading, showPositions, onSaved }: {
  snapshot: Snapshot; nlv: number | null; override: number | null; grade: string;
  /** Finished text for the pill, empty = nothing to report. */
  guardrails: string; breached: boolean;
  plan: number | null; tickerPlan: number | null; reading: boolean; showPositions: boolean; onSaved: () => void;
}) {
  const [heatLimit, setHeatLimit] = useState(2);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const limit = Number(localStorage.getItem("journal-heat-limit"));
      if (limit > 0) setHeatLimit(limit);
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  const m = reviewMetrics(snapshot, nlv, plan);
  const { base, close, net, realized, positionChange, rows } = m;
  const percent = (value: number | null) => value == null || !base ? null : value / base * 100;
  const heatPct = percent(m.heat.value);
  const incompleteHeat = !m.hasPositions || m.heat.covered < rows.length;
  const heatRatio = heatPct == null ? null : heatPct / heatLimit;
  const active = m.activity;
  const gaps = m.realizedRCover.withoutStop;
  const unsigned = (text: string) => text.replace(/^\+/, "");
  const r = (value: number | null) => value == null ? "—" : `${signed.format(value)} R`;
  const width = Math.max(1, Math.abs(net ?? 0), Math.abs(realized ?? 0), Math.abs(positionChange ?? 0));
  const bars = [["Realisiert", realized], ["Offene Positionen (Δ heute)", positionChange], ["Netto", net]] as const;
  return <section className="review-performance">
    <header className="review-panel-heading">
      <h2>Performance</h2>
      <div className="review-inline">
        <span className="review-pill" title={snapshot.openingNlvSource === "Journal" ? "Schlusswert des vorherigen Handelstags aus dem Journal" : "IBKR-Schlusswert als Tagesbasis"}>Tagesbasis {base == null ? "—" : `${decimal.format(base)} USD · 1 % = ${decimal.format(base / 100)} USD`}</span>
        {base != null && override != null && Math.abs(override - Number((base / 100).toFixed(2))) > 0.00001 &&
          <span className="review-pill" data-tone="amber">Override für Sizing: {decimal.format(override)} USD</span>}
        {!reading && guardrails && <span className="review-pill" data-tone={breached ? "red" : undefined}>{guardrails}</span>}
        {!reading && grade && <GradeChip grade={grade} />}
      </div>
    </header>
    <div className="review-hero">
      <div>
        <p className="review-eyebrow">Tagesergebnis</p>
        <strong className={`review-hero-number ${tone(net)}`}>{inPercent(percent(net))}</strong>
        <p className={tone(net)}>{inUsd(net)}</p>
        <small>NLV zum Schluss {close == null ? "—" : `${decimal.format(close)} USD`}</small>
      </div>
      <div>
        <p className="review-eyebrow">Zusammensetzung</p>
        {bars.map(([label, amount]) => <div className="review-net-row" key={label}>
          <span>{label}</span>
          <span className="review-zero-bar" aria-hidden="true">
            {amount != null && amount !== 0 && <i data-negative={amount < 0} style={{ width: `${Math.abs(amount) / width * 49}%` }} />}
          </span>
          <span className={tone(amount)}>{inUsd(amount)} · {inPercent(percent(amount))}</span>
        </div>)}
      </div>
    </div>
    <div className="review-kpi-grid">
      <div className="review-kpi">
        <p className="review-eyebrow">Realisiert</p>
        <strong className={`review-kpi-number ${tone(m.realizedR)}`}>{r(m.realizedR)}</strong>
        {gaps.length > 0 && <p className="review-gap">zählt nur {m.realizedRCover.covered} von {m.realizedRCover.total} Trades, bei {[...new Set(gaps.map((lot) => lot.symbol))].join(", ")} fehlt der Initialstop</p>}
        <p>{inUsd(realized)} · {inPercent(percent(realized))}</p>
        {!reading && snapshot.local && gaps.map((lot) => <RiskEntryEditor key={lot.id} stopOnly day={snapshot.local!.day} entry={lot} onSaved={onSaved} />)}
        {/* The reading view lists every trade with its R further down. */}
        {!reading && m.closed.length > gaps.length && <div className="review-closed-trades">
          {m.closed.map((entry) => {
            const risk = initialRiskUsd(entry);
            return risk ? <div key={entry.id}><small>{entry.symbol} · {r(entry.net / risk)}</small><SignedRBar value={entry.net / risk} /></div> : null;
          })}
        </div>}
      </div>
      <div className="review-kpi">
        <p className="review-eyebrow">Offen · seit Entry</p>
        <strong className={`review-kpi-number ${tone(m.floating.value)}`}>{inPercent(percent(m.floating.value))}</strong>
        <p>{inUsd(m.floating.value)} · {rows.length} Positionen</p>
        <p>Floating R <strong className={tone(m.floatingR.value)}>{r(m.floatingR.value)}</strong> · {m.floatingR.covered}/{rows.length} mit Setup-R</p>
        <div className="review-segments" aria-hidden="true">{rows.map((row) =>
          <i key={row.symbol} data-covered={row.floatingR !== null} />)}</div>
      </div>
      <div className="review-kpi">
        <p className="review-eyebrow">Heat · ab aktuellem Kurs</p>
        <strong className="review-kpi-number">{unsigned(inPercent(heatPct))}</strong>
        <p>{unsigned(inUsd(m.heat.value))}{!incompleteHeat && heatRatio != null ? ` · ${Math.round(heatRatio * 100)} % des Limits` : ""}</p>
        {incompleteHeat && <span className="review-pill" data-tone="red">Unvollständig</span>}
        {!incompleteHeat && heatRatio != null && <div className="review-heat-track" aria-label={`Heat-Limit ${heatLimit} %`}>
          <i data-level={heatRatio < 0.6 ? "green" : heatRatio < 0.85 ? "amber" : "red"} style={{ width: `${Math.max(0, Math.min(1, heatRatio)) * 100}%` }} />
        </div>}
        <small>Limit {decimal.format(heatLimit)} % · Offenes Risiko ab Entry {unsigned(inUsd(m.entryRisk.value))} · {unsigned(inPercent(percent(m.entryRisk.value)))}</small>
      </div>
    </div>
    {showPositions && rows.length > 0 && <div className="review-positions">
      <h3>Offene Positionen</h3>
      <div className="overflow-x-auto"><table className="review-table">
        <thead><tr>{["Ticker", "Limit je Trade", "Initialrisiko gesamt", "Initialrisiko USD", "Floating", "Floating R", "Stop"].map((head) => <th key={head} scope="col">{head}</th>)}</tr></thead>
        <tbody>{rows.map((row) => (
          <tr key={row.symbol}>
            <th scope="row">{row.symbol} <small>{row.qty}</small></th>
            <td>{row.limits.length ? row.limits.map((limit) => `${decimal.format(limit)} %`).join(" / ") : "—"}</td>
            <td>{inPercent(row.initialPct).replace(/^\+/, "")} {row.offPlan !== null &&
              <span className="review-pill" data-tone={row.offPlan ? "amber" : "green"}>{row.offPlan ? "Abweichung" : "im Soll"}</span>}</td>
            <td>{row.initial == null ? <span className="review-pill" data-tone="amber">nachtragen</span> : inUsd(row.initial).replace(/^\+/, "")}</td>
            <td className={tone(row.floating)}>{inUsd(row.floating)} · {inPercent(row.floatingPct)}</td>
            <td className={tone(row.floatingR)}>{r(row.floatingR)}</td>
            <td title={row.stopSource ?? undefined}>{row.activeStop == null ? <span className="review-pill" data-tone="red">ohne aktiven Stop</span>
              : row.stopStatus === "Teilmenge" ? <span className="review-pill" data-tone="red">${decimal.format(row.activeStop)} · nur Teilmenge</span>
                : `${decimal.format(row.activeStop)} · ${row.stopStatus}`}</td>
          </tr>
        ))}</tbody>
        <tfoot><tr><th scope="row">Summe</th><td colSpan={3} /><td>{inUsd(m.floating.value)} · {inPercent(percent(m.floating.value))}</td>
          <td>{r(m.floatingR.value)} ({m.floatingR.covered}/{rows.length})</td><td /></tr></tfoot>
      </table></div>
      {!reading && snapshot.local && <details><summary>Initialstop und Risk State nachtragen</summary>
        {[...snapshot.openEntries, ...m.closed].map((entry) => <RiskEntryEditor key={entry.id} day={snapshot.local!.day} entry={entry} onSaved={onSaved} />)}
      </details>}
    </div>}
    {snapshot.local && <p className="review-performance-foot">
      <strong>Aktivität</strong> · <SlotPill tickers={slotTickers(snapshot.events)} plan={tickerPlan} /> · {active.trades} Einstiege inkl. Adds · {active.wins} Wins · {active.losses} Losses · {active.partials} Partials · {active.open} offen
      {active.breakeven ? ` · ${active.breakeven} Breakeven` : ""} · Winrate im Weekly
    </p>}
    {!reading && <p className="review-performance-foot">R = Ergebnis ÷ Initialrisiko · % = Anteil der Tagesbasis · Heat = Abstand vom aktuellen Kurs zum aktiven Stop. REPLACED zählt mit.</p>}
    {!reading && <details className="review-performance-settings"><summary>Anzeige-Einstellungen</summary>
      <label>Heat-Limit (%) <input aria-label="Heat-Limit in Prozent" type="number" step=".1" min=".1" value={heatLimit} onChange={(event) => {
        const n = event.target.valueAsNumber; if (n > 0) { setHeatLimit(n); localStorage.setItem("journal-heat-limit", String(n)); }
      }} /></label>
    </details>}
  </section>;
}
