import { DECEMBER_PERFORMANCE_HEADERS, DECEMBER_PERFORMANCE_NOTE, DECEMBER_THIRD_WEEK, JUNE_FIRST_WEEK } from "@/lib/weekly-performance";
import type { WeeklyReviewData } from "@/lib/data/weekly-review";

export function WeeklyPerformance({ week, days }: { week: string; days: WeeklyReviewData["dailyPerformance"] }) {
  if (week === "2026-12-14") {
    return <div className="space-y-3">
      <PerformanceTable heads={DECEMBER_PERFORMANCE_HEADERS} rows={DECEMBER_THIRD_WEEK.days} />
      <p className="text-sm text-muted-foreground">IBKR · {DECEMBER_THIRD_WEEK.asOf}. {DECEMBER_PERFORMANCE_NOTE}</p>
    </div>;
  }
  const historical = week === "2026-06-01";
  const heads = historical ? ["Tag", "IBKR USD", "Deine Daily-Review-Angabe", "Kern-Treiber"] : ["Tag", "NLV zum Close (USD)", "Tagesnote"];
  const rows = historical ? JUNE_FIRST_WEEK.days : days.map(({ day, nlv, grade }) => [
    day, nlv == null ? "—" : new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2 }).format(nlv), grade ?? "—",
  ]);
  return (
    <div className="space-y-4">
      {rows.length ? <PerformanceTable heads={heads} rows={rows} /> : <p className="text-sm text-muted-foreground">Für diese Woche sind noch keine Kennzahlen aus den Daily Reviews verfügbar.</p>}
      {historical && <>
        <PerformanceTable heads={["Metrik", "Wert", "Bemerkung"]} rows={JUNE_FIRST_WEEK.metrics} />
        <p className="text-sm text-muted-foreground">Am 05.06. weichen IBKR-Tageswert und Daily-Review-Angabe voneinander ab. Beide Werte sind wie geliefert aufgeführt.</p>
      </>}
    </div>
  );
}

function PerformanceTable({ heads, rows }: { heads: string[]; rows: string[][] }) {
  return <div className="overflow-x-auto rounded-md border-2 border-foreground/30">
    <table className="w-full border-collapse text-left text-sm">
      <thead className="bg-surface-hover"><tr>{heads.map((head) => <th key={head} scope="col" className="px-3 py-2 font-bold">{head}</th>)}</tr></thead>
      <tbody>{rows.map(([label, ...cells]) => (
        <tr key={label} className={`border-t border-border ${label === "Woche" ? "bg-surface-hover font-bold" : ""}`}>
          <th scope="row" className="px-3 py-2 font-semibold">{label}</th>
          {cells.map((cell, index) => <td key={index} className="px-3 py-2">{cell}</td>)}
        </tr>
      ))}</tbody>
    </table>
  </div>;
}
