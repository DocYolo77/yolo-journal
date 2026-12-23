import { gradeMeaning } from "@/lib/report-grades";

export function GradeChip({ grade }: { grade: string }) {
  return <span className="review-pill" data-grade={grade} title={gradeMeaning[grade as keyof typeof gradeMeaning] ?? grade}>{grade}</span>;
}
