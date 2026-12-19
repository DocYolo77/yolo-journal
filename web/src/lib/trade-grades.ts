import type { WeeklyReviewTradeRow } from "@/lib/supabase/types";

// Four trade grades, in the order the decisions are taken:
// which name (Selektion) → which day (Timing) → which moment (Entry) → what
// after the fill (Management). Selektion and Timing are decided in calm,
// before the session; Entry and Management under live pressure. The distance
// between the two halves is the execution gap made visible: knowing what to do
// versus doing it while money moves.
export const TRADE_GRADE_DIMENSIONS = [
  { field: "grade_selektion", label: "Selektion", calm: true,
    question: "Der richtige Name? Relative Stärke, Wochenchart, Potenzial. Unabhängig vom Tag." },
  { field: "grade_timing", label: "Timing", calm: true,
    question: "Der richtige Tag? Nur Daily-Chart: tightester Tag, Sweep oder Reclaim, nicht extended vom EMA10." },
  { field: "grade_entry", label: "Entry", calm: false,
    question: "Der richtige Moment am Tag? m5: ORB, VWAP, sauberer Trigger und Stop-Platzierung." },
  { field: "grade_management", label: "Management", calm: false,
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
  // Paired per trade: only trades with at least one calm and one pressure grade.
  const pairs = trades.flatMap((trade) => {
    const calm = TRADE_GRADE_DIMENSIONS.filter((d) => d.calm).map((d) => trade[d.field]).filter(Boolean).map((grade) => points[grade!]);
    const pressure = TRADE_GRADE_DIMENSIONS.filter((d) => !d.calm).map((d) => trade[d.field]).filter(Boolean).map((grade) => points[grade!]);
    return calm.length && pressure.length ? [{ calm: mean(calm)!, pressure: mean(pressure)! }] : [];
  });
  const calm = mean(pairs.map((pair) => pair.calm));
  const pressure = mean(pairs.map((pair) => pair.pressure));
  return { dimensions, calm, pressure, gap: calm != null && pressure != null ? calm - pressure : null, pairs: pairs.length };
}

const oneDecimal = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Lines for the weekly Markdown export; empty when nothing is graded. */
export function gradeDistributionLines(trades: Grades[]) {
  const result = gradeDistribution(trades);
  const lines = result.dimensions.filter((dimension) => dimension.total > 0).map((dimension) =>
    `- Notenverteilung ${dimension.label}: A ${dimension.counts.A} · B ${dimension.counts.B} · C ${dimension.counts.C} · D ${dimension.counts.D} (Ø ${gradeLabel(dimension.average)})`);
  if (result.gap != null) lines.push(`- In Ruhe entschieden (Selektion, Timing) Ø ${gradeLabel(result.calm)} · unter Druck (Entry, Management) Ø ${gradeLabel(result.pressure)} · Abstand ${oneDecimal.format(result.gap)} Noten (${result.pairs} Trades)`);
  return lines;
}
