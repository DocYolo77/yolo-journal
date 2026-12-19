"use client";

import { gradeMeaning, reportGrades } from "@/lib/report-grades";
import { emptyHabit, recurringChanges, type FocusDecision, type FocusGrade, type FocusHabit, type WeeklyFocus } from "@/lib/weekly-focus";

const fieldClass = "w-full rounded-md border border-border bg-background px-3 py-2 text-sm";
const decisions: FocusDecision[] = ["bleibt", "sitzt", "wird ersetzt"];

export function WeeklyFocusEditor({ value, previous, onChange }: {
  value: WeeklyFocus;
  previous: WeeklyFocus | null;
  onChange: (value: WeeklyFocus) => void;
}) {
  const changeHabit = (index: number, patch: Partial<FocusHabit>) =>
    onChange({ ...value, habits: value.habits.map((habit, i) => i === index ? { ...habit, ...patch } : habit) });
  const repeated = recurringChanges(value.changes, previous?.changes ?? "").filter((point) =>
    !value.habits.some((habit) => habit.behavior.trim().toLocaleLowerCase("de") === point.trim().toLocaleLowerCase("de")));
  const freeSlot = value.habits.findIndex((habit) => !habit.behavior.trim());
  function promote(point: string) {
    if (freeSlot >= 0) changeHabit(freeSlot, emptyHabit(point));
    else if (value.habits.length < 4) onChange({ ...value, habits: [...value.habits, emptyHabit(point)] });
  }

  return <div className="space-y-5">
    <section className="space-y-3">
      <h3 className="text-sm font-bold">Fokus der nächsten Wochen</h3>
      {value.habits.map((habit, index) => (
        <fieldset key={index} className="space-y-3 rounded-lg border-2 border-foreground/20 bg-background p-3">
          <legend className="px-1 text-sm font-semibold">Gewohnheit {index + 1}</legend>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_8rem]">
            <label className="space-y-1 text-sm">
              <span className="block font-medium">Verhalten</span>
              <input className={fieldClass} value={habit.behavior} onChange={(e) => changeHabit(index, { behavior: e.target.value })} placeholder="Woran arbeite ich, bis es sitzt?" />
            </label>
            <label className="space-y-1 text-sm">
              <span className="block font-medium">Note diese Woche</span>
              <select className={fieldClass} value={habit.grade} data-grade={habit.grade} onChange={(e) => changeHabit(index, { grade: e.target.value as FocusGrade })}>
                <option value="">—</option>
                {reportGrades.map((grade) => <option key={grade} value={grade}>{grade} · {gradeMeaning[grade]}</option>)}
              </select>
            </label>
          </div>
          <label className="block space-y-1 text-sm">
            <span className="block font-medium">Ein Satz zur Woche</span>
            <input className={fieldClass} value={habit.reflection} onChange={(e) => changeHabit(index, { reflection: e.target.value })} />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            {decisions.map((decision) => (
              <button key={decision} type="button" aria-pressed={habit.decision === decision}
                className="rounded border border-border px-3 py-1 text-sm aria-pressed:border-accent aria-pressed:bg-accent/10"
                onClick={() => changeHabit(index, { decision: habit.decision === decision ? "" : decision })}>
                {decision === "sitzt" ? "sitzt (fliegt raus)" : decision}
              </button>
            ))}
            {value.habits.length > 2 && <button type="button" aria-label={`Gewohnheit ${index + 1} entfernen`}
              className="ml-auto text-xs text-muted-foreground hover:text-negative"
              onClick={() => onChange({ ...value, habits: value.habits.filter((_, i) => i !== index) })}>Entfernen</button>}
          </div>
          {habit.decision === "wird ersetzt" && <label className="block space-y-1 text-sm">
            <span className="block font-medium">Neues Verhalten für nächste Woche</span>
            <input className={fieldClass} value={habit.replacement} onChange={(e) => changeHabit(index, { replacement: e.target.value })} placeholder="Woran arbeite ich, bis es sitzt?" />
          </label>}
        </fieldset>
      ))}
      {value.habits.length < 4 && <button type="button" className="rounded border border-dashed border-border px-3 py-1.5 text-sm"
        onClick={() => onChange({ ...value, habits: [...value.habits, emptyHabit()] })}>+ Gewohnheit hinzufügen</button>}
    </section>
    <label className="block space-y-1 border-t-2 border-foreground/20 pt-4 text-sm">
      <span className="block font-bold">Was ich diese Woche gelernt oder verbessert habe</span>
      <textarea className={fieldClass} rows={3} value={value.learned} onChange={(e) => onChange({ ...value, learned: e.target.value })} placeholder="In Sätzen. Kleinigkeiten zählen auch." />
    </label>
    <label className="block space-y-1 text-sm">
      <span className="block font-bold">Was ich ab jetzt ändere</span>
      <textarea className={fieldClass} rows={3} value={value.changes} onChange={(e) => onChange({ ...value, changes: e.target.value })} placeholder="Welches Verhalten hat mich diese Woche etwas gekostet, und was mache ich stattdessen? Wenn sichtbar: wie viel." />
    </label>
    {repeated.length > 0 && <div className="space-y-2 rounded-md border border-border p-3 text-sm">
      <h4 className="font-semibold">Auch in der Vorwoche genannt</h4>
      {repeated.map((point) => <div key={point} className="flex flex-wrap items-center gap-2">
        <p>{point}</p>
        <button type="button" disabled={freeSlot < 0 && value.habits.length >= 4}
          className="rounded border border-border px-2 py-1 disabled:opacity-50" onClick={() => promote(point)}>In den Fokus übernehmen</button>
      </div>)}
    </div>}
  </div>;
}
