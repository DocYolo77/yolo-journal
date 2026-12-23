"use client";

import { useState, type ReactNode } from "react";
import { GrowText } from "@/components/review/grow-text";
import { coverageLegend, coverageStatuses, missReasons, readCoverage, reasonsFor, skipReasons, writeCoverage, type CoverageData, type CoverageEdit } from "@/lib/stock-coverage";
import { entryModels } from "@/lib/daily-entry-check";

// Day cell = optional decision letter (V/S) + signal symbol, or G / · .
const decisionWord: Record<string, string> = { V: "Verpasst", S: "Skip" };
const signalWord: Record<string, string> = { B: "Im Bestand", "+": "Signal hielt", "×": "Signal gescheitert", "–": "kein Signal", "?": "kein Check" };
const cellTitle = (code: string | null) => code === null ? "nicht auf der Tages-Watchlist" : code === "G" ? "Gehandelt"
  : [decisionWord[code.length > 1 ? code[0] : ""], signalWord[code.at(-1)!]].filter(Boolean).join(" · ");
const hasCell = (row: { daily: (string | null)[] }, code: string) => row.daily.includes(code);

const input = "w-full rounded border border-border bg-background px-2 py-1 text-sm";
const percent = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 2, signDisplay: "exceptZero" });
const share = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 1 });
const download = (name: string, text: string, type: string) => {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
type SavePicker = (options: { suggestedName: string; types: { description: string; accept: Record<string, string[]> }[] }) => Promise<{
  createWritable(): Promise<{ write(file: Blob): Promise<void>; close(): Promise<void> }>;
}>;
async function saveCandidates(name: string, text: string) {
  const picker = (window as Window & { showSaveFilePicker?: SavePicker }).showSaveFilePicker;
  if (!picker) {
    download(name, text, "text/csv;charset=utf-8");
    return;
  }
  try {
    const file = await picker.call(window, { suggestedName: name, types: [{ description: "CSV", accept: { "text/csv": [".csv"] } }] });
    const output = await file.createWritable();
    await output.write(new Blob([text], { type: "text/csv;charset=utf-8" }));
    await output.close();
  } catch (error) {
    if (!(error instanceof DOMException && error.name === "AbortError")) download(name, text, "text/csv;charset=utf-8");
  }
}
const csv = (value: string | number | null | undefined) => `"${String(value ?? "").replaceAll('"', '""')}"`;

export function StockCoverage({ data, value, onChange, finding, research, discretion, filename, visual = false, reading = false }: {
  data: CoverageData;
  value: string;
  onChange: (value: string) => void;
  finding: string;
  research: string;
  discretion: string;
  filename: string;
  visual?: boolean;
  reading?: boolean;
}) {
  const { notes, settings } = readCoverage(value);
  const [validation, setValidation] = useState("");
  const change = (ticker: string, patch: CoverageEdit) => onChange(writeCoverage(notes, {
    ...settings, rows: { ...settings.rows, [ticker]: { ...settings.rows[ticker], ...patch } },
  }));
  const rows = data.leadership.map((original) => {
    const saved = settings.rows[original.ticker] ?? {};
    const status = original.status === "Gehandelt" ? original.status : saved.status ?? original.status;
    // A reason clicked in the Daily Review counts unless the week overrides it.
    const fromDaily = !saved.reason && status === original.status ? original.dailyReason : null;
    const dailyNote = status === original.status ? original.dailyNote : null;
    return { ...original, ...saved, status, reason: saved.reason || fromDaily || undefined, fromDaily: Boolean(fromDaily || dailyNote), dailyNote,
      week_pct: original.week_pct ?? saved.week_pct ?? null,
      rs_vs_qqq: original.rs_vs_qqq ?? saved.rs_vs_qqq ?? null, ems: saved.ems ?? status === "Verpasst" };
  }).sort((a, b) => (b.week_pct ?? -Infinity) - (a.week_pct ?? -Infinity) || a.ticker.localeCompare(b.ticker)).map((row, i) => ({
    ...row, rank: row.week_pct === null ? null : i + 1,
  }));
  const missed = rows.filter((row) => row.status === "Verpasst");
  const skipped = rows.filter((row) => row.status === "Skip");
  const needsReason = [...missed, ...skipped].filter((row) => !row.reason && !row.note && !row.dailyNote);
  const missedHeld = missed.filter((row) => hasCell(row, "V+")).length;
  const skipFailed = skipped.filter((row) => hasCell(row, "S×")).length;
  const skipHeld = skipped.filter((row) => hasCell(row, "S+")).length;
  const gaps = Array.from(new Set(settings.gap.split(/[\s,;]+/).filter(Boolean).map((ticker) => ticker.toUpperCase())));
  const already = gaps.filter((ticker) => data.watchlist.includes(ticker));
  const statusCounts = Object.fromEntries(coverageStatuses.map((status) => [status, rows.filter((row) => row.status === status).length]));
  const summary = { ...data, leadership: rows, status_counts: statusCounts, coverage_gap: gaps, key_finding: finding, research_question: research,
    discretion_vs_random: discretion };
  const assertCompletion = () => {
    const missing = needsReason.map((row) => row.ticker);
    setValidation([!finding.trim() ? "Hauptbefund fehlt." : "", missing.length ? `Grund fehlt bei ${missing.join(", ")}.` : ""].filter(Boolean).join(" ") || "Hauptbefund und Gründe sind vollständig.");
  };
  const days = ["Mo", "Di", "Mi", "Do", "Fr"];
  const scale = Math.max(1, ...rows.flatMap((row) => [Math.abs(row.week_pct ?? 0), Math.abs(row.rs_vs_qqq ?? 0)]));

  return <div className="space-y-4">
    {visual ? (
      <div className="review-coverage-summary">
        <div className="review-stat-row">
          {[
            ["Watchlist", String(data.watchlist.length), "Ticker der Woche"],
            ["Gehandelt", String(data.traded.length), data.traded.join(", ") || "—"],
            ["Shadowlist", String(data.shadowlist.length), "nicht gehandelt"],
            ["Selection Quality", data.selection_quality.evaluated_days ? `${data.selection_quality.hits}/${data.selection_quality.evaluated_days}` : "—", "Top-3-Treffer je auswertbarem Tag"],
            ["Entry-Treue", data.entry_fidelity.evaluated ? `${data.entry_fidelity.system}/${data.entry_fidelity.evaluated}` : "—", "Ersteinstiege am Trigger"],
          ].map(([label, value, hint]) => <div key={label} className="review-stat">
            <span>{label}</span><strong>{value}</strong><small>{hint}</small>
          </div>)}
        </div>
        <div className="review-status-bar" role="img" aria-label={coverageStatuses.map((status) => `${status} ${statusCounts[status]}`).join(", ")}>
          {coverageStatuses.filter((status) => statusCounts[status] > 0).map((status) => (
            <i key={status} data-status={status} style={{ flexGrow: statusCounts[status] }} title={`${status} ${statusCounts[status]}`} />
          ))}
        </div>
        <div className="review-chipset">
          {coverageStatuses.filter((status) => status !== "Bestand" || statusCounts[status] > 0).map((status) => <span key={status} className="review-pill" data-coverage-status={status}>{status} {statusCounts[status]}</span>)}
        </div>
        {data.imported_days < 5 && <p className="text-sm text-muted-foreground">IBKR-Import vorhanden für {data.imported_days} Tage. Die Traded-/Shadowlist-Zuordnung bleibt bei fehlenden Sessions vorläufig.</p>}
      </div>
    ) : (
    <dl className="space-y-2 rounded-md border border-border p-3 text-sm">
      {[
        ["Watchlist der Woche", data.watchlist.join(", ")],
        ["Gehandelt", data.traded.join(", ")],
        ["Shadowlist", data.shadowlist.join(", ")],
        ["Selection Quality", data.selection_quality.evaluated_days ? `${data.selection_quality.hits} von ${data.selection_quality.evaluated_days} auswertbaren Handelstagen · ${data.selection_quality.trading_days} Handelstage mit Einstieg` : "Keine vollständigen Tagesrankings"],
        ["Diskretion vs. Random", discretion || "Keine Vergleichsdaten"],
        ["Entry-Treue", data.entry_fidelity.evaluated ? `${data.entry_fidelity.system} von ${data.entry_fidelity.evaluated} geprüften Ersteinstiegen am Trigger · ${data.entry_fidelity.total - data.entry_fidelity.evaluated} offen` : "Keine auswertbaren Ersteinstiege"],
        ["Wochenstatus", coverageStatuses.map((status) => `${status} ${statusCounts[status]}`).join(" · ")],
      ].map(([label, text]) => <div key={label} className="grid gap-1 sm:grid-cols-[12rem_1fr]"><dt className="font-semibold">{label}</dt><dd className="whitespace-pre-wrap">{text || "—"}</dd></div>)}
      {data.imported_days < 5 && <p className="text-muted-foreground">IBKR-Import vorhanden für {data.imported_days} Tage. Die Traded-/Shadowlist-Zuordnung bleibt bei fehlenden Sessions vorläufig.</p>}
    </dl>
    )}
    {notes && <details className="rounded border border-border p-3 text-sm"><summary className="cursor-pointer font-semibold">Bisherige Leadership-Notizen</summary><p className="mt-2 whitespace-pre-wrap">{notes}</p></details>}
    {!reading && <label className="block text-sm font-semibold">Coverage-Lücke
      <GrowText className={input} value={settings.gap} onChange={(e) => onChange(writeCoverage(notes, { ...settings, gap: e.target.value }))}
        placeholder="Leader der Woche außerhalb deiner Watchlist" />
    </label>}
    {reading && settings.gap && <p>Coverage-Lücke · {settings.gap}</p>}
    {already.length > 0 && <p className="text-sm text-accent">Bereits auf der Wochen-Watchlist: {already.join(", ")}</p>}
    {visual ? <CoverageList rows={rows} reading={reading} change={change} /> : (
    <details className="review-fold review-coverage-table" open>
    <summary>Ticker-Tabelle</summary>
    <div className="overflow-x-auto rounded border border-border">
      <table className="w-full min-w-[970px] text-left text-sm">
        <thead className="bg-surface-hover"><tr>{["Rang", "Ticker", "Woche %", "RS vs. QQQ", "Mo–Fr", "Entry-Modelle", "Wochenstatus", "Grund", "Notiz", "EMS"].map((head) => <th scope="col" className="p-2" key={head}>{head}</th>)}</tr></thead>
        <tbody>{rows.map((row) => (
          <tr key={row.ticker} className={`border-t border-border ${row.rank && row.rank <= 10 ? "bg-accent/5" : ""}`}>
            <td className="p-2">{row.rank ?? "—"}</td><th scope="row" className="p-2">{row.ticker}</th>
            {(["week_pct", "rs_vs_qqq"] as const).map((key) => <td className="p-2" key={key}>
              {visual && row[key] != null && <span className="review-zero-bar review-rs-bar" aria-hidden="true">
                <i data-negative={row[key]! < 0} style={{ width: `${Math.abs(row[key]!) / scale * 49}%` }} /></span>}
              {reading || data.leadership.find((entry) => entry.ticker === row.ticker)?.[key] != null ? row[key] != null ? percent.format(row[key]!) + " %" : "—" :
                <input type="number" step="any" aria-label={`${row.ticker} ${key}`} className={input} value={row[key] ?? ""}
                  onChange={(e) => change(row.ticker, { [key]: e.target.value === "" ? undefined : e.target.valueAsNumber })} />}
            </td>)}
            <td className="whitespace-nowrap p-2">{visual ? <div className="review-coverage-dots">{row.daily.map((code, i) =>
              <span key={i} className="review-pill review-cell" data-decision={code === "G" || code === "B" ? code : code && code.length > 1 ? code[0] : undefined}
                data-signal={code && code !== "G" && code !== "B" ? code.at(-1) : undefined}
                data-rvol={(row.rvol[i] ?? 0) >= 1.5 ? "high" : undefined}
                title={`${days[i]} · ${cellTitle(code)}${row.rvol[i] != null ? ` · RVOL ${row.rvol[i]!.toFixed(1).replace(".", ",")}` : ""}`}>{code ?? "·"}</span>)}</div>
              : row.daily.map((day) => day ?? "·").join("  ")}</td>
            <td className="p-2">{visual && row.entries.length ? <table className="review-signal-matrix">
              <thead><tr><th scope="col">Modell</th>{days.filter((day) => row.entries.some((entry) => entry.day === day)).map((day) => <th key={day} scope="col">{day}</th>)}</tr></thead>
              <tbody>{entryModels.map((model) => <tr key={model}><th scope="row">{model}</th>
                {days.filter((day) => row.entries.some((entry) => entry.day === day)).map((day) => {
                  const entry = row.entries.find((item) => item.day === day && item.model === model);
                  const state = entry ? entry.stopped === null ? "Stop offen" : entry.stopped ? "gestoppt" : "ausgelöst" : "kein Signal";
                  return <td key={day} title={entry ? `${entry.time} ET · ${state}` : state}
                    className={entry?.stopped === true ? "text-negative" : entry?.stopped === false ? "text-positive" : "text-muted-foreground"}>{entry ? entry.stopped === null ? "?" : entry.stopped ? "×" : "●" : "·"}</td>;
                })}
              </tr>)}</tbody>
            </table> : row.entries.map((entry) => `${entry.model} (${entry.day} ${entry.time}${entry.stopped === true ? ", gestoppt" : entry.stopped === null ? ", Stop offen" : ""})`).join(", ") || "—"}</td>
            <td className="p-2">{reading ? <span className="review-pill">{row.status}</span> : <select aria-label={`${row.ticker} Wochenstatus`} className={visual ? `${input} review-pill` : input} value={row.status} disabled={row.status === "Gehandelt"} onChange={(e) => change(row.ticker, { status: e.target.value as CoverageEdit["status"], ems: undefined, reason: undefined })}>
              {coverageStatuses.filter((status) => status !== "Gehandelt" || row.status === status).map((status) => <option key={status}>{status}</option>)}
            </select>}</td>
            <td className="p-2">{reading ? row.reason : reasonsFor(row.status) && <select aria-label={`${row.ticker} Grund`} className={input} value={row.reason ?? ""} onChange={(e) => change(row.ticker, { reason: e.target.value })}>
              <option value="">{row.status === "Skip" ? "Warum nicht?" : "Grund wählen"}</option>
              {row.reason && !reasonsFor(row.status)!.includes(row.reason) && <option value={row.reason}>{row.reason}</option>}
              {reasonsFor(row.status)!.map((reason) => <option key={reason}>{reason}</option>)}
            </select>}{row.fromDaily && <small className="review-from-daily">aus dem Daily{row.dailyNote ? ` · ${row.dailyNote}` : ""}</small>}</td>
            <td className="p-2">{reading ? row.note : <GrowText aria-label={`${row.ticker} Notiz`} className={input} value={row.note ?? ""} onChange={(e) => change(row.ticker, { note: e.target.value })} />}</td>
            <td className="p-2">{reading ? row.ems ? "EMS" : "—" : visual ?
              <button type="button" className="review-pill" aria-label={`${row.ticker} EMS`} aria-pressed={row.ems} onClick={() => change(row.ticker, { ems: !row.ems })}>EMS</button> :
              <input type="checkbox" aria-label={`${row.ticker} EMS`} checked={row.ems} onChange={(e) => change(row.ticker, { ems: e.target.checked })} />}</td>
          </tr>
        ))}</tbody>
      </table>
      {!rows.length && <p className="p-3 text-sm">Keine datierten Daily-Watchlists verfügbar.</p>}
    </div>
    </details>
    )}
    {!visual && <p className="text-xs text-muted-foreground">{coverageLegend}</p>}
    <Summary visual={visual}>
    <div className="space-y-1 text-sm">
      {!visual && <h3 className="font-bold">Execution-Zusammenfassung</h3>}
      <p>{missed.map(({ rank, ticker, reason }) => `${rank ?? "–"}. ${ticker} (${reason || "Grund offen"})`).join(" · ") || "Keine verpassten Chancen."}
        {missed.length > 0 && ` · davon Signal hielt ${missedHeld}`}</p>
      {missReasons.some((reason) => missed.some((row) => row.reason === reason)) && <p>{missReasons.map((reason) => [reason, missed.filter((row) => row.reason === reason).length] as const).filter(([, count]) => count > 0).map(([reason, count]) => `${reason} ${count}`).join(" · ")}</p>}
      {skipped.length > 0 && <p>Skips: {skipped.map(({ ticker, reason }) => `${ticker} (${reason || "Grund offen"})`).join(" · ")}
        {` · Signal gescheitert ${skipFailed} (Skip bestätigt) · Signal hielt ${skipHeld} (Chance ausgelassen)`}</p>}
      {skipReasons.some((reason) => skipped.some((row) => row.reason === reason)) && <p>Kontext-Filter: {skipReasons.map((reason) => [reason, skipped.filter((row) => row.reason === reason).length] as const).filter(([, count]) => count > 0).map(([reason, count]) => `${reason} ${count}`).join(" · ")}</p>}
      <ul>{Object.entries(data.by_model).map(([model, stat]) => <li key={model}>{model}: {stat.missed} verpasst · {stat.triggered ? `${share.format(stat.stopped / stat.triggered * 100)} % gescheitert (${stat.stopped}/${stat.triggered})` : "keine Auswertung"}{stat.ambiguous ? ` · ${stat.ambiguous} offen` : ""}</li>)}</ul>
    </div>
    <div className="flex flex-wrap gap-2 text-sm">
      {!reading && !visual && <button type="button" className="rounded border border-border px-3 py-1" onClick={assertCompletion}>Abschluss prüfen</button>}
      <button type="button" className="rounded border border-border px-3 py-1" onClick={() => download(filename + "_stock_selection.json", JSON.stringify({ stock_selection: summary }, null, 2), "application/json")}>Stock Selection JSON</button>
      <button type="button" className="rounded border border-border px-3 py-1" onClick={() => void saveCandidates(filename + "_ems_candidates.csv", ["Ticker,Woche,Rang,Woche %,Grund,Notiz", ...rows.filter((row) => row.ems).map((row) => [row.ticker,filename,row.rank,row.week_pct,row.reason,row.note].map(csv).join(","))].join("\r\n"))}>EMS-Kandidaten CSV</button>
    </div>
    </Summary>
    {validation && <p role="status" className="text-sm">{validation}</p>}
  </div>;
}

// Skips, model statistics and exports: useful now and then, so folded in the visual layout.
function Summary({ visual, children }: { visual: boolean; children: ReactNode }) {
  return visual ? <details className="review-fold"><summary>Skips, Entry-Modelle und Exporte</summary><div className="space-y-3">{children}</div></details> : <>{children}</>;
}

type ListRow = Omit<CoverageData["leadership"][number], "status"> & Pick<CoverageEdit, "reason" | "note" | "ems"> & {
  status: (typeof coverageStatuses)[number]; fromDaily: boolean; rank: number | null;
};

// The names that still teach something: missed and undecided ones, plus skips
// without a reason. Everything else (traded, no signal, explained skips) sits
// behind one button together with the entry-model matrix.
function CoverageList({ rows, reading, change }: { rows: ListRow[]; reading: boolean; change: (ticker: string, patch: CoverageEdit) => void }) {
  const [all, setAll] = useState(false);
  const order: Record<string, number> = { Verpasst: 0, Offen: 1, Skip: 2, Gehandelt: 3, Bestand: 4, "Kein Signal": 5 };
  // Decided once on opening, so a row does not vanish under the cursor when it gets its answer.
  const [initial] = useState(() => new Set(rows.filter((row) => row.status === "Verpasst" || row.status === "Offen"
    || (row.status === "Skip" && !row.reason && !row.note && !row.dailyNote)).map((row) => row.ticker)));
  const open = rows.filter((row) => initial.has(row.ticker) || row.status === "Verpasst" || row.status === "Offen");
  // Nothing left to answer in the reading view: undecided names share one line.
  const unanswered = reading && !all ? open.filter((row) => row.status === "Offen" && !row.note) : [];
  const listed = (all ? [...rows] : open.filter((row) => !unanswered.includes(row))).sort((a, b) => order[a.status] - order[b.status] || (a.rank ?? 999) - (b.rank ?? 999));
  const days = ["Mo", "Di", "Mi", "Do", "Fr"];
  return <div className="coverage-list">
    <div className="review-gallery-bar">
      <h3 className="review-subhead">{all ? "Alle Ticker der Woche" : "Verpasst und offen"}</h3>
      <button type="button" className="review-link" aria-expanded={all} onClick={() => setAll(!all)}>
        {all ? "Nur verpasste und offene zeigen" : `Alle ${rows.length} mit Entry-Modellen zeigen`}</button>
    </div>
    {!listed.length && !unanswered.length && <p className="review-missing">{rows.length ? "Keine verpassten oder offenen Ticker." : "Keine datierten Daily-Watchlists verfügbar."}</p>}
    <ul>{listed.map((row) => {
      const decidable = row.status !== "Gehandelt";
      const reasons = reasonsFor(row.status);
      const modelDays = days.filter((day) => row.entries.some((entry) => entry.day === day));
      return <li key={row.ticker} data-status={row.status}>
        <div className="coverage-name">
          <strong>{row.ticker}</strong>
          <small className={row.week_pct == null ? undefined : row.week_pct > 0 ? "text-positive" : row.week_pct < 0 ? "text-negative" : undefined}
            title={row.rs_vs_qqq == null ? undefined : `Gegen QQQ ${percent.format(row.rs_vs_qqq)} %`}>{row.week_pct == null ? "" : `${percent.format(row.week_pct)} %`}</small>
        </div>
        <div className="review-coverage-dots">{row.daily.map((code, i) =>
          <span key={i} className="review-pill review-cell" data-decision={code === "G" || code === "B" ? code : code && code.length > 1 ? code[0] : undefined}
            data-signal={code && code !== "G" && code !== "B" ? code.at(-1) : undefined} data-rvol={(row.rvol[i] ?? 0) >= 1.5 ? "high" : undefined}
            title={`${days[i]}: ${cellTitle(code)}${row.rvol[i] != null ? `, RVOL ${row.rvol[i]!.toFixed(1).replace(".", ",")}` : ""}`}>{code ?? "·"}</span>)}</div>
        <div className="coverage-answer">
          {reading || !decidable ? <span className="review-pill" data-coverage-status={row.status}>{row.status}</span>
            : (["Verpasst", "Skip"] as const).map((status) => <button key={status} type="button" className="review-toggle" aria-pressed={row.status === status}
              onClick={() => change(row.ticker, { status: row.status === status ? undefined : status, ems: undefined, reason: undefined })}>{status}</button>)}
          {reading ? row.reason && <span>{row.reason}</span> : reasons && <select aria-label={`${row.ticker} Grund`} value={row.reason ?? ""} onChange={(e) => change(row.ticker, { reason: e.target.value })}>
            <option value="">{row.status === "Skip" ? "Warum nicht?" : "Grund wählen"}</option>
            {row.reason && !reasons.includes(row.reason) && <option value={row.reason}>{row.reason}</option>}
            {reasons.map((reason) => <option key={reason}>{reason}</option>)}
          </select>}
          {row.status === "Verpasst" && (reading ? row.ems && <span className="review-pill">EMS</span>
            : <button type="button" className="review-toggle" aria-label={`${row.ticker} als Easiest Money vormerken`} aria-pressed={row.ems} onClick={() => change(row.ticker, { ems: !row.ems })}>EMS</button>)}
          {row.fromDaily && <small className="review-from-daily">aus dem Daily{row.dailyNote ? `: ${row.dailyNote}` : ""}</small>}
        </div>
        {reading ? row.note && <p className="coverage-note">{row.note}</p>
          : decidable && <GrowText aria-label={`${row.ticker} Notiz`} className="coverage-note" placeholder="Notiz" value={row.note ?? ""} onChange={(e) => change(row.ticker, { note: e.target.value })} />}
        {all && modelDays.length > 0 && <table className="review-signal-matrix">
          <thead><tr><th scope="col">Entry-Modell</th>{modelDays.map((day) => <th key={day} scope="col">{day}{row.entries.find((entry) => entry.day === day)?.side === "short" ? " Short" : ""}</th>)}</tr></thead>
          <tbody>{entryModels.map((model) => <tr key={model}><th scope="row">{model === "SVWAP Reclaim" && row.entries.length > 0 && row.entries.every((entry) => entry.side === "short") ? "SVWAP Loss" : model}</th>{modelDays.map((day) => {
            const entry = row.entries.find((item) => item.day === day && item.model === model);
            const state = entry ? entry.stopped === null ? "Stop offen" : entry.stopped ? "gestoppt" : "ausgelöst" : "kein Signal";
            return <td key={day} title={entry ? `${entry.time} ET, ${state}` : state}
              className={entry?.stopped === true ? "text-negative" : entry?.stopped === false ? "text-positive" : "text-muted-foreground"}>{entry ? entry.stopped === null ? "?" : entry.stopped ? "×" : "●" : "·"}</td>;
          })}</tr>)}</tbody>
        </table>}
      </li>;
    })}</ul>
    {unanswered.length > 0 && <p className="review-missing">Ohne Antwort geblieben: {unanswered.map((row) => row.ticker).join(", ")}</p>}
    <p className="coverage-legend">{coverageLegend}{all && <><br />Entry-Modelle: ● ausgelöst · × gestoppt · ? Stop offen</>}</p>
  </div>;
}
