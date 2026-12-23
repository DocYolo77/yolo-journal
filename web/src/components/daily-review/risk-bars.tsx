import { signed } from "@/lib/review-visuals";

export type RBar = { key: string; label: string; sublabel?: string; value: number | null; open?: boolean; day?: string };

// fromEnd: where the strip is wider than the screen it opens at the newest entry.
export function RiskBars({ entries, onPick, fromEnd = false }: { entries: RBar[]; onPick?: (key: string) => void; fromEnd?: boolean }) {
  const scale = Math.max(1.2, ...entries.flatMap((entry) => entry.value === null ? [] : [Math.abs(entry.value)]));
  if (!entries.length) return null;
  return <div className="review-bar-scroll" data-from-end={fromEnd || undefined}><div className="review-r-bars">
    {entries.map((entry, i) => <div key={entry.key} className="review-r-column" data-new-day={i > 0 && entry.day !== entries[i - 1].day}>
      <div className="review-r-lane" aria-hidden="true">
        {entry.value !== null && <i data-negative={entry.value < 0} data-open={entry.open} data-flat={entry.value === 0}
          style={{ height: Math.max(2, Math.abs(entry.value) / scale * 46) + "%", [entry.value < 0 ? "top" : "bottom"]: "50%" }} />}
      </div>
      {onPick ? <button type="button" onClick={() => onPick(entry.key)}>{entry.label}</button> : <strong>{entry.label}</strong>}
      <span>{entry.value == null ? "R —" : `${signed.format(entry.value)} R`}{entry.open ? " · offen" : ""}</span>
      <small>{entry.sublabel}</small>
    </div>)}
  </div></div>;
}

export function SignedRBar({ value }: { value: number }) {
  const lo = Math.min(-2, Math.floor(value));
  const hi = Math.max(4, Math.ceil(value));
  const point = (r: number) => (r - lo) / (hi - lo) * 100;
  return <div className="review-r-meter" aria-label={`${signed.format(value)} R, Initialstop bei −1 R`}>
    <div><i data-negative={value < 0} style={{ insetInlineStart: `${point(Math.min(value, 0))}%`, width: `${Math.abs(point(value) - point(0))}%` }} />
      <b style={{ insetInlineStart: `${point(-1)}%` }} /></div>
    <span>{lo} R</span><span>−1 R am Stop</span><span>+{hi} R</span>
  </div>;
}
