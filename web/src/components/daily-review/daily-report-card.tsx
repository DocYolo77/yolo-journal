"use client";

import { gradeMeaning, reportGrades } from "@/lib/report-grades";
import { intradayBerlin } from "@/lib/review-engine";
import { defaultIntraday, readIntraday, writeIntraday, type DailyHabit, type IntradayRow } from "@/lib/daily-report-card";

const fieldClass = "w-full rounded-md border border-border bg-surface px-2.5 py-2 text-sm text-foreground";

function Grade({ label, value, options, onChange }: { label: string; value: string; options: readonly string[]; onChange: (value: string) => void }) {
  return <select aria-label={label} data-grade={value} className={`${fieldClass} review-pill`} value={value} onChange={(event) => onChange(event.target.value)}>
    <option value="">—</option>
    {value && !options.includes(value) && <option value={value}>Archiv · {value}</option>}
    {options.map((grade) => <option key={grade} value={grade}>{grade} · {gradeMeaning[grade as keyof typeof gradeMeaning]}</option>)}
  </select>;
}

export function DailyFocusFields({ habits, onChange }: { habits: DailyHabit[]; onChange: (rows: DailyHabit[]) => void }) {
  return <div className="space-y-2">
    {habits.length ? habits.map((habit, index) => {
      const update = (patch: Partial<DailyHabit>) => onChange(habits.map((row, i) => i === index ? { ...row, ...patch } : row));
      return (
        <fieldset key={habit.behavior} className="grid gap-2 rounded-md border border-border p-3 sm:grid-cols-[6rem_1fr]">
          <legend className="px-1 text-sm font-semibold">{habit.behavior}</legend>
          <Grade label={`Note für ${habit.behavior}`} value={habit.grade} options={reportGrades} onChange={(grade) => update({ grade })} />
          <input aria-label={`Kommentar zu ${habit.behavior}`} placeholder="Kommentar" className={fieldClass}
            value={habit.comment} onChange={(event) => update({ comment: event.target.value })} />
        </fieldset>
      );
    }) : <p className="text-sm text-muted-foreground">Für diese Woche sind noch keine Fokus-Gewohnheiten eingetragen.</p>}
  </div>;
}

export function IntradaySegments({ value, onChange, day }: { value: string; onChange: (value: string) => void; day?: string }) {
  const { note, rows: saved } = readIntraday(value);
  const legacyTimes = ["09:30–11:00", "11:00–12:00", "12:00–14:00", "14:00–16:00"];
  const usedLegacyTemplate = legacyTimes.every((time, index) => saved?.[index]?.time === time);
  const existing = usedLegacyTemplate ? saved?.filter((row, index) => index >= legacyTimes.length || row.grade || row.comment.trim()) : saved;
  const rows = existing?.length ? existing : defaultIntraday();
  const write = (next: IntradayRow[]) => onChange(writeIntraday(note, next));
  return <div className="space-y-3">
    <div className="overflow-x-auto">
      <table className="w-full min-w-[380px] text-left text-sm">
        <thead className="bg-surface-hover"><tr><th scope="col" className="w-40 p-2">Zeitpunkt oder Zeitfenster (ET)</th><th scope="col" className="w-24 p-2">Note</th><th scope="col" className="p-2">Kommentar</th></tr></thead>
        <tbody>
          {rows.map((row, index) => {
            const update = (patch: Partial<IntradayRow>) => write(rows.map((item, i) => i === index ? { ...item, ...patch } : item));
            return <tr key={index} className="border-t border-border align-top">
              <td className="p-2"><input className={fieldClass} aria-label={`Zeitfenster ${index + 1}`} value={row.time} placeholder="z. B. 10:45"
                onChange={(event) => update({ time: event.target.value })} />
                {day && /\d:\d{2}/.test(row.time) && <small className="text-muted-foreground">{intradayBerlin(day, row.time)} DE</small>}</td>
              <td className="p-2"><Grade label={`Note für Zeitfenster ${index + 1}`} value={row.grade} options={reportGrades} onChange={(grade) => update({ grade })} /></td>
              <td className="p-2"><textarea className={fieldClass} aria-label={`Kommentar für Zeitfenster ${index + 1}`} rows={2} placeholder="Wie habe ich reagiert?"
                value={row.comment} onChange={(event) => update({ comment: event.target.value })} /></td>
            </tr>;
          })}
        </tbody>
      </table>
    </div>
    <button type="button" className="rounded border border-border px-3 py-1.5 text-sm" onClick={() => write([...rows, { time: "", grade: "", comment: "" }])}>+ Zeitfenster hinzufügen</button>
    {note && <details className="rounded border border-border p-3 text-sm">
      <summary className="cursor-pointer">Bisherige Intraday-Notiz</summary>
      <p className="mt-2 whitespace-pre-wrap">{note}</p>
    </details>}
  </div>;
}
