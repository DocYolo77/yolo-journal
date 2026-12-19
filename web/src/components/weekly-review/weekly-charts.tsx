"use client";

import { useState } from "react";
import { Replay } from "@/components/daily-review/replay";
import type { Snapshot } from "@/lib/review-engine";
import type { Pack } from "@/lib/review-package";
import { visualWeeklyStart } from "@/lib/review-visuals";

export type WeeklyChart = {
  day: string;
  ticker: string;
  chart?: Pack["charts"][string];
  events: Snapshot["events"];
};

export type WeeklyEntry = {
  id: string;
  day: string;
  ticker: string;
  fill: Snapshot["events"][number];
};

export function WeeklyCharts({ charts, startDaily = false }: { charts: WeeklyChart[]; startDaily?: boolean }) {
  const [selected, setSelected] = useState(0);
  const entry = charts[selected];

  return (
    <section className="sand-review space-y-3 rounded-md border-2 border-foreground/20 bg-background p-3">
      <h3 className="font-bold">Charts der Woche</h3>
      {entry ? (
        <>
          <label className="block text-sm">
            Handelstag und Ticker
            <select className="ml-2 rounded border border-border bg-surface p-1" value={selected} onChange={(e) => setSelected(Number(e.target.value))}>
              {charts.map(({ day, ticker }, index) => (
                <option key={`${day}-${ticker}`} value={index}>{day} · {ticker}</option>
              ))}
            </select>
          </label>
          {entry.chart?.daily.length || entry.chart?.m5.length ? (
            <Replay key={`${entry.day}-${entry.ticker}`} day={entry.day} symbol={entry.ticker} chart={entry.chart} events={entry.events} cleanMarks={entry.day >= visualWeeklyStart}
              initialDaily={startDaily} fixedTimeframe={false} />
          ) : <p className="text-sm text-muted-foreground">Für diesen Ticker sind im Daily Review noch keine Kursdaten importiert.</p>}
        </>
      ) : <p className="text-sm text-muted-foreground">Für diese Woche sind noch keine Studien oder importierten Ausführungen vorhanden.</p>}
    </section>
  );
}
