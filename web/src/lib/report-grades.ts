export const reportGrades = ["A", "B", "C", "D"] as const;
export type ReportGrade = typeof reportGrades[number];
export const gradeMeaning: Record<ReportGrade, string> = {
  A: "Genau so, wie ich es will. Würde ich jederzeit wieder so machen.",
  B: "Im Kern richtig, kleine Abweichungen.",
  C: "Spürbar daneben, Schaden aber begrenzt.",
  D: "Klarer Bruch, genau das Muster, das ich loswerden will.",
};
/** A and B days are asked what to repeat, the others what to change. */
export const isGoodDay = (grade: string | null | undefined) => grade === "A" || grade === "B";
const tag = "\n\n--- Self Grade A–D ---\n";

export function readWeeklyGrade(raw: string | null | undefined, historical?: string | null) {
  const value = raw ?? "";
  const offset = value.lastIndexOf(tag);
  const mark = offset < 0 ? undefined : value.slice(offset + tag.length) as ReportGrade;
  const grade = mark && reportGrades.includes(mark) ? mark : "";
  return { note: offset < 0 ? value : value.slice(0, offset), grade, historical: grade ? null : historical ?? null };
}

export function writeWeeklyGrade(note: string, grade: string) {
  return grade ? note + tag + grade : note;
}
