import { type ReactNode } from "react";
import { Sheet, SheetFold, SheetNote, SheetPart } from "@/components/review/sheet";
import { signalOutcome, type TickerCheck } from "@/lib/daily-entry-check";
import type { DailyHabit, IntradayRow } from "@/lib/daily-report-card";
import { tractionR } from "@/lib/performance-metrics";
import { isNoPlay, noPlayReason } from "@/lib/plays";
import { gradeMeaning, type ReportGrade } from "@/lib/report-grades";
import { eastern, initialRiskUsd, intradayBerlin, type Snapshot } from "@/lib/review-engine";
import { decimal, inUsd, signed, tone } from "@/lib/review-visuals";
import { RVOL_HIGH, rvolOn, rvolText } from "@/lib/rvol";
import { normalizeDecision, signalFor, signalText } from "@/lib/stock-coverage";
import type { DailyReviewWatchlistRow } from "@/lib/supabase/types";
import { sideLabel, watchedOnly } from "@/lib/watchlist-side";
import { weeklyExitLabel } from "@/lib/weekly-execution";
import { GradeChip } from "@/components/review/grade-chip";
import type { Portfolio } from "@/lib/portfolio";
import { PortfolioList, portfolioDate } from "./portfolio-list";

const clock = (stamp: string, day: string) => {
  const time = eastern(stamp);
  return time.startsWith(day) ? time.slice(11, 16) : `${time.slice(8, 10)}.${time.slice(5, 7)}.`;
};

// Every trade that was opened, reduced or closed today, one line each.
function Trades({ snapshot, day, pick }: { snapshot: Snapshot; day: string; pick: (symbol: string) => void }) {
  const lots = [...snapshot.closedEntries, ...snapshot.openEntries]
    .filter((lot) => lot.reducedToday || eastern(lot.stamp).startsWith(day))
    .sort((a, b) => a.stamp.localeCompare(b.stamp));
  if (!lots.length) return null;
  return <ul className="sheet-trades">{lots.map((lot) => {
    const exits = snapshot.events.filter((event) => event.closedEntries.includes(lot.id));
    const last = exits.at(-1);
    const open = lot.left > 1e-8;
    const risk = initialRiskUsd(lot);
    const r = open ? tractionR(lot, snapshot) : risk ? lot.net / risk : null;
    const state = !open ? last && weeklyExitLabel(last) === "Stop-Out" ? "Stop-Out" : "geschlossen" : exits.length ? "Teilverkauf, Rest offen" : "offen";
    return <li key={lot.id}><button type="button" onClick={() => pick(lot.symbol)} title={`${lot.symbol} im Chart zeigen`}>
      <strong>{lot.symbol} <small data-side={lot.qty > 0 ? "long" : "short"}>{lot.qty > 0 ? "Long" : "Short"}</small></strong>
      <span>{clock(lot.stamp, day)}{last ? `${eastern(lot.stamp).startsWith(day) ? "–" : " bis "}${clock(last.stamp, day)}` : ""}</span>
      <span>{decimal.format(lot.price)}{last ? ` → ${decimal.format(last.price)}` : ""}</span>
      <span>{state}</span>
      <b className={tone(r)}>{r == null ? risk ? "—" : "ohne Stop" : `${signed.format(r)} R`}</b>
      <span className={tone(exits.length ? lot.net : null)}>{exits.length ? inUsd(lot.net) : ""}</span>
    </button></li>;
  })}</ul>;
}

type Answer = { row: DailyReviewWatchlistRow; ticker: string; check?: TickerCheck; decision: string };

// What became of the watchlist: tickers grouped by answer, equal reasons
// together, the signal as a coloured dot. Fifteen names take six lines.
function Shadowlist({ rows, checks, held, charts, day }: {
  rows: DailyReviewWatchlistRow[]; checks: TickerCheck[]; held: Set<string>; charts: NonNullable<Snapshot["local"]>["charts"]; day: string;
}) {
  const watched = watchedOnly(rows);
  const answers: Answer[] = rows.map((row) => {
    const ticker = row.ticker.trim().toUpperCase();
    const check = checks.find((item) => item.ticker === ticker);
    const signal = signalFor(check?.status ?? "?");
    const decision = signal === "traded" ? "Gehandelt" : normalizeDecision(row.coverage_status)
      ?? (held.has(ticker) ? "Im Bestand" : watched.has(ticker) ? "Beobachtet" : signal === "none" ? "Kein Signal" : "Ohne Antwort");
    return { row, ticker, check, decision };
  });
  // The dot tells what became of the signal, for a planned trade that was taken as well.
  const name = ({ row, ticker, check, decision }: Answer) => {
    const signal = decision === "Gehandelt" ? signalOutcome(check) : signalFor(check?.status ?? "?");
    const rvol = rvolOn(charts[ticker]?.daily, day);
    const loud = rvol && rvol.value >= RVOL_HIGH;
    return <span key={row.id} className="sheet-ticker" title={[signalText[signal], rvol && `RVOL ${rvolText(rvol.value)}`].filter(Boolean).join(", ")}>
      {(decision !== "Gehandelt" || row.side) && <i data-signal={signal} aria-label={signalText[signal]} />}
      <strong>{ticker}</strong>{row.side && <small data-side={row.side}>{sideLabel[row.side]}</small>}
      {decision === "Gehandelt" && watched.has(ticker) && <small data-off-plan="">ohne Plan</small>}{loud && <small>RVOL {rvolText(rvol.value)}</small>}
    </span>;
  };
  const groups = ["Gehandelt", "Verpasst", "Skip", "Ohne Antwort", "Im Bestand", "Kein Signal", "Beobachtet"].flatMap((decision) => {
    const members = answers.filter((answer) => answer.decision === decision);
    if (!members.length) return [];
    const byReason = new Map<string, Answer[]>();
    for (const answer of members) {
      const reason = [answer.row.coverage_reason, answer.row.note?.trim()].filter(Boolean).join(". ");
      byReason.set(reason, [...byReason.get(reason) ?? [], answer]);
    }
    return [{ decision, reasons: [...byReason].sort((a, b) => b[1].length - a[1].length) }];
  });
  return <>
    <dl className="sheet-shadow">{groups.map(({ decision, reasons }) => <div key={decision}>
      <dt>{decision}</dt>
      {reasons.map(([reason, members]) => <dd key={reason}><span>{members.map(name)}</span>{reason && <em>{reason}</em>}</dd>)}
    </div>)}</dl>
    <p className="sheet-legend"><i data-signal="held" /> Signal hielt <i data-signal="failed" /> gescheitert <i data-signal="none" /> kein Signal oder Check</p>
  </>;
}

export function FocusList({ rows }: { rows: { behavior: string; grade: string; text: string }[] }) {
  return <ul className="sheet-focus">{rows.map((row) => <li key={row.behavior}>
    {row.grade ? <GradeChip grade={row.grade} /> : <span className="review-pill">–</span>}
    <div><strong>{row.behavior}</strong>{row.text.trim() && <p>{row.text}</p>}</div>
  </li>)}</ul>;
}

export type DaySheetProps = {
  day: string;
  snapshot: Snapshot;
  pick: (symbol: string) => void;
  grade: string;
  overview: string; learned: string; change: string; repeat: string; being: string; doing: string; wentWrong: string;
  tradesNotes: string; portfolio: string;
  /** Open positions at the close, or of the session before while the import is missing. */
  positions: Portfolio | null;
  plays: string[][];
  plan: string; marketContext: string | null | undefined; opportunity: string;
  personal: string; focusLevel: string; reminders: string; risk: string; tickerPlan: number | null;
  intradayNote: string; intradayRows: IntradayRow[];
  habits: DailyHabit[];
  guardrails: { label: string; status?: string; statusLabel?: string; note?: string | null }[];
  /** From 2026-12-23 on only breaches are recorded. */
  breachOnly: boolean;
  guardrailsNote: string;
  watchlist: DailyReviewWatchlistRow[];
  /** "2 von 6 geplanten Signalen hielten …", empty without directions or before the close. */
  planText: string;
  checks: TickerCheck[];
  held: Set<string>;
  coach: string;
  equity: ReactNode;
};

export function DaySheet(p: DaySheetProps) {
  const plays = p.plays.filter(([ticker, note]) => ticker?.trim() || note?.trim());
  const segments = p.intradayRows.filter((row) => row.grade || row.comment.trim());
  const broken = p.guardrails.filter((rule) => rule.status && rule.status !== "held" || rule.note?.trim());
  const held = p.guardrails.filter((rule) => rule.status === "held" || rule.status === "override").length;
  const asked = p.guardrails.filter((rule) => rule.status).length;
  const hasTrades = p.snapshot.events.length > 0;
  const watched = watchedOnly(p.watchlist).size;
  const plan = [p.plan.trim(), p.marketContext?.trim() && `## Marktumfeld\n${p.marketContext.trim()}`,
    p.opportunity.trim() && `## Opportunity Spike\n${p.opportunity.trim()}`].filter(Boolean).join("\n\n");
  return <Sheet
    main={<>
      <SheetPart id="sheet-fazit" title="Fazit">
        {p.grade && <p className="sheet-grade"><GradeChip grade={p.grade} /><span>{gradeMeaning[p.grade as ReportGrade] ?? "Note aus dem alten Raster"}</span></p>}
        <SheetNote text={p.overview} className="sheet-lead" />
        <div className="sheet-pair">
          <SheetNote label="Gelernt" text={p.learned} />
          <SheetNote label="Will ich wiederholen" text={p.repeat} />
          <SheetNote label="Ab heute ändern" text={p.change} />
          <SheetNote label="Being" text={p.being} />
          <SheetNote label="Doing" text={p.doing} />
          <SheetNote label="Was nicht gut lief" text={p.wentWrong} />
        </div>
      </SheetPart>
      {(hasTrades || p.tradesNotes.trim() || p.portfolio.trim()) && <SheetPart id="sheet-trades" title="Trades" aside={hasTrades ? "Zeiten in ET" : undefined}>
        <Trades snapshot={p.snapshot} day={p.day} pick={p.pick} />
        <SheetNote text={p.tradesNotes} />
        <SheetNote label="Portfolio Management" text={p.portfolio} />
      </SheetPart>}
      {p.positions && p.positions.rows.length > 0 && <SheetPart id="sheet-portfolio" title="Portfolio" aside={portfolioDate(p.positions, p.day)}>
        <PortfolioList portfolio={p.positions} pick={p.pick} />
      </SheetPart>}
      {plays.length > 0 && <SheetPart title="Easiest Money">
        {plays.map((row, i) => isNoPlay(row)
          ? <SheetNote key={i} label="Heute keins" text={noPlayReason(row) || "Kein Move, den ich hätte haben wollen."} />
          : <SheetNote key={i} label={row[0]} text={row[1]} />)}
      </SheetPart>}
      {segments.length + p.intradayNote.trim().length > 0 && <SheetPart title="Intraday Report Card">
        <SheetNote text={p.intradayNote} />
        {segments.map((row, i) => <div key={i} className="sheet-moment">
          <span><b>{row.time || "–"}{/\d:\d{2}/.test(row.time) ? " ET" : ""}</b>{/\d:\d{2}/.test(row.time) && <small>{intradayBerlin(p.day, row.time)} DE</small>}{row.grade && <GradeChip grade={row.grade} />}</span>
          <SheetNote text={row.comment} />
        </div>)}
      </SheetPart>}
      {plan.length > 900 ? <SheetFold id="sheet-plan" title="Premarket Plan" text={plan} />
        : plan && <SheetPart id="sheet-plan" title="Premarket Plan"><SheetNote text={plan} /></SheetPart>}
      <SheetFold id="sheet-coach" title="AI-Coaching" text={p.coach} />
    </>}
    side={<>
      {p.habits.some((row) => row.grade || row.comment.trim()) && <SheetPart title="Fokus der Woche">
        <FocusList rows={p.habits.map((row) => ({ behavior: row.behavior, grade: row.grade, text: row.comment }))} />
      </SheetPart>}
      {p.watchlist.length > 0 && <SheetPart title="Watchlist" aside={watched ? `${p.watchlist.length - watched} geplant, ${watched} beobachtet` : `${p.watchlist.length} Ticker`}>
        {p.planText && <p className="plan-line">{p.planText}</p>}
        <Shadowlist rows={p.watchlist} checks={p.checks} held={p.held} charts={p.snapshot.local?.charts ?? {}} day={p.day} />
      </SheetPart>}
      {(p.personal.trim() || p.focusLevel || p.reminders.trim()) && <SheetPart title="Morning Temperature" aside={p.focusLevel ? `Fokus ${p.focusLevel} von 5` : undefined}>
        <SheetNote text={p.personal} />
        <SheetNote label="Reminders" text={p.reminders} />
      </SheetPart>}
      {(asked > 0 || p.breachOnly || p.guardrailsNote.trim() || p.risk) && <SheetPart title="Risiko & Guardrails">
        <dl className="sheet-facts">
          {p.risk && <div><dt>Risiko je Trade</dt><dd>{p.risk.replace(".", ",")} %</dd></div>}
          {p.tickerPlan != null && <div><dt>Ticker-Plan</dt><dd>höchstens {p.tickerPlan}</dd></div>}
          {p.breachOnly ? !broken.length && <div><dt>Guardrails</dt><dd>keiner verletzt</dd></div>
            : asked > 0 && <div><dt>Guardrails</dt><dd>{held} von {p.guardrails.length} eingehalten</dd></div>}
          {broken.map((rule) => <div key={rule.label}><dt>{rule.label}</dt><dd>
            {rule.status && <span className="review-pill" data-status={rule.status}>{rule.statusLabel}</span>} {rule.note}</dd></div>)}
        </dl>
        <SheetNote text={p.guardrailsNote} />
      </SheetPart>}
    </>}
    wide={p.equity}
  />;
}
