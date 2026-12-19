"use client";

import { useEffect, useState, type ComponentProps } from "react";
import { loadWeeklyStudyChart } from "@/app/weekly-review/actions";
import { Replay } from "./replay";

type ReplayProps = ComponentProps<typeof Replay>;

// Replay that copes with a ticker missing from the day's import package: the
// candles are then loaded read-only from the market-data feed for display.
// Nothing is written back; the import package stays as it was.
export function FallbackReplay({ ready = true, missingText, ...props }: ReplayProps & { ready?: boolean; missingText?: string }) {
  const { chart, symbol, day } = props;
  const has = Boolean(chart?.daily.length || chart?.m5.length);
  const key = `${symbol}/${day}`;
  const [loaded, setLoaded] = useState<{ key: string; chart: ReplayProps["chart"] | null }>();
  useEffect(() => {
    if (!ready || has || loaded?.key === key) return;
    let live = true;
    loadWeeklyStudyChart(symbol, day)
      .then((result) => { if (live) setLoaded({ key, chart: result?.chart ?? null }); })
      .catch(() => { if (live) setLoaded({ key, chart: null }); });
    return () => { live = false; };
  }, [ready, has, key, symbol, day, loaded?.key]);

  if (has) return <Replay {...props} />;
  if (!ready || loaded?.key !== key) return <p className="review-missing">Kurse für {symbol} werden geladen …</p>;
  if (!loaded.chart) return <p className="review-missing">{missingText ?? `Für ${symbol} gibt es an diesem Tag keine Kursdaten.`}</p>;
  return (
    <div>
      <Replay key={`${key}-loaded`} {...props} chart={loaded.chart} />
      <p className="review-chart-source">Kurse nachgeladen, nicht Teil des Importpakets dieses Tages.</p>
    </div>
  );
}
