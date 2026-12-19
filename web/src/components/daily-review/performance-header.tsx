import { alternatePerformance, type Snapshot } from "@/lib/review-engine";
import { decimal, inPercent, inUsd, tone } from "@/lib/review-visuals";
import { GradeChip } from "./review-reading";

export function PerformanceHeader({ snapshot, nlv, override, grade, held, rules }: {
  snapshot: Snapshot; nlv: number | null; override: number | null; grade: string; held: number; rules: number;
}) {
  const performance = alternatePerformance(snapshot, nlv);
  const { base, close, net, realized, positionChange, percent } = performance;
  const width = Math.max(1, Math.abs(net ?? 0), Math.abs(realized ?? 0), Math.abs(positionChange ?? 0));
  const bars = [["Realisiert", realized], ["Offene Positionen (Δ heute)", positionChange], ["Netto", net]] as const;
  return <section className="review-performance">
    <header className="review-panel-heading">
      <div><p className="review-eyebrow">Daily Review</p><h2>Performance</h2></div>
      <div className="review-inline">
        <span className="review-pill">Tagesbasis {base == null ? "—" : `${decimal.format(base)} USD · 1 % = ${decimal.format(base / 100)} USD`}</span>
        {base != null && override != null && override !== Math.floor(base / 100) &&
          <span className="review-pill" data-tone="amber">Override für Sizing: {decimal.format(override)} USD</span>}
        {rules > 0 && <span className="review-pill">{held}/{rules} Guardrails eingehalten</span>}
        {grade && <GradeChip grade={grade} />}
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
  </section>;
}
