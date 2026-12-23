import { planSentence, type PlanOutcome } from "@/lib/plan-outcome";
import { sideLabel } from "@/lib/watchlist-side";

const outcomeText: Record<PlanOutcome["signal"], string> = { held: "Signal hielt", failed: "Signal scheiterte", none: "kein Signal", unknown: "ohne Ergebnis" };

// One line per session, one dot per planned ticker. The colour says what became of
// the signal, a filled dot that the trader was in it: a week of filled red and
// hollow green dots is a timing problem, not a problem of discipline.
export function PlanWeek({ days }: { days: { day: string; label: string; outcomes: PlanOutcome[] }[] }) {
  if (!days.length) return null;
  const sentence = planSentence(days.flatMap((row) => row.outcomes));
  return (
    <div className="plan-panel plan-week">
      <h3>Gingen deine Pläne auf?</h3>
      <p className="plan-line">{sentence || "Noch kein Ergebnis. Es kommt mit dem Paket nach Handelsschluss."}</p>
      <dl>
        {days.map(({ day, label, outcomes }) => (
          <div key={day}>
            <dt>{label}</dt>
            <dd>
              {outcomes.map(({ ticker, side, signal, on }) => (
                <span key={ticker} className="plan-name" data-signal={signal} data-on={on || undefined}
                  title={`${ticker} ${sideLabel[side]}: ${outcomeText[signal]}, ${on ? "dabei" : "nicht dabei"}`}>
                  <i aria-hidden="true" />{ticker}<small>{sideLabel[side]}</small>
                  <span className="sr-only">, {outcomeText[signal]}, {on ? "dabei" : "nicht dabei"}</span>
                </span>
              ))}
            </dd>
          </div>
        ))}
      </dl>
      <p>Grün: Signal hielt. Rot: gescheitert. Grau: ohne Ergebnis. Ausgefüllt heißt, du warst dabei.</p>
    </div>
  );
}
