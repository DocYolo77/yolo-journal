import { entryModels, type DailyEntryChecks } from "@/lib/daily-entry-check";
import { berlinTime, eastern, type Snapshot } from "@/lib/review-engine";
import { signed } from "@/lib/review-visuals";
import { weeklyExitLabel } from "@/lib/weekly-execution";
import { signalFor, signalSymbol, signalText } from "@/lib/stock-coverage";

// System entry-check codes shown as signal outcomes (the decision is clicked separately).
export const coverageLabels: Record<string, string> = {
  G: "Gehandelt", V: "Signal hielt", F: "Signal gescheitert", S: "Kein Signal (Top 3)", x: "Kein Signal", "?": "Kein Check", "·": "Außerhalb der Watchlist",
};

export function ExecutionTimeline({ snapshot, pick }: { snapshot: Snapshot; pick: (symbol: string) => void }) {
  const rows = new Map<string, Array<{ event: Snapshot["events"][number]; offset: number; number: number }>>();
  const counts = new Map<string, number>();
  const eligible = [...snapshot.openEntries, ...snapshot.closedEntries];
  for (const event of snapshot.events) {
    const number = (counts.get(event.symbol) ?? 0) + 1;
    counts.set(event.symbol, number);
    const [hour, min, sec] = eastern(event.stamp).slice(11).split(":").map(Number);
    const elapsed = hour * 60 + min + sec / 60 - 570;
    if (elapsed < 0 || elapsed > 390) continue;
    const list = rows.get(event.symbol) ?? [];
    list.push({ event, number, offset: elapsed / 390 });
    rows.set(event.symbol, list);
  }
  if (!rows.size) return null;
  return <div className="review-timeline overflow-x-auto" aria-label="Ausführungen während der regulären US-Session">
    <div className="review-timeline-inner">
      <div className="review-timeline-scale"><b>ET</b>{["09:30", "11:00", "12:30", "14:00", "16:00"].map((time, i) =>
        <small key={time} style={{ insetInlineStart: `${[0, 90, 180, 270, 390][i] / 390 * 100}%` }}>{time}</small>)}</div>
      {[...rows].map(([symbol, markers]) => <div key={symbol} className="review-timeline-row">
        <strong>{symbol}</strong><div className="review-timeline-track">
          {markers.map(({ event, number, offset }, i) => {
            const lot = eligible.find((entry) => entry.id === event.id);
            const usd = event.realized || (lot?.closedAt ? lot.net : 0);
            const stop = weeklyExitLabel(event) === "Stop-Out";
            return <button type="button" className="review-pill" data-tone={usd > 0 ? "green" : usd < 0 ? "red" : undefined} key={event.id}
              title={`${symbol} · ${weeklyExitLabel(event)} · ${eastern(event.stamp).slice(11)} ET · ${berlinTime(event.stamp)} DE`}
              onClick={() => pick(symbol)} style={{ insetInlineStart: `${Math.max(1.6, Math.min(98.4, offset * 100))}%`,
                insetBlockStart: `${8 + (i % 2) * 18}px` }}>{stop ? "×" : number}</button>;
          })}
        </div>
      </div>)}
    </div>
  </div>;
}

export function EntryCheckGrid({ checks }: { checks: DailyEntryChecks }) {
  return <div className="review-entry-check">
    {checks.items.map(({ ticker, status, entries, fidelity, complete }) => <details key={ticker} className="review-kpi">
      <summary><strong>{ticker}</strong> <span className="review-pill" data-signal={signalFor(status)} title={coverageLabels[status]}>{signalSymbol[signalFor(status)]} {signalText[signalFor(status)]}</span>
        {fidelity && <small className="review-pill">{fidelity}</small>}</summary>
      <ul className="space-y-1 text-sm">{entryModels.map((model) => {
        const entry = entries.find((item) => item.model === model);
        return <li key={model}><strong>{model}</strong> · {entry ? `${entry.time} ET · ${signed.format(entry.level).replace(/^\+/, "")} USD · ${entry.stops.map((stop) =>
          `${stop.reference}: ${stop.stopped === null ? "offen" : stop.stopped ? "gerissen" : "gehalten"}`).join(" / ")}` : complete ? "kein Trigger" : "Kursdaten unvollständig"}</li>;
      })}</ul>
    </details>)}
  </div>;
}
