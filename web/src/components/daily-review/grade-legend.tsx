import { gradeMeaning, reportGrades } from "@/lib/report-grades";

export function GradeLegend() {
  return <details className="text-sm text-muted-foreground">
    <summary className="cursor-pointer">Was die Noten bedeuten</summary>
    <dl className="mt-2 grid grid-cols-[2rem_1fr] gap-y-1">
      {reportGrades.map((grade) => <div key={grade} className="contents">
        <dt className="font-bold text-foreground">{grade}</dt><dd>{gradeMeaning[grade]}</dd>
      </div>)}
    </dl>
  </details>;
}
