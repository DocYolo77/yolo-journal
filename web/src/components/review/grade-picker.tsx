"use client";

import { gradeMeaning, reportGrades } from "@/lib/report-grades";

// A–D as four tappable chips instead of a dropdown. One click sets the
// grade, a second click on the same chip clears it. A grade that is not
// A–D (archived free text) stays visible as an extra chip.
export function GradePicker({
  label,
  value,
  onChange,
  options = reportGrades,
  size = "md",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options?: readonly string[];
  size?: "sm" | "md";
}) {
  return (
    <div className="review-grades" role="radiogroup" aria-label={label} data-size={size}>
      {value && !options.includes(value) && (
        <span className="review-pill" title="Archivwert">Archiv · {value}</span>
      )}
      {options.map((grade) => (
        <button
          key={grade}
          type="button"
          role="radio"
          aria-checked={value === grade}
          data-grade={value === grade ? grade : undefined}
          title={gradeMeaning[grade as keyof typeof gradeMeaning] ?? grade}
          onClick={() => onChange(value === grade ? "" : grade)}
        >
          {grade}
        </button>
      ))}
    </div>
  );
}
