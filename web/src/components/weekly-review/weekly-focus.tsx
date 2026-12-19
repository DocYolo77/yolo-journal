"use client";

import { GradePicker } from "@/components/review/grade-picker";
import { GrowText } from "@/components/review/grow-text";
import { emptyHabit, recurringChanges, type FocusDecision, type FocusGrade, type FocusHabit, type WeeklyFocus } from "@/lib/weekly-focus";

const fieldClass = "w-full";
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
      <h3 className="review-subhead">Fokus der nächsten Wochen</h3>
      {value.habits.map((habit, index) => (
        <fieldset key={index} className="review-card">
          <legend className="sr-only">Gewohnheit {index + 1}</legend>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
            <label className="space-y-1 text-sm">
              <span className="review-field-label">Gewohnheit {index + 1} · Verhalten</span>
              <GrowText className={fieldClass} value={habit.behavior} onChange={(e) => changeHabit(index, { behavior: e.target.value })} placeholder="Woran arbeite ich, bis es sitzt?" />
            </label>
            <div className="space-y-1 text-sm">
              <span className="review-field-label">Note diese Woche</span>
              <GradePicker label={`Note für Gewohnheit ${index + 1}`} value={habit.grade} onChange={(grade) => changeHabit(index, { grade: grade as FocusGrade })} />
            </div>
          </div>
          <label className="block space-y-1 text-sm">
            <span className="review-field-label">Ein Satz zur Woche</span>
            <GrowText className={fieldClass} value={habit.reflection} onChange={(e) => changeHabit(index, { reflection: e.target.value })} />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            {decisions.map((decision) => (
              <button key={decision} type="button" aria-pressed={habit.decision === decision}
                className="review-toggle"
                onClick={() => changeHabit(index, { decision: habit.decision === decision ? "" : decision })}>
                {decision === "sitzt" ? "sitzt (fliegt raus)" : decision}
              </button>
            ))}
            {value.habits.length > 2 && <button type="button" aria-label={`Gewohnheit ${index + 1} entfernen`}
              className="ml-auto text-xs text-muted-foreground hover:text-negative"
              onClick={() => onChange({ ...value, habits: value.habits.filter((_, i) => i !== index) })}>Entfernen</button>}
          </div>
          {habit.decision === "wird ersetzt" && <label className="block space-y-1 text-sm">
            <span className="review-field-label">Neues Verhalten für nächste Woche</span>
            <GrowText className={fieldClass} value={habit.replacement} onChange={(e) => changeHabit(index, { replacement: e.target.value })} placeholder="Woran arbeite ich, bis es sitzt?" />
          </label>}
        </fieldset>
      ))}
      {value.habits.length < 4 && <button type="button"
        onClick={() => onChange({ ...value, habits: [...value.habits, emptyHabit()] })}>+ Gewohnheit hinzufügen</button>}
    </section>
    <label className="block space-y-1 text-sm">
      <span className="review-field-label">Was ich diese Woche gelernt oder verbessert habe</span>
      <textarea className={fieldClass} rows={3} value={value.learned} onChange={(e) => onChange({ ...value, learned: e.target.value })} placeholder="In Sätzen. Kleinigkeiten zählen auch." />
    </label>
    <label className="block space-y-1 text-sm">
      <span className="review-field-label">Was ich ab jetzt ändere</span>
      <textarea className={fieldClass} rows={3} value={value.changes} onChange={(e) => onChange({ ...value, changes: e.target.value })} placeholder="Welches Verhalten hat mich diese Woche etwas gekostet, und was mache ich stattdessen? Wenn sichtbar: wie viel." />
    </label>
    {repeated.length > 0 && <div className="review-card text-sm">
      <h4 className="font-semibold">Auch in der Vorwoche genannt</h4>
      {repeated.map((point) => <div key={point} className="flex flex-wrap items-center gap-2">
        <p>{point}</p>
        <button type="button" disabled={freeSlot < 0 && value.habits.length >= 4}
          onClick={() => promote(point)}>In den Fokus übernehmen</button>
      </div>)}
    </div>}
  </div>;
}
