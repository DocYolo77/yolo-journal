"use client";

import { sideLabel, type Side } from "@/lib/watchlist-side";

// Planned direction of one ticker: L or S, a second click clears it.
export function SidePick({ ticker, side, onPick }: { ticker: string; side: Side | null; onPick: (side: Side | null) => void }) {
  return (
    <span className="side-pick" role="group" aria-label={`${ticker}: geplante Richtung`}>
      {(["long", "short"] as const).map((value) => (
        <button key={value} type="button" data-side={value} aria-pressed={side === value} aria-label={`${ticker} ${sideLabel[value]}`}
          title={side === value ? `${sideLabel[value]} geplant, Klick löscht` : `${sideLabel[value]} geplant`}
          onClick={() => onPick(side === value ? null : value)}>{value === "long" ? "L" : "S"}</button>
      ))}
    </span>
  );
}
