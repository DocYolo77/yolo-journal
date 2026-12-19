import type { ReactNode } from "react";
import { gradeMeaning } from "@/lib/report-grades";

export function GradeChip({ grade }: { grade: string }) {
  return <span className="review-pill" data-grade={grade} title={gradeMeaning[grade as keyof typeof gradeMeaning] ?? grade}>{grade}</span>;
}

export type ReadingGroup = {
  title: string;
  id?: string;
  fields: Array<readonly [label: string, value: string | null | undefined]>;
  content?: ReactNode;
};

export function ReviewReading({ groups }: { groups: ReadingGroup[] }) {
  const sections = groups.map((group) => ({ ...group, fields: group.fields.filter(([, value]) => value?.trim()) }));
  const empty = sections.filter(({ fields, content }) => !fields.length && !content).map(({ title }) => title);
  return <div className="review-reading">
    {sections.filter(({ fields, content }) => fields.length || content).map(({ title, id, fields, content }) => (
      <section key={title} id={id} className="review-reading-card">
        <h2>{title}</h2>
        {content}
        <dl>{fields.map(([label, value], index) => <div key={label + index}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      </section>
    ))}
    {empty.length > 0 && <p className="review-missing">Nicht ausgefüllt: {empty.join(", ")}</p>}
  </div>;
}
