import { useEffect, useState } from "react";
import { loadWeeklyStudyChart } from "@/app/weekly-review/actions";
import { isSessionDay, shiftTradeDate } from "@/lib/trade-date";
import { WeeklyCharts, type WeeklyChart } from "./weekly-charts";

export function StudyChart({ ticker, monday, cached, initialDay, startDaily = false }: {
  ticker: string; monday: string; cached: WeeklyChart[]; initialDay?: string; startDaily?: boolean;
}) {
  const available = cached.filter((item) => item.ticker === ticker && (item.chart?.daily.length || item.chart?.m5.length));
  const friday = shiftTradeDate(monday, 4);
  const [picked, setPicked] = useState("");
  const day = picked || initialDay || available.at(-1)?.day || friday;
  const local = available.find((item) => item.day === day);
  const key = ticker + "/" + day;
  const [result, setResult] = useState<{ key: string; chart: WeeklyChart | null }>();
  useEffect(() => {
    if (!ticker || local?.chart?.daily.length && local.chart.m5.length || result?.key === key) return;
    let active = true;
    loadWeeklyStudyChart(ticker, day)
      .then((chart) => { if (active) setResult({ key, chart }); })
      .catch(() => { if (active) setResult({ key, chart: null }); });
    return () => { active = false; };
  }, [ticker, day, key, local?.chart?.daily.length, local?.chart?.m5.length, result?.key]);

  const chart = (result?.key === key ? result.chart : undefined) ?? local;
  if (!ticker) return null;
  return <div className="space-y-2">
    <label className="block text-sm">Chart-Session
      <select className="ml-2 rounded border border-border bg-surface p-1" value={day} onChange={(e) => setPicked(e.target.value)}>
        {Array.from({ length: 5 }, (_, i) => shiftTradeDate(monday, i)).filter(isSessionDay).map((date) => <option key={date}>{date}</option>)}
      </select>
    </label>
    {chart ? <WeeklyCharts key={key} charts={[chart]} startDaily={startDaily} /> : <p className="text-sm text-muted-foreground">
      {result?.key === key ? "Für Ticker und Session sind keine Kursdaten verfügbar." : "Chart wird geladen …"}
    </p>}
  </div>;
}
