export type FocusGrade = "" | "A" | "B" | "C" | "D";
export type FocusDecision = "" | "bleibt" | "sitzt" | "wird ersetzt";

export type FocusHabit = {
  behavior: string;
  grade: FocusGrade;
  reflection: string;
  decision: FocusDecision;
  replacement: string;
};

export type WeeklyFocus = { habits: FocusHabit[]; learned: string; changes: string };
const divider = "\n\n--- Weekly Focus v1 ---\n";

export function emptyHabit(behavior = ""): FocusHabit {
  return { behavior, grade: "", reflection: "", decision: "", replacement: "" };
}

export function readFocus(input: string | null | undefined) {
  const value = input ?? "";
  const offset = value.indexOf(divider);
  if (offset >= 0) {
    try {
      const focus = JSON.parse(value.slice(offset + divider.length)) as WeeklyFocus;
      if (Array.isArray(focus.habits) && typeof focus.learned === "string" && typeof focus.changes === "string") {
        return { idea: value.slice(0, offset), focus };
      }
    } catch {}
  }
  return { idea: value, focus: null };
}

export function writeFocus(idea: string, focus: WeeklyFocus) {
  return idea + divider + JSON.stringify(focus);
}

const normalize = (text: string) => text.trim().toLocaleLowerCase("de").replace(/[.!?;]+$/g, "").replace(/\s+/g, " ");
const points = (text: string) => text.split(/\r?\n/).map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").trim()).filter(Boolean);

export function recurringChanges(current: string, previous: string): string[] {
  const seen = new Set(points(previous).map(normalize));
  const result = new Map<string, string>();
  for (const point of points(current)) {
    const key = normalize(point);
    if (key && seen.has(key)) result.set(key, point);
  }
  return [...result.values()];
}

export function initialFocus(previous: WeeklyFocus | null, earlier: WeeklyFocus | null): WeeklyFocus {
  const retained = (previous?.habits ?? []).filter(({ decision }) => decision !== "sitzt")
    .map(({ behavior, decision, replacement }) => decision === "wird ersetzt" ? replacement : behavior);
  const candidates = [...retained, ...recurringChanges(previous?.changes ?? "", earlier?.changes ?? "")];
  const unique = new Map<string, string>();
  const completed = new Set((previous?.habits ?? []).filter((habit) => habit.decision === "sitzt").map((habit) => normalize(habit.behavior)));
  for (const behavior of candidates) {
    const key = normalize(behavior);
    if (key && !completed.has(key) && !unique.has(key)) unique.set(key, behavior.trim());
  }
  const habits = [...unique.values()].slice(0, 4).map(emptyHabit);
  while (habits.length < 2) habits.push(emptyHabit());
  return { habits, learned: "", changes: "" };
}

export function focusMarkdown(focus: WeeklyFocus) {
  const lines: string[] = [];
  const habits = focus.habits.filter((habit) => habit.behavior.trim());
  if (habits.length) {
    lines.push("### Fokus der nächsten Wochen");
    for (const habit of habits) {
      lines.push(`- ${habit.behavior}${habit.grade ? " · " + habit.grade : ""}${habit.decision ? " · " + habit.decision : ""}`);
      if (habit.reflection.trim()) lines.push(`  ${habit.reflection}`);
      if (habit.decision === "wird ersetzt" && habit.replacement.trim()) lines.push(`  Ersatz: ${habit.replacement}`);
    }
  }
  if (focus.learned.trim()) lines.push("### Was ich diese Woche gelernt oder verbessert habe", focus.learned);
  if (focus.changes.trim()) lines.push("### Was ich ab jetzt ändere", focus.changes);
  return lines;
}
