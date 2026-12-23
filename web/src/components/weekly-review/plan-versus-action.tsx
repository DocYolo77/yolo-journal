import { inUsd } from "@/lib/review-visuals";
import { missedText, type PlanFidelity, type PlanGroup } from "@/lib/plan-fidelity";

// Two rows of dots, one per entry: green closed as a win, red as a loss,
// outlined still open. Planned = the ticker had L or S that day; on days without
// any direction the whole watchlist counts.
function Row({ label, data }: { label: string; data: PlanGroup }) {
  return (
    <div className="plan-row">
      <strong>{label}</strong>
      <span className="plan-dots" role="img" aria-label={`${data.entries.length} Einstiege, ${data.wins} von ${data.closed} geschlossenen im Gewinn`}>
        {data.entries.length ? data.entries.map((entry) => (
          <i key={entry.id} data-result={entry.open ? "open" : entry.status === "Gewinn" ? "win" : entry.status === "Verlust" ? "loss" : "flat"}
            title={`${entry.ticker}, ${entry.status}`} />
        )) : <small>keine Einstiege</small>}
      </span>
      <span className="plan-count">{data.closed ? `${data.wins} von ${data.closed} im Gewinn` : "noch nichts geschlossen"}</span>
      <span className={`plan-net ${data.net > 0 ? "text-positive" : data.net < 0 ? "text-negative" : ""}`}>{data.closed ? inUsd(data.net) : "—"}</span>
    </div>
  );
}

export function PlanVersusAction({ data }: { data: PlanFidelity | null }) {
  if (!data) return null;
  const openCount = [...data.planned.entries, ...data.unplanned.entries].filter((entry) => entry.open).length;
  return (
    <div className="plan-panel">
      <h3>Plan gegen Tat</h3>
      <Row label={data.byDirection ? "Mit Plan" : "Auf der Tagesliste"} data={data.planned} />
      <Row label={data.byDirection ? "Ohne Plan" : "Nicht auf der Liste"} data={data.unplanned} />
      {data.missed.length > 0 && <div className="plan-row"><strong>Geplant und verpasst</strong><span className="plan-missed">{missedText(data)}</span></div>}
      <p>{openCount > 0 ? "Umrandete Punkte sind noch offen und nicht im Betrag enthalten. " : ""}Eine Woche ist eine kleine Stichprobe.</p>
    </div>
  );
}
