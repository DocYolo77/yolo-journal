import type { WeeklyReviewTradeRow } from "@/lib/supabase/types";

// Four trade grades, in the order the decisions are taken:
// which name (Selektion) → which day (Timing) → which moment (Entry) → what
// after the fill (Management). The former "execution gap" computed from these
// grades is gone (2026-12-22); see lib/plan-fidelity.ts for the reason and
// for what replaced it.
export const TRADE_GRADE_DIMENSIONS = [
  { field: "grade_selektion", label: "Selektion",
    question: "Der richtige Name? Relative Stärke, Wochenchart, Potenzial. Unabhängig vom Tag." },
  { field: "grade_timing", label: "Timing",
    question: "Der richtige Tag? Nur Daily-Chart: tightester Tag, Sweep oder Reclaim, nicht extended vom EMA10. Form der EMAs: geclustert oder auseinanderlaufend?" },
  { field: "grade_entry", label: "Entry",
    question: "Der richtige Moment am Tag? m5: ORB, VWAP, sauberer Trigger und Stop-Platzierung." },
  { field: "grade_management", label: "Management",
    question: "Alles nach dem Fill: Stop, Trims, Trail, Exit." },
] as const;

export type TradeGradeField = (typeof TRADE_GRADE_DIMENSIONS)[number]["field"];
type Grades = Pick<WeeklyReviewTradeRow, TradeGradeField>;

// Timing is shown from the first visual week on and counts towards
// "vollständig bewertet" from the week after its introduction, so the
// already graded learning week KW 51 does not fall back to "open".
export const TIMING_REQUIRED_START = "2026-12-21";

/** Fields that must be set for a trade to count as fully graded in that week. */
export function requiredGradeFields(weekStart: string): TradeGradeField[] {
  return TRADE_GRADE_DIMENSIONS.map((dimension) => dimension.field)
    .filter((field) => field !== "grade_timing" || weekStart >= TIMING_REQUIRED_START);
}

const points: Record<string, number> = { A: 4, B: 3, C: 2, D: 1 };

/** Average on the A = 4 … D = 1 scale as a letter with + / −, e.g. "B−". */
export function gradeLabel(value: number | null) {
  if (value == null) return "—";
  const nearest = Math.min(4, Math.max(1, Math.round(value)));
  const letter = ({ 4: "A", 3: "B", 2: "C", 1: "D" } as Record<number, string>)[nearest];
  const rest = value - nearest;
  return letter + (rest >= 0.25 && nearest < 4 ? "+" : rest <= -0.25 && nearest > 1 ? "−" : "");
}

const mean = (values: number[]) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;

export function gradeDistribution(trades: Grades[]) {
  const dimensions = TRADE_GRADE_DIMENSIONS.map((dimension) => {
    const values = trades.map((trade) => trade[dimension.field]).filter((grade): grade is NonNullable<typeof grade> => Boolean(grade));
    const counts = { A: 0, B: 0, C: 0, D: 0 } as Record<"A" | "B" | "C" | "D", number>;
    for (const grade of values) counts[grade as keyof typeof counts]++;
    return { ...dimension, counts, total: values.length, average: mean(values.map((grade) => points[grade])) };
  });
  return { dimensions };
}

/** Lines for the weekly Markdown export; empty when nothing is graded. */
export function gradeDistributionLines(trades: Grades[]) {
  const result = gradeDistribution(trades);
  return result.dimensions.filter((dimension) => dimension.total > 0).map((dimension) =>
    `- Notenverteilung ${dimension.label}: A ${dimension.counts.A} · B ${dimension.counts.B} · C ${dimension.counts.C} · D ${dimension.counts.D} (Ø ${gradeLabel(dimension.average)})`);
}
