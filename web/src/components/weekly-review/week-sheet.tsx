import type { ReactNode } from "react";
import { GradeChip } from "@/components/review/grade-chip";
import { FocusList } from "@/components/daily-review/day-sheet";
import { Sheet, SheetFold, SheetNote, SheetPart } from "@/components/review/sheet";
import type { WeeklyReviewData, WeeklyStudy } from "@/lib/data/weekly-review";
import { gradeMeaning, type ReportGrade } from "@/lib/report-grades";
import type { WeeklyFocus } from "@/lib/weekly-focus";
import { hasFocusChart } from "./weekly-mental-viz";

const weekday = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "UTC" });
const dayLabel = (day: string) => weekday.format(new Date(`${day}T12:00:00Z`));

export type WeekSheetProps = {
  grade: string; reason: string;
  focus: WeeklyFocus | null;
  regime: string | null; biasFlip: boolean | null; biasFlipText: string; course: string; leadership: string;
  problems: string; mental: string; focusLevel: string; tags: string[]; demons: { label: string; text: string }[];
  worst: { ticker: string; text: string }; repeated: boolean | null; repeatedText: string;
  best: { ticker: string; text: string }; studies: WeeklyStudy[]; ownStudies: { ticker: string; text: string | null }[]; internalize: string;
  finding: string; research: string;
  roles: { label: string; text: string }[];
  daily: WeeklyReviewData["dailyMental"];
  coach: string;
  trades: ReactNode; coverage: ReactNode; mentalChart: ReactNode;
};

export function WeekSheet(p: WeekSheetProps) {
  const habits = p.focus?.habits.filter((row) => row.behavior.trim() && (row.grade || row.reflection.trim())) ?? [];
  const next = p.focus?.habits.filter((row) => row.behavior.trim() && row.decision !== "sitzt")
    .map((row) => row.decision === "wird ersetzt" && row.replacement.trim() ? row.replacement : row.behavior) ?? [];
  const studies = [...p.studies.map((row) => ({ label: `${row.ticker}, ${dayLabel(row.day)}`, text: row.note })),
    ...p.ownStudies.filter((row) => row.ticker.trim()).map((row) => ({ label: row.ticker, text: row.text ?? "" }))].filter((row) => row.text.trim());
  const notes = p.daily.filter((row) => row.state?.trim() || row.being?.trim());
  return <Sheet
    main={<>
      <SheetPart id="week-fazit" title="Fazit">
        {p.grade && <p className="sheet-grade"><GradeChip grade={p.grade} /><span>{gradeMeaning[p.grade as ReportGrade] ?? "Note aus dem alten Raster"}</span></p>}
        <SheetNote text={p.reason} className="sheet-lead" />
        <div className="sheet-pair">
          <SheetNote label="Gelernt" text={p.focus?.learned} />
          <SheetNote label="Was ich ändere" text={p.focus?.changes} />
        </div>
      </SheetPart>
      {(p.regime || p.course.trim() || p.leadership.trim() || p.biasFlipText.trim()) && <SheetPart id="week-market" title="Markt" aside={p.regime ?? undefined}>
        <SheetNote text={p.course} />
        <SheetNote label="Leadership" text={p.leadership} />
        {(p.biasFlip != null || p.biasFlipText.trim()) && <SheetNote label="Bias-Wechsel" text={[p.biasFlip == null ? "" : p.biasFlip ? "Ja" : "Nein", p.biasFlipText.trim()].filter(Boolean).join(", ")} />}
      </SheetPart>}
      {(p.best.text.trim() || studies.length > 0 || p.internalize.trim()) && <SheetPart id="week-studies" title="Studien der Woche">
        <SheetNote label={`Bester eigener Trade${p.best.ticker.trim() ? `: ${p.best.ticker}` : ""}`} text={p.best.text} />
        {studies.map((row, i) => <SheetNote key={i} label={`Easiest Money: ${row.label}`} text={row.text} />)}
        <SheetNote label="Visuell internalisieren" text={p.internalize} />
      </SheetPart>}
      {(p.finding.trim() || p.research.trim()) && <SheetPart title="Hauptbefund">
        <SheetNote text={p.finding} />
        <SheetNote label="Research-Frage" text={p.research} />
      </SheetPart>}
      <SheetFold id="week-coach" title="AI-Coaching" text={p.coach} />
    </>}
    side={<>
      {habits.length > 0 && <SheetPart title="Fokus der Woche">
        <FocusList rows={habits.map((row) => ({ behavior: row.behavior, grade: row.grade, text: row.reflection }))} />
      </SheetPart>}
      {next.length > 0 && <SheetPart title="Nächste Woche im Fokus">
        <ul className="sheet-plain">{next.map((behavior) => <li key={behavior}>{behavior}</li>)}</ul>
      </SheetPart>}
      {(p.problems.trim() || p.mental.trim() || p.tags.length > 0 || p.demons.length > 0) && <SheetPart title="Mentales & Demons" aside={p.focusLevel ? `Fokus ${p.focusLevel.replace(".", ",")} von 5` : undefined}>
        {p.tags.length > 0 && <p className="sheet-tags">{p.tags.map((tag) => <span key={tag} className="review-pill">{tag}</span>)}</p>}
        <SheetNote label="Größte Brüche" text={p.problems} />
        <SheetNote label="Einfluss auf Entscheidungen" text={p.mental} />
        {p.demons.map((row) => <SheetNote key={row.label} label={row.label} text={row.text || "Beobachtet"} />)}
        <SheetNote label={`Worst Trade${p.worst.ticker.trim() ? `: ${p.worst.ticker}` : ""}`} text={p.worst.text} />
        {(p.repeated != null || p.repeatedText.trim()) && <SheetNote label="Wiederholung" text={[p.repeated == null ? "" : p.repeated ? "Ja" : "Nein", p.repeatedText.trim()].filter(Boolean).join(", ")} />}
      </SheetPart>}
      {p.roles.some((row) => row.text.trim()) && <SheetPart title="Rollen">
        {p.roles.map((row) => <SheetNote key={row.label} label={row.label} text={row.text} />)}
      </SheetPart>}
    </>}
    wide={<>
      {p.trades && <div id="week-trades" className="sheet-part">{p.trades}</div>}
      {p.coverage && <div id="week-selection" className="sheet-part"><h2>Stock Selection</h2>{p.coverage}</div>}
      {(p.mentalChart || notes.length > 0) && <div className="sheet-part"><h2>{hasFocusChart(p.daily) ? "Fokus (1–5) und Tagesergebnis" : "Verfassung der Woche"}</h2>{p.mentalChart}
        {notes.length > 0 && <details className="review-fold sheet-days"><summary>Notizen zur Verfassung aus den Dailies ({notes.length})</summary>
          {notes.map((row) => <div key={row.day} className="sheet-moment">
            <span><a className="review-link" href={`/daily-review?date=${row.day}`}>{dayLabel(row.day)}</a>{row.focus != null && <small>Fokus {row.focus}</small>}</span>
            <div><SheetNote text={row.state} /><SheetNote label="Being" text={row.being} /></div>
          </div>)}
        </details>}
      </div>}
    </>}
  />;
}
