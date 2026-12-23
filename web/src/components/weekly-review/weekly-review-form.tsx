"use client";

import { splitWeeklyArchive, type ArchiveSection } from "@/lib/weekly-archive";
import { weeklyPerformanceMarkdown, weeklyPerformanceMetrics, type WeeklyStatistics } from "@/lib/weekly-statistics";
import { coverageMarkdown, type CoverageData } from "@/lib/stock-coverage";
import { StockCoverage } from "./stock-coverage";
import { GradeLegend } from "@/components/daily-review/grade-legend";
import { WeekSheet } from "./week-sheet";
import { RichText } from "@/components/review/rich-text";
import { richPreview } from "@/lib/rich-text";
import { visualWeeklyStart } from "@/lib/review-visuals";
import { WeeklyMentalVisuals, comparedWeeks, hasFocusChart, type DemonWeek } from "./weekly-mental-viz";
import "@/components/daily-review/sand.css";
import { gradeMeaning, readWeeklyGrade, reportGrades, writeWeeklyGrade } from "@/lib/report-grades";
import { initialFocus, readFocus, writeFocus, type WeeklyFocus } from "@/lib/weekly-focus";
import { WeeklyFocusEditor } from "./weekly-focus";
import { WeeklyPerformance } from "./weekly-performance";
import type { WeeklyStudy, WeeklyReviewData } from "@/lib/data/weekly-review";
import { weeklyExitLabel } from "@/lib/weekly-execution";
import { Replay } from "@/components/daily-review/replay";
import { joinWeeklyTradeNotes, splitWeeklyTradeNotes } from "@/lib/weekly-trade-notes";
import { berlinTime, eastern } from "@/lib/review-engine";
import type { WeeklyChart, WeeklyEntry } from "./weekly-charts";
import { StudyChart } from "./study-chart";
import { GrowText } from "@/components/review/grow-text";
import { TRADE_GRADE_DIMENSIONS, requiredGradeFields, type TradeGradeField } from "@/lib/trade-grades";
import { TradeReview } from "./trade-review";
import { planFidelity, planFidelityLines } from "@/lib/plan-fidelity";
import { Chapter } from "@/components/review/chapter";
import { SectionNav } from "@/components/review/section-nav";
import { GradePicker } from "@/components/review/grade-picker";
import { ReviewTimer } from "@/components/review/review-timer";
import { createContext, useCallback, useContext, useMemo, useRef, useState, useTransition } from "react";
import type {
  WeeklyRegime,
  WeeklyReviewDemonRow,
  WeeklyReviewMissedRow,
  WeeklyReviewRow,
  WeeklyReviewTradeRow,
} from "@/lib/supabase/types";
import { normalizeTicker, parseFocusLevel } from "@/lib/validation/daily-review";
import {
  WEEKLY_DEMON_ITEMS,
  WEEKLY_MENTAL_TAGS,
  WEEKLY_MISSED_LEITFRAGEN,
  WEEKLY_PROZESS_VS_ERGEBNIS_OPTIONS,
  WEEKLY_REGIME_OPTIONS,
  WEEKLY_SHADOW_TEXTS,
  WEEKLY_TRADE_GRADE_OPTIONS,
  WEEKLY_TRADE_SEITE_OPTIONS,
} from "@/lib/validation/weekly-review";
import {
  addMissedCardAction,
  addWeeklyTradeCardAction,
  getWeeklyMarkdownExportAction,
  removeMissedCardAction,
  removeWeeklyTradeCardAction,
  setDemonStateAction,
  updateMissedCardAction,
  updateWeeklyReviewFieldsAction,
  updateWeeklyTradeCardAction,
} from "@/app/weekly-review/actions";

// Weekly Review v2 — one page, autosave every 800ms per field, no submit
// button. Same architecture as components/daily-review/daily-review-form.tsx
// (deliberately not shared code — each page owns its own small field
// primitives, matching this codebase's existing convention).

type SaveStatus = "idle" | "saving" | "saved" | "error";

const SaveStatusContext = createContext<{
  reportSaving: () => void;
  reportDone: (error: string | null) => void;
} | null>(null);

function useReportSave() {
  const ctx = useContext(SaveStatusContext);
  if (!ctx) throw new Error("useReportSave must be used inside WeeklyReviewForm");
  return ctx;
}

function useSaveStatusState() {
  const [inFlight, setInFlight] = useState(0);
  const [lastError, setLastError] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const reportSaving = useCallback(() => {
    setLastError(null);
    setInFlight((n) => n + 1);
  }, []);

  const reportDone = useCallback((error: string | null) => {
    setInFlight((n) => Math.max(0, n - 1));
    if (error) {
      setLastError(error);
    } else {
      setJustSaved(true);
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
      savedTimerRef.current = setTimeout(() => setJustSaved(false), 2000);
    }
  }, []);

  const status: SaveStatus = lastError ? "error" : inFlight > 0 ? "saving" : justSaved ? "saved" : "idle";
  return { status, error: lastError, reportSaving, reportDone };
}

function SaveStatusIndicator({ status, error }: { status: SaveStatus; error: string | null }) {
  if (status === "idle") return <span className="review-save">&nbsp;</span>;
  const label = status === "saving" ? "Speichert…" : status === "error" ? error ?? "Fehler beim Speichern" : "Gespeichert";
  return <span className="review-save" data-state={status} role="status">{label}</span>;
}

const DEBOUNCE_MS = 800;

function ShadowTextarea({
  value,
  onChange,
  placeholder,
  rows = 4,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  rows?: number;
}) {
  return (
    <textarea
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      rows={rows}
      className="w-full resize-y"
    />
  );
}

const inputClass = "w-full";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="review-field-label">{label}</label>
      {children}
    </div>
  );
}

function Block({ title, children, id, step, done, auto, optional, summary, defaultOpen }: {
  title: string;
  children: React.ReactNode;
  id?: string;
  step?: number;
  done?: boolean;
  auto?: boolean;
  optional?: boolean;
  summary?: React.ReactNode;
  defaultOpen?: boolean;
}) {
  return (
    <Chapter id={id ?? `weekly-block-${title.split(" ")[0].replace(".", "")}`} step={step} title={title} done={done} auto={auto}
      optional={optional} summary={summary} defaultOpen={defaultOpen}>
      {children}
    </Chapter>
  );
}

const clip = (value: string | null | undefined, length = 110) => {
  const text = (value ?? "").replace(/\s+/g, " ").trim();
  return text.length > length ? text.slice(0, length - 1) + "…" : text;
};

function ChartLinkPreview({ url }: { url: string }) {
  if (!url) return null;
  return (
    <a href={url} target="_blank" rel="noreferrer" className="text-xs text-accent hover:underline">
      Chart öffnen ↗
    </a>
  );
}

function ToggleYesNo({ value, onChange }: { value: boolean | null; onChange: (next: boolean) => void }) {
  return (
    <div className="flex gap-1">
      {([
        ["Ja", true],
        ["Nein", false],
      ] as const).map(([label, option]) => (
        <button
          key={label}
          type="button"
          aria-pressed={value === option}
          onClick={() => onChange(option)}
          className={`review-toggle rounded-md border px-2 py-1 text-xs transition-colors ${
            value === option
              ? "border-accent bg-accent/10 text-accent"
              : "border-border text-muted-foreground hover:border-accent/40 hover:text-foreground"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

// Helpers below accept an explicit context value instead of relying on
// the Provider being mounted yet — same reasoning as
// daily-review-form.tsx's identical helpers.
function useAutosaveTextWithContext(
  initialValue: string,
  save: (value: string) => Promise<{ error: string | null }>,
  ctx: { reportSaving: () => void; reportDone: (error: string | null) => void }
) {
  const [value, setValue] = useState(initialValue);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const onChange = useCallback(
    (next: string) => {
      setValue(next);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        ctx.reportSaving();
        void save(next).then((result) => ctx.reportDone(result.error));
      }, DEBOUNCE_MS);
    },
    [save, ctx]
  );

  return [value, onChange] as const;
}

function useAutosaveNumberWithContext(
  initialValue: number | null,
  save: (value: number | null) => Promise<{ error: string | null }>,
  parse: (raw: string) => { value: number | null; error?: string },
  ctx: { reportSaving: () => void; reportDone: (error: string | null) => void }
) {
  const [raw, setRaw] = useState(initialValue === null ? "" : String(initialValue));
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const onChange = useCallback(
    (next: string) => {
      setRaw(next);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        const parsed = parse(next);
        ctx.reportSaving();
        if (parsed.error) {
          ctx.reportDone(parsed.error);
          return;
        }
        void save(parsed.value).then((result) => ctx.reportDone(result.error));
      }, DEBOUNCE_MS);
    },
    [save, parse, ctx]
  );

  return [raw, onChange] as const;
}

/** Instant (undebounced) save for discrete clicks — a Ja/Nein toggle where clicking the active option again resets to null. */
function useInstantBooleanWithContext(
  initialValue: boolean | null,
  save: (value: boolean | null) => Promise<{ error: string | null }>,
  ctx: { reportSaving: () => void; reportDone: (error: string | null) => void }
) {
  const [value, setValue] = useState(initialValue);
  const onToggle = useCallback(
    (next: boolean) => {
      const resolved = value === next ? null : next;
      setValue(resolved);
      ctx.reportSaving();
      void save(resolved).then((result) => ctx.reportDone(result.error));
    },
    [value, save, ctx]
  );
  return [value, onToggle] as const;
}

type WeeklyTradeField =
  | "ticker"
  | "seite"
  | "setup"
  | "trigger_tactic"
  | "verlauf"
  | "grade_selektion"
  | "grade_timing"
  | "grade_entry"
  | "grade_management"
  | "prozess_vs_ergebnis"
  | "chart_url";

function WeeklyTradeCard({
  trade,
  tickerSuggestions,
  onUpdate,
  onRemove,
  withTiming = false,
  compact = false,
}: {
  trade: WeeklyReviewTradeRow;
  withTiming?: boolean;
  /** Inside the deck: ticker, side and grades are already on the card above. */
  compact?: boolean;
  tickerSuggestions: string[];
  onUpdate: (id: string, patch: Partial<WeeklyReviewTradeRow>) => void;
  onRemove?: (id: string) => void;
}) {
  const { reportSaving, reportDone } = useReportSave();
  const timersRef = useRef<Partial<Record<string, ReturnType<typeof setTimeout>>>>({});

  const handleFieldChange = useCallback(
    (field: WeeklyTradeField, value: string) => {
      const normalized = field === "ticker" ? normalizeTicker(value) : value;
      // Every field but ticker persists "" as null — the enum-select
      // columns (seite/grade_*/prozess_vs_ergebnis) have a check
      // constraint that rejects an empty string outright.
      const patchValue = field === "ticker" ? normalized : normalized || null;
      onUpdate(trade.id, { [field]: patchValue } as Partial<WeeklyReviewTradeRow>);
      const timers = timersRef.current;
      const existing = timers[field];
      if (existing) clearTimeout(existing);
      timers[field] = setTimeout(() => {
        reportSaving();
        void updateWeeklyTradeCardAction(trade.id, { [field]: patchValue }).then((result) => reportDone(result.error));
      }, DEBOUNCE_MS);
    },
    [trade.id, onUpdate, reportSaving, reportDone]
  );

  const { recap, assessment } = splitWeeklyTradeNotes(trade.verlauf);

  return (
    <div className={compact ? "deck-notes" : "review-card"}>
      {!compact && <div className="flex items-center justify-between gap-2">
        <input
          list={`weekly-ticker-suggestions-${trade.id}`}
          defaultValue={trade.ticker}
          onChange={(e) => handleFieldChange("ticker", e.target.value)}
          placeholder="Ticker"
          className="w-32 rounded-md border border-border bg-surface px-2 py-1 text-sm font-medium uppercase text-foreground focus:border-accent focus:outline-none"
        />
        <datalist id={`weekly-ticker-suggestions-${trade.id}`}>
          {tickerSuggestions.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
        {onRemove && <button type="button" onClick={() => onRemove(trade.id)} className="text-xs text-muted-foreground hover:text-negative">
          Karte entfernen
        </button>}
      </div>}

      {onRemove && (
        <div>
          <Field label="Chart-Link">
            <input
              type="url"
              defaultValue={trade.chart_url ?? ""}
              onChange={(e) => handleFieldChange("chart_url", e.target.value)}
              placeholder="https://www.tradingview.com/x/..."
              className={inputClass}
            />
          </Field>
          <ChartLinkPreview url={trade.chart_url ?? ""} />
        </div>
      )}

      {!compact && <Field label="Seite">
        <select defaultValue={trade.seite ?? ""} onChange={(e) => handleFieldChange("seite", e.target.value)} className={inputClass}>
          <option value="">—</option>
          {WEEKLY_TRADE_SEITE_OPTIONS.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </Field>}

      <Field label="Struktur / Setup">
        <GrowText defaultValue={trade.setup ?? ""} onChange={(e) => handleFieldChange("setup", e.target.value)} className={inputClass} />
      </Field>

      <Field label="Trigger / Taktik">
        <GrowText
          defaultValue={trade.trigger_tactic ?? ""}
          onChange={(e) => handleFieldChange("trigger_tactic", e.target.value)}
          className={inputClass}
        />
      </Field>

      <Field label="Was ist passiert (Entry, Adds, Management, Exit)">
        <ShadowTextarea value={recap} onChange={(v) => handleFieldChange("verlauf", joinWeeklyTradeNotes(v, assessment))} placeholder="" />
      </Field>

      <section className="review-card-section">
        <h4 className="review-subhead">Beurteilung mit Abstand</h4>
        <Field label="Mein Rückblick zum Wochenschluss">
          <ShadowTextarea value={assessment} onChange={(v) => handleFieldChange("verlauf", joinWeeklyTradeNotes(recap, v))} placeholder="" />
        </Field>
        {!compact && <div className="review-trade-grade-grid">
          {TRADE_GRADE_DIMENSIONS.filter(({ field }) => field !== "grade_timing" || withTiming || trade.grade_timing).map(({ field, label, question }) => (
            <div key={field}>
              <span className="review-field-label" title={question}>Grade {label}</span>
              <GradePicker label={`Grade ${label}`} value={trade[field] ?? ""} options={WEEKLY_TRADE_GRADE_OPTIONS} onChange={(value) => handleFieldChange(field, value)} />
            </div>
          ))}
        </div>}

        <Field label="Prozess vs. Ergebnis">
          <select
            defaultValue={trade.prozess_vs_ergebnis ?? ""}
            onChange={(e) => handleFieldChange("prozess_vs_ergebnis", e.target.value)}
            className={inputClass}
          >
            <option value="">—</option>
            {WEEKLY_PROZESS_VS_ERGEBNIS_OPTIONS.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </Field>

      </section>

    </div>
  );
}

type MissedField = "ticker" | "chart_url" | "text";

function MissedCard({
  card,
  tickerSuggestions,
  onUpdate,
  onRemove,
}: {
  card: WeeklyReviewMissedRow;
  tickerSuggestions: string[];
  onUpdate: (id: string, patch: Partial<WeeklyReviewMissedRow>) => void;
  onRemove: (id: string) => void;
}) {
  const { reportSaving, reportDone } = useReportSave();
  const timersRef = useRef<Partial<Record<string, ReturnType<typeof setTimeout>>>>({});

  const handleFieldChange = useCallback(
    (field: MissedField, value: string) => {
      const normalized = field === "ticker" ? normalizeTicker(value) : value;
      const patchValue = field === "ticker" ? normalized : normalized || null;
      onUpdate(card.id, { [field]: patchValue } as Partial<WeeklyReviewMissedRow>);
      const timers = timersRef.current;
      const existing = timers[field];
      if (existing) clearTimeout(existing);
      timers[field] = setTimeout(() => {
        reportSaving();
        void updateMissedCardAction(card.id, { [field]: patchValue }).then((result) => reportDone(result.error));
      }, DEBOUNCE_MS);
    },
    [card.id, onUpdate, reportSaving, reportDone]
  );

  return (
    <div className="review-card">
      <div className="flex items-center justify-between gap-2">
        <input
          list={`missed-ticker-suggestions-${card.id}`}
          defaultValue={card.ticker}
          onChange={(e) => handleFieldChange("ticker", e.target.value)}
          placeholder="Ticker"
          className="w-32 rounded-md border border-border bg-surface px-2 py-1 text-sm font-medium uppercase text-foreground focus:border-accent focus:outline-none"
        />
        <datalist id={`missed-ticker-suggestions-${card.id}`}>
          {tickerSuggestions.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
        <button type="button" onClick={() => onRemove(card.id)} className="text-xs text-muted-foreground hover:text-negative">
          Karte entfernen
        </button>
      </div>
      <Field label="Chart-Link">
        <input
          type="url"
          defaultValue={card.chart_url ?? ""}
          onChange={(e) => handleFieldChange("chart_url", e.target.value)}
          placeholder="https://www.tradingview.com/x/..."
          className={inputClass}
        />
      </Field>
      <ChartLinkPreview url={card.chart_url ?? ""} />
      <Field label="Text">
        <ShadowTextarea value={card.text ?? ""} onChange={(v) => handleFieldChange("text", v)} placeholder="" />
      </Field>
    </div>
  );
}

function DemonRow({
  reviewId,
  demonKey,
  label,
  current,
  onChange,
  visual = false,
  mode = "full",
}: {
  reviewId: string;
  demonKey: string;
  label: string;
  current: { aktiv: boolean; text: string };
  onChange: (key: string, next: { aktiv: boolean; text: string }) => void;
  visual?: boolean;
  mode?: "full" | "chip" | "text";
}) {
  const { reportSaving, reportDone } = useReportSave();
  const textTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  function toggleAktiv() {
    const next = { aktiv: !current.aktiv, text: current.text };
    onChange(demonKey, next);
    reportSaving();
    void setDemonStateAction(reviewId, demonKey, next.aktiv, next.text || null).then((result) => reportDone(result.error));
  }

  function handleText(value: string) {
    onChange(demonKey, { aktiv: current.aktiv, text: value });
    if (textTimerRef.current) clearTimeout(textTimerRef.current);
    textTimerRef.current = setTimeout(() => {
      reportSaving();
      void setDemonStateAction(reviewId, demonKey, current.aktiv, value || null).then((result) => reportDone(result.error));
    }, DEBOUNCE_MS);
  }

  if (mode === "chip") {
    return <button type="button" className="review-toggle" aria-pressed={current.aktiv} onClick={toggleAktiv}>{label}</button>;
  }
  if (mode === "text") {
    return <label className="review-demon-text">
      <span>{label}</span>
      <GrowText value={current.text} onChange={(e) => handleText(e.target.value)} placeholder="Wo / wie" className={inputClass} />
    </label>;
  }
  return (
    <div className="review-card">
      {visual ? <button type="button" className="review-pill" data-tone={current.aktiv ? "amber" : undefined}
        aria-pressed={current.aktiv} onClick={toggleAktiv}>{label}</button> : <label className="flex items-center gap-2 text-sm text-foreground">
        <input type="checkbox" checked={current.aktiv} onChange={toggleAktiv} className="h-4 w-4" />
        {label}
      </label>}
      <GrowText value={current.text} onChange={(e) => handleText(e.target.value)} placeholder="Wo / wie" className={inputClass} />
    </div>
  );
}

function RoleRow({
  label,
  value,
  text,
  onValueChange,
  onTextChange,
}: {
  label: string;
  value: boolean | null;
  text: string;
  onValueChange: (next: boolean) => void;
  onTextChange: (next: string) => void;
}) {
  return (
    <div className="review-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-semibold text-foreground">{label}</span>
        <ToggleYesNo value={value} onChange={onValueChange} />
      </div>
      <GrowText value={text} onChange={(e) => onTextChange(e.target.value)} placeholder={WEEKLY_SHADOW_TEXTS.rolleWarum} className={inputClass} />
    </div>
  );
}

export function WeeklyReviewForm({
  review,
  trades: initialTrades,
  missed: initialMissed,
  demons: initialDemons,
  tickerSuggestions,
  studies,
  charts,
  entries,
  dailyMental,
  dailyPerformance,
  statistics,
  coverage,
  previousFocus,
  earlierFocus,
  demonHistory,
  dailyWatchlists,
  dailyLearnings = [],
  reviewSeconds = 0,
}: {
  dailyLearnings?: WeeklyReviewData["dailyLearnings"];
  reviewSeconds?: number;
  previousFocus: WeeklyFocus | null;
  earlierFocus: WeeklyFocus | null;
  demonHistory: DemonWeek[];
  dailyWatchlists: WeeklyReviewData["dailyWatchlists"];
  coverage: CoverageData;
  statistics: WeeklyStatistics | null;
  dailyPerformance: WeeklyReviewData["dailyPerformance"];
  dailyMental: WeeklyReviewData["dailyMental"];
  entries: WeeklyEntry[];
  studies: WeeklyStudy[];
  charts: WeeklyChart[] | null;
  review: WeeklyReviewRow;
  trades: WeeklyReviewTradeRow[];
  missed: WeeklyReviewMissedRow[];
  demons: WeeklyReviewDemonRow[];
  tickerSuggestions: string[];
}) {
  const saveStatusState = useSaveStatusState();
  const visual = review.week_start >= visualWeeklyStart;
  const showRoles = [review.rolle_stockpicker_ja_nein, review.rolle_allocator_ja_nein, review.rolle_operator_ja_nein].some((value) => value != null)
    || [review.rolle_stockpicker_text, review.rolle_allocator_text, review.rolle_operator_text].some((value) => value?.trim());
  const [reading, setReading] = useState(() => visual && Boolean(readWeeklyGrade(review.self_grade_begruendung, review.self_grade).grade || review.self_grade));
  const contextValue = useMemo(
    () => ({ reportSaving: saveStatusState.reportSaving, reportDone: saveStatusState.reportDone }),
    [saveStatusState.reportSaving, saveStatusState.reportDone]
  );

  const [trades, setTrades] = useState(initialTrades);
  const [missed, setMissed] = useState(initialMissed);
  const [studyTab, setStudyTab] = useState<string | null>(null);
  const [studyTicker, setStudyTicker] = useState("");
  const [studyError, setStudyError] = useState("");
  const [, startTransition] = useTransition();
  const [markdownState, setMarkdownState] = useState<{ status: "idle" | "loading" | "copied" | "error"; message?: string }>({
    status: "idle",
  });

  const saveField = useCallback(
    (patch: Parameters<typeof updateWeeklyReviewFieldsAction>[1]) => updateWeeklyReviewFieldsAction(review.id, patch),
    [review.id]
  );

  const [demonState, setDemonState] = useState<Record<string, { aktiv: boolean; text: string }>>(() => {
    const map: Record<string, { aktiv: boolean; text: string }> = {};
    for (const item of WEEKLY_DEMON_ITEMS) {
      const row = initialDemons.find((d) => d.demon_key === item.key);
      map[item.key] = { aktiv: row?.aktiv ?? false, text: row?.text ?? "" };
    }
    return map;
  });
  function handleDemonChange(key: string, next: { aktiv: boolean; text: string }) {
    setDemonState((prev) => ({ ...prev, [key]: next }));
  }

  const [mentalTags, setMentalTags] = useState(review.mental_tags);
  function toggleMentalTag(tag: string) {
    const next = mentalTags.includes(tag) ? mentalTags.filter((t) => t !== tag) : [...mentalTags, tag];
    setMentalTags(next);
    saveStatusState.reportSaving();
    void saveField({ mental_tags: next }).then((result) => saveStatusState.reportDone(result.error));
  }

  const [regime, setRegime] = useState<WeeklyRegime | null>(review.regime);
  function handleRegimeChange(value: string) {
    const next = value === "" ? null : (value as WeeklyRegime);
    setRegime(next);
    saveStatusState.reportSaving();
    void saveField({ regime: next }).then((result) => saveStatusState.reportDone(result.error));
  }

  const [brueche, onBruecheChange] = useAutosaveTextWithContext(review.brueche ?? "", (v) => saveField({ brueche: v || null }), contextValue);
  const [coach, onCoachChange] = useAutosaveTextWithContext(review.coach ?? "", (v) => saveField({ coach: v || null }), contextValue);
  const [biasFlip, onBiasFlipChange] = useInstantBooleanWithContext(review.bias_flip, (v) => saveField({ bias_flip: v }), contextValue);
  const [biasFlipText, onBiasFlipTextChange] = useAutosaveTextWithContext(
    review.bias_flip_text ?? "",
    (v) => saveField({ bias_flip_text: v || null }),
    contextValue
  );
  const [leadership, onLeadershipChange] = useAutosaveTextWithContext(review.leadership ?? "", (v) => saveField({ leadership: v || null }), contextValue);
  const [satzDerWoche, onSatzDerWocheChange] = useAutosaveTextWithContext(
    review.satz_der_woche ?? "",
    (v) => saveField({ satz_der_woche: v || null }),
    contextValue
  );
  const [mentalText, onMentalTextChange] = useAutosaveTextWithContext(review.mental_text ?? "", (v) => saveField({ mental_text: v || null }), contextValue);
  const [fokus, onFokusChange] = useAutosaveNumberWithContext(review.fokus, (v) => saveField({ fokus: v }), parseFocusLevel, contextValue);

  const {
    staerkste_namen: staerksteNamen, gehandelt, nicht_gehandelt: nichtGehandelt,
    verpasst, guter_skip: guterSkip, shadowlist_ticker: shadowlistTicker, daily_selection: dailySelection,
    diskretion_vs_random: diskretionVsRandom,
  } = review;
  const [weeklyLeadership, onWeeklyLeadershipChange] = useAutosaveTextWithContext(
    review.weekly_leadership ?? "",
    (v) => saveField({ weekly_leadership: v || null }),
    contextValue
  );
  const [hauptbefund, onHauptbefundChange] = useAutosaveTextWithContext(
    review.hauptbefund ?? "",
    (v) => saveField({ hauptbefund: v || null }),
    contextValue
  );
  const [researchFragen, onResearchFragenChange] = useAutosaveTextWithContext(
    review.research_fragen ?? "",
    (v) => saveField({ research_fragen: v || null }),
    contextValue
  );

  const [gemeinsameEigenschaften, onGemeinsameEigenschaftenChange] = useAutosaveTextWithContext(
    review.gemeinsame_eigenschaften ?? "",
    (v) => saveField({ gemeinsame_eigenschaften: v || null }),
    contextValue
  );

  const [worstTradeTicker, onWorstTradeTickerChange] = useAutosaveTextWithContext(
    review.worst_trade_ticker ?? "",
    (v) => saveField({ worst_trade_ticker: v || null }),
    contextValue
  );
  const [worstTradeText, onWorstTradeTextChange] = useAutosaveTextWithContext(
    review.worst_trade_text ?? "",
    (v) => saveField({ worst_trade_text: v || null }),
    contextValue
  );
  const [wiederholung, onWiederholungChange] = useInstantBooleanWithContext(review.wiederholung, (v) => saveField({ wiederholung: v }), contextValue);
  const [wiederholungText, onWiederholungTextChange] = useAutosaveTextWithContext(
    review.wiederholung_text ?? "",
    (v) => saveField({ wiederholung_text: v || null }),
    contextValue
  );

  const [goodTradeTicker, onGoodTradeTickerChange] = useAutosaveTextWithContext(
    review.good_trade_ticker ?? "",
    (v) => saveField({ good_trade_ticker: v || null }),
    contextValue
  );
  const [goodTradeText, onGoodTradeTextChange] = useAutosaveTextWithContext(
    review.good_trade_text ?? "",
    (v) => saveField({ good_trade_text: v || null }),
    contextValue
  );

  const [rolleStockpicker, onRolleStockpickerChange] = useInstantBooleanWithContext(
    review.rolle_stockpicker_ja_nein,
    (v) => saveField({ rolle_stockpicker_ja_nein: v }),
    contextValue
  );
  const [rolleStockpickerText, onRolleStockpickerTextChange] = useAutosaveTextWithContext(
    review.rolle_stockpicker_text ?? "",
    (v) => saveField({ rolle_stockpicker_text: v || null }),
    contextValue
  );
  const [rolleAllocator, onRolleAllocatorChange] = useInstantBooleanWithContext(
    review.rolle_allocator_ja_nein,
    (v) => saveField({ rolle_allocator_ja_nein: v }),
    contextValue
  );
  const [rolleAllocatorText, onRolleAllocatorTextChange] = useAutosaveTextWithContext(
    review.rolle_allocator_text ?? "",
    (v) => saveField({ rolle_allocator_text: v || null }),
    contextValue
  );
  const [rolleOperator, onRolleOperatorChange] = useInstantBooleanWithContext(
    review.rolle_operator_ja_nein,
    (v) => saveField({ rolle_operator_ja_nein: v }),
    contextValue
  );
  const [rolleOperatorText, onRolleOperatorTextChange] = useAutosaveTextWithContext(
    review.rolle_operator_text ?? "",
    (v) => saveField({ rolle_operator_text: v || null }),
    contextValue
  );
  const [selfGradeBegruendung, onSelfGradeBegruendungChange] = useAutosaveTextWithContext(
    review.self_grade_begruendung ?? "",
    (v) => saveField({ self_grade_begruendung: v || null }),
    contextValue
  );
  const weeklyGrade = readWeeklyGrade(selfGradeBegruendung, review.self_grade);

  const [regel, onRegelChange] = useAutosaveTextWithContext(review.regel ?? "", (v) => saveField({ regel: v || null }), contextValue);
  const [regelKonkret] = useAutosaveTextWithContext(
    review.regel_konkret ?? "",
    (v) => saveField({ regel_konkret: v || null }),
    contextValue
  );
  const [regelPruefung] = useAutosaveTextWithContext(
    review.regel_pruefung ?? "",
    (v) => saveField({ regel_pruefung: v || null }),
    contextValue
  );
  const [ideaCapture, onIdeaCaptureChange] = useAutosaveTextWithContext(
    review.idea_capture ?? "",
    (v) => saveField({ idea_capture: v || null }),
    contextValue
  );
  const { idea, focus: savedFocus } = readFocus(ideaCapture);
  const focus = savedFocus ?? initialFocus(previousFocus, earlierFocus);

  function handleAddTradeCard() {
    startTransition(async () => {
      const result = await addWeeklyTradeCardAction(review.id);
      if (result.data) setTrades((prev) => [...prev, result.data]);
    });
  }
  function handleUpdateTradeCard(id: string, patch: Partial<WeeklyReviewTradeRow>) {
    setTrades((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  }
  function handleRemoveTradeCard(id: string) {
    setTrades((prev) => prev.filter((t) => t.id !== id));
    startTransition(async () => {
      await removeWeeklyTradeCardAction(id);
    });
  }

  function handleAddMissedCard() {
    if (!studyTicker.trim()) return;
    setStudyError("");
    startTransition(async () => {
      const result = await addMissedCardAction(review.id, studyTicker);
      if (result.error) setStudyError(result.error);
      if (result.data) {
        setMissed((prev) => [...prev, result.data]);
        setStudyTab(result.data.id);
        setStudyTicker("");
      }
    });
  }
  function handleUpdateMissedCard(id: string, patch: Partial<WeeklyReviewMissedRow>) {
    setMissed((prev) => prev.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  }
  function handleRemoveMissedCard(id: string) {
    if (studyTab === id) setStudyTab(null);
    setMissed((prev) => prev.filter((m) => m.id !== id));
    startTransition(async () => {
      await removeMissedCardAction(id);
    });
  }

  async function handleCopyMarkdown(downloadFile = false) {
    setMarkdownState({ status: "loading" });
    const result = await getWeeklyMarkdownExportAction(review.week_start, review.week_end);
    if (result.error || !result.data) {
      setMarkdownState({ status: "error", message: result.error ?? "Export fehlgeschlagen." });
      return;
    }
    try {
      const title = "## 5 · Stock Selection & Coverage";
      const auto = coverageMarkdown(coverage);
      const withCoverage = result.data.includes(title)
        ? result.data.replace(title, `${title}\n\n${auto}`)
        : result.data.replace(/(?=## [6-9] · |## 10 · )/, `${title}\n\n${auto}\n\n`);
      // Computed from watchlists and fills, so it joins the export here (like the performance block).
      const planLines = visual ? planFidelityLines(planFidelity(statistics?.entries ?? [], dailyWatchlists, weeklyLeadership)) : [];
      const base = planLines.length ? withCoverage.replace("## 4 · Trade-Karten", `## 4 · Trade-Karten\n${planLines.join("\n")}`) : withCoverage;
      const markdown = visual ? base + "\n\n" + weeklyPerformanceMarkdown(weeklyPerformanceMetrics(review.week_start, statistics, dailyPerformance)) : base;
      if (downloadFile) {
        const url = URL.createObjectURL(new Blob([markdown], { type: "text/markdown;charset=utf-8" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = `WeeklyReview_${review.week_start}.md`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        setMarkdownState({ status: "idle" });
        return;
      }
      await navigator.clipboard.writeText(markdown);
      setMarkdownState({ status: "copied" });
      setTimeout(() => setMarkdownState({ status: "idle" }), 2500);
    } catch {
      setMarkdownState({ status: "error", message: "Zwischenablage nicht verfügbar." });
    }
  }

  const archivedFields = [
    { field: brueche, write: onBruecheChange, section: "source" },
    { field: mentalText, write: onMentalTextChange, section: "mental" },
    { field: gemeinsameEigenschaften, write: onGemeinsameEigenschaftenChange, section: "missed" },
    { field: worstTradeText, write: onWorstTradeTextChange, section: "mental" },
    { field: goodTradeText, write: onGoodTradeTextChange, section: "best" },
    { field: regel, write: onRegelChange, section: "next" },
  ] as const;
  const archive: Partial<Record<ArchiveSection, string[]>> = {};
  const editableFields = archivedFields.map(({ field, write, section }) => {
    const { editable, archive: parts } = splitWeeklyArchive(field, section);
    for (const [section, content] of Object.entries(parts)) {
      (archive[section as ArchiveSection] ??= []).push(...content, "");
    }
    return {
      editable,
      change(value: string) {
        const original = field.search(/^(?:Weekly Review aus Discord|PDF-Import) · \d{4}-\d{2}-\d{2}\s*$/m);
        write(original < 0 ? value : [value.trimEnd(), field.slice(original)].filter(Boolean).join("\n\n"));
      },
    };
  });
  const historical = (section: ArchiveSection, title: string) => {
    const content = archive[section]?.join("\n").trim();
    return content ? <details className="rounded-md border border-border p-3 text-sm">
      <summary className="cursor-pointer font-semibold">{title}</summary>
      <p className="mt-2 whitespace-pre-wrap">{content}</p>
    </details> : null;
  };

  const focusRead = readFocus(ideaCapture).focus;
  const plan = visual ? planFidelity(statistics?.entries ?? [], dailyWatchlists, weeklyLeadership) : null;
  const performance = visual ? weeklyPerformanceMetrics(review.week_start, statistics, dailyPerformance) : null;
  const demonWeeks = demonHistory.map((row) => row.week === review.week_start
    ? { ...row, active: Object.entries(demonState).filter(([, state]) => state.aktiv).map(([key]) => key) } : row);
  // One documented week says nothing the demon chips do not say already.
  const mentalVisuals = performance && (hasFocusChart(dailyMental) || comparedWeeks(demonWeeks).length > 1)
    ? <WeeklyMentalVisuals week={review.week_start} daily={dailyMental} performance={performance} history={demonWeeks} /> : null;
  const coverageProps = { data: coverage, value: weeklyLeadership, onChange: onWeeklyLeadershipChange,
    finding: hauptbefund, research: researchFragen, discretion: diskretionVsRandom ?? "",
    filename: `${review.iso_year}-W${String(review.iso_week).padStart(2, "0")}`, visual };
  // Finished weeks read as one sheet; trades and coverage are the same views as in edit mode, without inputs.
  const sheet = () => <WeekSheet
    grade={weeklyGrade.grade} reason={weeklyGrade.note} focus={focusRead}
    regime={regime} biasFlip={biasFlip} biasFlipText={biasFlipText} course={satzDerWoche} leadership={leadership}
    problems={editableFields[0].editable} mental={editableFields[1].editable} focusLevel={fokus} tags={mentalTags}
    demons={WEEKLY_DEMON_ITEMS.filter((item) => demonState[item.key]?.aktiv || demonState[item.key]?.text)
      .map((item) => ({ label: item.label, text: demonState[item.key]?.text ?? "" }))}
    worst={{ ticker: worstTradeTicker, text: editableFields[3].editable }} repeated={wiederholung} repeatedText={wiederholungText}
    best={{ ticker: goodTradeTicker, text: editableFields[4].editable }} studies={studies} ownStudies={missed} internalize={editableFields[2].editable}
    finding={hauptbefund} research={researchFragen}
    roles={[{ label: "Stockpicker", text: rolleStockpickerText }, { label: "Allocator", text: rolleAllocatorText }, { label: "Operator", text: rolleOperatorText }]}
    daily={dailyMental} coach={coach}
    trades={entries.length ? <><h2>Trades</h2><TradeReview reading entries={entries} charts={charts ?? []} trades={trades}
      stats={statistics?.entries ?? []} plan={plan} weekStart={review.week_start} onGrade={handleGrade} renderChart={renderEntryChart} renderNotes={renderEntryText} /></> : null}
    coverage={coverage.watchlist.length ? <StockCoverage {...coverageProps} reading /> : null}
    mentalChart={mentalVisuals}
  />;
  const sheetParts = [
    { id: "week-fazit", label: "Fazit" },
    ...(regime || satzDerWoche.trim() ? [{ id: "week-market", label: "Markt" }] : []),
    ...(goodTradeText.trim() || studies.length || missed.some((item) => item.text?.trim()) ? [{ id: "week-studies", label: "Studien" }] : []),
    ...(coach.trim() ? [{ id: "week-coach", label: "Coaching" }] : []),
    ...(entries.length ? [{ id: "week-trades", label: "Trades" }] : []),
    ...(coverage.watchlist.length ? [{ id: "week-selection", label: "Stock Selection" }] : []),
  ];
  function handleGrade(id: string, field: TradeGradeField, value: string) {
    const patch = { [field]: value || null } as Partial<WeeklyReviewTradeRow>;
    handleUpdateTradeCard(id, patch);
    saveStatusState.reportSaving();
    void updateWeeklyTradeCardAction(id, patch).then((result) => saveStatusState.reportDone(result.error));
  }

  const statEntries = statistics?.entries ?? [];
  const ratedEntries = entries.filter((entry) => {
    const trade = trades.find((item) => item.id === entry.id);
    return trade && requiredGradeFields(review.week_start).every((field) => trade[field]);
  }).length;
  const closedR = statEntries.filter((entry) => !entry.open && entry.r != null);
  const worstSuggestion = closedR.length ? closedR.reduce((worst, entry) => (entry.r! < worst.r! ? entry : worst)) : null;
  const focusValues = dailyMental.flatMap((row) => (row.focus == null ? [] : [Number(row.focus)]));
  const focusAverage = focusValues.length ? focusValues.reduce((sum, value) => sum + value, 0) / focusValues.length : null;
  const activeDemons = WEEKLY_DEMON_ITEMS.filter((item) => demonState[item.key]?.aktiv);
  const demonTexts = WEEKLY_DEMON_ITEMS.filter((item) => demonState[item.key]?.aktiv || demonState[item.key]?.text);
  const studyCount = studies.length + missed.length;
  const focusHabits = focus.habits.filter((habit) => habit.behavior.trim());
  // A habit added for the coming weeks has no grade and no decision yet; it must
  // not reopen the chapter of the week it was added in.
  const focusGraded = focusHabits.some((habit) => habit.grade)
    && focusHabits.every((habit) => habit.grade || (!habit.decision && !habit.reflection.trim()));
  const chapterList: { id: string; label: string; done: boolean; auto?: boolean; optional?: boolean; summary?: string }[] = [
    { id: "weekly-block-1", label: "Performance", auto: true, done: Boolean(statistics),
      summary: performance ? "Kennzahlen, Equity und Traktion der Woche" : undefined },
    { id: "weekly-block-2", label: "Markt", done: Boolean(regime && satzDerWoche.trim()),
      summary: [regime, clip(satzDerWoche, 90)].filter(Boolean).join(" · ") },
    { id: "weekly-block-3", label: "Mentales & Demons", done: Boolean((mentalTags.length || activeDemons.length) && (editableFields[0].editable.trim() || editableFields[1].editable.trim())),
      summary: [...mentalTags, ...activeDemons.map((item) => item.label)].join(" · ") },
    { id: "weekly-block-4", label: "Trade-Review", done: entries.length > 0 && ratedEntries === entries.length,
      summary: `${ratedEntries}/${entries.length} Trades bewertet` },
    { id: "weekly-block-5", label: "Stock Selection", done: Boolean(hauptbefund.trim()), summary: clip(hauptbefund) },
    { id: "weekly-block-6", label: "Studien der Woche", done: Boolean(studyCount && (editableFields[2].editable.trim() || editableFields[4].editable.trim())),
      summary: [studyCount ? `${studyCount} Studien` : "", goodTradeTicker && `Bester eigener Trade: ${goodTradeTicker}`].filter(Boolean).join(" · ") },
    { id: "weekly-block-Fokus", label: "Fokus & Learnings", done: Boolean(focusGraded && focus.learned.trim()),
      summary: focusHabits.map((habit) => `${habit.behavior}${habit.grade ? ` (${habit.grade})` : ""}`).join(" · ") },
    { id: "weekly-block-8", label: visual ? "Self-Grade" : "Rollen & Note", done: Boolean(weeklyGrade.grade),
      summary: weeklyGrade.grade ? `Note ${weeklyGrade.grade}${weeklyGrade.note ? " · " + clip(weeklyGrade.note, 80) : ""}` : undefined },
    ...(visual ? [{ id: "weekly-coach", label: "AI-Coaching-Fazit", optional: true, done: Boolean(coach.trim()),
      summary: coach.trim() ? clip(richPreview(coach)) : "Optional · separates Coaching einfügen" }] : []),
  ];
  const chapter = (id: string) => {
    const index = chapterList.findIndex((item) => item.id === id);
    const item = chapterList[index];
    return { id, step: visual ? index + 1 : undefined, done: visual ? item.done : undefined, auto: visual ? item.auto : undefined,
      optional: visual ? item.optional : undefined, summary: item.summary || undefined,
      defaultOpen: !visual || (item.optional ? false : Boolean(item.auto) || !item.done) };
  };

  return (
    <SaveStatusContext.Provider value={contextValue}>
      <div className={visual ? "sand-review review-v2 weekly-visual" : "sand-review"}>
        <SectionNav
          label="Abschnitte im Weekly Review"
          plain={reading}
          chapters={reading ? sheetParts : chapterList.map(({ id, label, done, auto, optional }) => ({ id, label, done, auto, optional }))}
          right={<>
            <SaveStatusIndicator status={saveStatusState.status} error={saveStatusState.error} />
            {visual && <ReviewTimer day={review.week_start} area="weekly" initialSeconds={reviewSeconds} />}
            {visual && <button type="button" aria-pressed={reading} onClick={() => setReading(!reading)}>{reading ? "Bearbeiten" : "Lesen"}</button>}
          </>}
        />

        <Block title={visual ? "Performance & Statistik" : "1. Performance, Kennzahlen und Statistik"} {...chapter("weekly-block-1")}>
          <WeeklyPerformance week={review.week_start} days={dailyPerformance} statistics={statistics} />
          {historical("performance", "Kennzahlen aus dem Archiv")}
          {historical("source", "Originalquelle und weitere Archivnotizen")}
        </Block>

        {reading && sheet()}
        <div hidden={reading}>
        <Block title={visual ? "Marktumgebung" : "2 · Marktumgebung"} {...chapter("weekly-block-2")}>
          {historical("market", "Marktumfeld aus dem Archiv")}
          <Field label="Regime">
            {visual ? (
              <div className="review-chipset" role="radiogroup" aria-label="Regime">
                {WEEKLY_REGIME_OPTIONS.map((option) => (
                  <button key={option} type="button" role="radio" className="review-toggle" aria-checked={regime === option}
                    onClick={() => handleRegimeChange(regime === option ? "" : option)}>{option}</button>
                ))}
              </div>
            ) : (
              <select value={regime ?? ""} onChange={(e) => handleRegimeChange(e.target.value)} className={inputClass}>
                <option value="">—</option>
                {WEEKLY_REGIME_OPTIONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <div className="review-two-col">
            <div className="flex flex-wrap items-end gap-3">
              <Field label="Bias-Flip">
                <ToggleYesNo value={biasFlip} onChange={onBiasFlipChange} />
              </Field>
              <div className="min-w-48 flex-1">
                <GrowText
                  value={biasFlipText}
                  onChange={(e) => onBiasFlipTextChange(e.target.value)}
                  placeholder={WEEKLY_SHADOW_TEXTS.biasFlipText}
                  className={inputClass}
                />
              </div>
            </div>
            {/* Leadership lives in Stock Selection (weekly_leadership) since 2026-12-19;
                this field only shows for weeks that already hold text. */}
            {(!visual || review.leadership?.trim()) && <Field label="Leadership">
              <GrowText value={leadership} onChange={(e) => onLeadershipChange(e.target.value)} placeholder={WEEKLY_SHADOW_TEXTS.leadership} className={inputClass} />
            </Field>}
          </div>
          <Field label="Kommentar zum Wochenverlauf">
            <ShadowTextarea value={satzDerWoche} onChange={onSatzDerWocheChange} placeholder="" rows={3} />
          </Field>
        </Block>

        <Block title={visual ? "Mentales & Demon Finder" : "3 · Mentaler Zustand & Demon Finder"} {...chapter("weekly-block-3")}>
          {mentalVisuals}
          {historical("mental", "Verhalten und Fehlermuster aus dem Archiv")}
          <div className={visual ? "review-two-col" : "space-y-4"}>
            <Field label="Wo habe ich selbst die größten Brüche und Probleme gesehen?">
              <ShadowTextarea value={editableFields[0].editable} onChange={editableFields[0].change} placeholder={WEEKLY_SHADOW_TEXTS.bruecke} />
            </Field>
            <Field label="Hat der Zustand Entscheidungen beeinflusst — wo konkret?">
              <ShadowTextarea value={editableFields[1].editable} onChange={editableFields[1].change} placeholder={WEEKLY_SHADOW_TEXTS.mentalText} />
            </Field>
          </div>
          <div className="review-mood">
            <div>
              <span className="review-field-label">{visual ? "Gefühl · was war da?" : "Tags"}</span>
              <div className="review-chipset">
                {WEEKLY_MENTAL_TAGS.map((tag) => (
                  <button key={tag} type="button" className="review-toggle" aria-pressed={mentalTags.includes(tag)} onClick={() => toggleMentalTag(tag)}>
                    {tag}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <span className="review-field-label">{visual ? "Verhalten · Demon Finder" : "Demon Finder"}</span>
              <div className="review-chipset">
                {WEEKLY_DEMON_ITEMS.map((item) => (
                  <DemonRow key={item.key} mode="chip" reviewId={review.id} demonKey={item.key} label={item.label}
                    current={demonState[item.key]} onChange={handleDemonChange} visual={visual} />
                ))}
              </div>
              {demonTexts.length > 0 && <div className="review-demon-texts">
                {demonTexts.map((item) => (
                  <DemonRow key={item.key} mode="text" reviewId={review.id} demonKey={item.key} label={item.label}
                    current={demonState[item.key]} onChange={handleDemonChange} visual={visual} />
                ))}
              </div>}
            </div>
          </div>
          <div className="review-two-col">
            {/* The scale is gone with the daily one (2026-12-23) and only shows where it holds a value. */}
            {(!visual || review.fokus != null) && <Field label="Fokus der Woche (1 = Unfokussiert · 5 = Maximale Stärke, halbe Schritte erlaubt)">
              <div className="review-inline">
                <input value={fokus} onChange={(e) => onFokusChange(e.target.value)} placeholder={focusAverage == null ? "1–5" : decimalFocus(focusAverage)} inputMode="decimal" className="w-24" />
                {focusAverage != null && <span className="text-sm text-muted-foreground">Ø aus den Dailies {decimalFocus(focusAverage)}</span>}
                {focusAverage != null && !fokus && <button type="button" onClick={() => onFokusChange(decimalFocus(focusAverage))}>Übernehmen</button>}
              </div>
            </Field>}
            <div>
              <span className="review-field-label">Worst Trade</span>
              <div className="review-inline">
                <input
                  list="worst-trade-ticker-suggestions"
                  aria-label="Worst Trade — Ticker"
                  value={worstTradeTicker}
                  onChange={(e) => onWorstTradeTickerChange(normalizeTicker(e.target.value))}
                  placeholder="Ticker"
                  className="w-32"
                />
                {worstSuggestion && worstSuggestion.ticker !== worstTradeTicker && (
                  <button type="button" onClick={() => onWorstTradeTickerChange(worstSuggestion.ticker)}>
                    Vorschlag: {worstSuggestion.ticker} ({signedR(worstSuggestion.r!)}) übernehmen
                  </button>
                )}
              </div>
              <datalist id="worst-trade-ticker-suggestions">
                {tickerSuggestions.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>
          </div>
          <Field label="Was hätte stattdessen passieren müssen?">
            <ShadowTextarea value={editableFields[3].editable} onChange={editableFields[3].change} placeholder={WEEKLY_SHADOW_TEXTS.worstTradeText} rows={2} />
          </Field>
          <div className="flex flex-wrap items-end gap-4">
            <Field label="Wiederholung">
              <ToggleYesNo value={wiederholung} onChange={onWiederholungChange} />
            </Field>
            <div className="min-w-48 flex-1">
              <GrowText
                value={wiederholungText}
                onChange={(e) => onWiederholungTextChange(e.target.value)}
                placeholder={WEEKLY_SHADOW_TEXTS.wiederholungText}
                className={inputClass}
              />
            </div>
          </div>
          <details className="review-fold">
            <summary>Mentale Notizen aus den Daily Reviews ({dailyMental.length})</summary>
            <div className="review-notes">
              {dailyMental.length ? dailyMental.map((note) => (
                <article key={note.day}>
                  <header><a className="review-link" href={`/daily-review?date=${note.day}`}>{weekdayLabel(note.day)}</a>
                    {note.focus !== null && <span className="review-pill">Fokus {note.focus}/5</span>}</header>
                  {note.state && <p>{note.state}</p>}
                  {note.being && <p><strong>Being · </strong>{note.being}</p>}
                </article>
              )) : <p className="text-sm text-muted-foreground">Für diese Woche sind keine mentalen Tagesnotizen eingetragen.</p>}
            </div>
          </details>
        </Block>

        <Block title={visual ? "Trade-Review" : "4 · Trade-Karten"} {...chapter("weekly-block-4")}>
          {historical("trades", "Trade-Auswertung aus dem Archiv")}
          {visual && entries.length > 0 ? (
            <TradeReview
              entries={entries}
              charts={charts ?? []}
              trades={trades}
              stats={statEntries}
              plan={plan}
              weekStart={review.week_start}
              onGrade={handleGrade}
              renderChart={renderEntryChart}
              renderNotes={renderEntryNotes}
            />
          ) : (
            <div className="space-y-3">
              {Array.from(new Set(entries.map((entry) => entry.ticker))).map((ticker) => {
                const tickerEntries = entries.filter((entry) => entry.ticker === ticker);
                const tickerCharts = (charts ?? []).filter((chart) => chart.ticker === ticker);
                const latest = tickerCharts.findLast((chart) => chart.chart?.daily.length);
                return (
                  <details key={ticker} className="review-card">
                    <summary className="cursor-pointer font-bold">{ticker} · {tickerEntries.length} {tickerEntries.length === 1 ? "Einstieg" : "Einstiege"}</summary>
                    <div className="mt-3 space-y-4">
                      {latest ? <Replay day={latest.day} symbol={ticker} initialDaily chart={latest.chart} cleanMarks={visual}
                        events={tickerCharts.flatMap((chart) => chart.events)} />
                        : <p className="text-sm">Daily-Kursdaten fehlen im Import.</p>}
                      {tickerEntries.map((entry) => <section key={entry.id} className="space-y-3">{renderEntryDetail(entry)}</section>)}
                    </div>
                  </details>
                );
              })}
            </div>
          )}
          {trades.filter((trade) => !entries.some((entry) => entry.id === trade.id)).map((trade) => (
            <details key={trade.id} className="review-card" open={!trade.ticker}>
              <summary className="cursor-pointer font-bold">{trade.ticker || "Neue Trade-Karte"}</summary>
              <WeeklyTradeCard trade={trade} tickerSuggestions={tickerSuggestions} onUpdate={handleUpdateTradeCard} onRemove={handleRemoveTradeCard} withTiming={visual} />
            </details>
          ))}
          <div>
            <button type="button" onClick={handleAddTradeCard}>
              + Trade ohne Import hinzufügen
            </button>
          </div>
        </Block>

        <Block title={visual ? "Stock Selection & Coverage" : "5 · Stock Selection & Coverage"} {...chapter("weekly-block-5")}>
          {historical("shadow", "Shadowlist-Auswertung aus dem Archiv")}
          <StockCoverage {...coverageProps} />
          {[staerksteNamen, gehandelt, nichtGehandelt, verpasst, guterSkip, shadowlistTicker, dailySelection].some(Boolean) && (
            <details className="review-fold">
              <summary>Bisherige Coverage-Notizen</summary>
              <dl className="mt-2 space-y-2 text-sm">
                {[["Stärkste Namen", staerksteNamen], ["Gehandelt", gehandelt], ["Nicht gehandelt", nichtGehandelt], ["Verpasst", verpasst], ["Guter Skip", guterSkip], ["Ticker", shadowlistTicker], ["Daily Selection", dailySelection]].filter(([, value]) => value).map(([label, value]) => <div key={label}><dt className="font-semibold">{label}</dt><dd className="whitespace-pre-wrap">{value}</dd></div>)}
              </dl>
            </details>
          )}
          <div className="review-two-col">
            <Field label="Hauptbefund">
              <ShadowTextarea value={hauptbefund} onChange={onHauptbefundChange} placeholder={WEEKLY_SHADOW_TEXTS.hauptbefund} />
            </Field>
            <Field label="Research-Frage für die nächsten Wochen">
              <ShadowTextarea value={researchFragen} onChange={onResearchFragenChange} placeholder={WEEKLY_SHADOW_TEXTS.researchFragen} />
            </Field>
          </div>
        </Block>

        <Block title={visual ? "Studien der Woche" : "6 · Easiest Money Studies"} {...chapter("weekly-block-6")}>
          {historical("missed", "Verpasste Chancen aus dem Archiv")}
          <h3 className="review-subhead">{visual ? "Easiest Money · was der Markt geboten hat" : "Easiest Money Studies"}</h3>
          <div className="review-chipset" aria-label="Easiest Money Studies">
            {studies.map(({ day, ticker }, index) => (
              <button key={`${day}-${ticker}-${index}`} type="button" className="review-toggle" aria-pressed={(studyTab ?? (studies.length ? "daily-0" : missed[0]?.id)) === `daily-${index}`}
                onClick={() => setStudyTab(`daily-${index}`)}>
                {day.slice(8)}.{day.slice(5, 7)}. · {ticker}
              </button>
            ))}
            {missed.map((card) => (
              <button type="button" key={card.id} className="review-toggle" aria-pressed={(studyTab ?? (studies.length ? "daily-0" : missed[0]?.id)) === card.id}
                onClick={() => setStudyTab(card.id)}>
                {card.ticker || "Ticker eingeben"}
              </button>
            ))}
            <form className="review-inline" onSubmit={(event) => { event.preventDefault(); handleAddMissedCard(); }}>
              <input aria-label="Ticker für neue Studie" value={studyTicker} onChange={(event) => setStudyTicker(normalizeTicker(event.target.value))}
                placeholder="Ticker" className="w-24" />
              <button type="submit" disabled={!studyTicker.trim()}>+ Studie</button>
            </form>
            {studyError && <p role="status" className="text-sm text-negative">{studyError}</p>}
          </div>
          {studies.map(({ day, ticker, note }, index) => (studyTab ?? "daily-0") === `daily-${index}` && (
            <article key={`${day}-${ticker}-${index}`} className="review-card">
              <a href={`/daily-review?date=${day}`} className="review-link">{weekdayLabel(day)} · {ticker} · im Daily öffnen</a>
              <p className="whitespace-pre-wrap text-sm">{note}</p>
              <StudyChart key={`${day}-${ticker}`} ticker={ticker} monday={review.week_start} initialDay={day} startDaily cached={(charts ?? []).filter((chart) => chart.day === day && chart.ticker === ticker)} />
            </article>
          ))}
          {missed.map((card) => (studyTab ?? (studies.length ? "daily-0" : missed[0]?.id)) === card.id && (
            <div key={card.id} className="space-y-3">
              <MissedCard card={card} tickerSuggestions={tickerSuggestions} onUpdate={handleUpdateMissedCard} onRemove={handleRemoveMissedCard} />
              {card.ticker && <StudyChart key={card.ticker} ticker={card.ticker} monday={review.week_start} startDaily cached={charts ?? []} />}
            </div>
          ))}
          <p className="text-sm text-muted-foreground">{WEEKLY_MISSED_LEITFRAGEN}</p>

          <h3 className="review-subhead">{visual ? "Bester eigener Trade · was ich gut gemacht habe" : "Bester Prozess der Woche"}</h3>
          {historical("best", "Was funktioniert hat — Archiv")}
          <div className="review-card">
            <div className="review-inline">
              <input
                list="good-trade-ticker-suggestions"
                aria-label="Ticker des besten eigenen Trades"
                placeholder="Ticker"
                value={goodTradeTicker}
                onChange={(e) => onGoodTradeTickerChange(normalizeTicker(e.target.value))}
                className="w-32"
              />
              <span className="text-sm text-muted-foreground">optional · fließt auch in den Fokus der Woche ein</span>
            </div>
            <datalist id="good-trade-ticker-suggestions">
              {tickerSuggestions.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
            <Field label="Was lief außergewöhnlich gut, wovon will ich mehr?">
              <ShadowTextarea value={editableFields[4].editable} onChange={editableFields[4].change} placeholder={WEEKLY_SHADOW_TEXTS.goodTradeText} rows={3} />
            </Field>
            {visual && goodTradeTicker && <StudyChart key={`best-${goodTradeTicker}`} ticker={goodTradeTicker} monday={review.week_start}
              cached={(charts ?? []).filter((chart) => chart.ticker === goodTradeTicker)} />}
          </div>

          <Field label="Was will ich visuell internalisieren?">
            <ShadowTextarea
              value={editableFields[2].editable} onChange={editableFields[2].change}
              placeholder={WEEKLY_SHADOW_TEXTS.gemeinsameEigenschaften}
            />
          </Field>
        </Block>

        <Block title={visual ? "Fokus & Learnings" : "Fokus"} {...chapter("weekly-block-Fokus")}>
          {visual && dailyLearnings.length > 0 && (
            <details className="review-fold">
              <summary>Learnings aus den Daily Reviews ({dailyLearnings.length}) · als Grundlage</summary>
              <div className="review-notes">
                {dailyLearnings.map((row) => (
                  <article key={row.day}>
                    <header><a className="review-link" href={`/daily-review?date=${row.day}`}>{weekdayLabel(row.day)}</a></header>
                    {row.learned && <p><strong>Gelernt · </strong>{row.learned}</p>}
                    {row.change && <p><strong>Ändern · </strong>{row.change}</p>}
                    {row.repeat && <p><strong>Wiederholen · </strong>{row.repeat}</p>}
                  </article>
                ))}
              </div>
            </details>
          )}
          <WeeklyFocusEditor value={focus} previous={previousFocus} onChange={(value) => onIdeaCaptureChange(writeFocus(idea, value))} />
          {historical("next", "Nächste Schritte aus dem Archiv")}
          {[editableFields[5].editable, regelKonkret, regelPruefung, idea].some(Boolean) && (
            <details className="review-fold">
              <summary>Frühere Regeln und Notizen</summary>
              <p className="mt-2 whitespace-pre-wrap text-sm">{[editableFields[5].editable, regelKonkret, regelPruefung, idea].filter(Boolean).join("\n\n")}</p>
            </details>
          )}
        </Block>

        <Block title={visual ? "Self-Grade" : "8 · Rollen-Check & Self-Grade"} {...chapter("weekly-block-8")}>
          {/* The role check (Stockpicker / Allocator / Operator) is covered by the
              four trade grades since 2026-12-19 and only shows where it holds data. */}
          {(!visual || showRoles) && <div className="review-roles">
            <RoleRow
              label="Stock Picker (Selektion/Watchlist)"
              value={rolleStockpicker}
              text={rolleStockpickerText}
              onValueChange={onRolleStockpickerChange}
              onTextChange={onRolleStockpickerTextChange}
            />
            <RoleRow
              label="Allocator (welcher Name bekommt Slot und Size)"
              value={rolleAllocator}
              text={rolleAllocatorText}
              onValueChange={onRolleAllocatorChange}
              onTextChange={onRolleAllocatorTextChange}
            />
            <RoleRow
              label="Operator (Execution/Management)"
              value={rolleOperator}
              text={rolleOperatorText}
              onValueChange={onRolleOperatorChange}
              onTextChange={onRolleOperatorTextChange}
            />
          </div>}
          <div className="review-two-col">
            <div>
              <span className="review-field-label">Self Grade</span>
              {visual ? <GradePicker label="Self Grade" value={weeklyGrade.grade} onChange={(value) => onSelfGradeBegruendungChange(writeWeeklyGrade(weeklyGrade.note, value))} />
                : <select value={weeklyGrade.grade} data-grade={weeklyGrade.grade} onChange={(e) => onSelfGradeBegruendungChange(writeWeeklyGrade(weeklyGrade.note, e.target.value))} className={inputClass}>
                  <option value="">—</option>
                  {reportGrades.map((grade) => <option key={grade} value={grade}>{grade} · {gradeMeaning[grade]}</option>)}
                </select>}
              {weeklyGrade.historical && <p className="text-xs text-muted-foreground">Archivnote: {weeklyGrade.historical}</p>}
              {weeklyGrade.grade && <p className="mt-2 text-sm text-muted-foreground">{gradeMeaning[weeklyGrade.grade as keyof typeof gradeMeaning]}</p>}
            </div>
            <Field label="Begründung">
              <GrowText value={weeklyGrade.note} onChange={(e) => onSelfGradeBegruendungChange(writeWeeklyGrade(e.target.value, weeklyGrade.grade))} className={inputClass} />
            </Field>
          </div>
          {!visual && <GradeLegend />}
        </Block>
        {visual && <Block title="AI-Coaching-Fazit" {...chapter("weekly-coach")}>
          <Field label="Coaching-Fazit der Woche">
            <textarea value={coach} onChange={(e) => onCoachChange(e.target.value)} rows={6} className={inputClass}
              placeholder="Separates Coaching aus dem Chat einfügen (optional)" />
          </Field>
        </Block>}
        </div>

        <div className="review-export">
          {markdownState.status === "error" ? <span className="text-xs text-negative">{markdownState.message}</span> : null}
          {markdownState.status === "copied" ? <span className="text-xs text-positive">In Zwischenablage kopiert</span> : null}
          <button type="button" onClick={() => handleCopyMarkdown(true)} disabled={markdownState.status === "loading"}>
            Markdown herunterladen
          </button>
          <button type="button" onClick={() => handleCopyMarkdown()} disabled={markdownState.status === "loading"}>
            Für Claude kopieren
          </button>
        </div>
      </div>
    </SaveStatusContext.Provider>
  );

  // Full replay + exits + trade card of one entry. A render helper, not a
  // component, so open charts keep their state while grading elsewhere.
  function renderEntryChart(entry: WeeklyEntry, showExits = true) {
    const tickerCharts = (charts ?? []).filter((chart) => chart.ticker === entry.ticker);
    const chart = tickerCharts.find((item) => item.day === entry.day);
    const exits = showExits ? tickerCharts.flatMap((item) => item.events)
      .filter((event) => event.closedEntries.includes(entry.fill.id))
      .map((event) => ({ ...event, action: weeklyExitLabel(event) })) : [];
    const sameSession = exits.filter((event) => eastern(event.stamp).startsWith(entry.day));
    // The entry day's package ends with that day. For judging the exit, the daily
    // bars come from the newest package of the week that knows the ticker.
    const newest = visual && showExits ? tickerCharts.findLast((item) => item.chart?.daily.length)?.chart?.daily : undefined;
    const bars = chart?.chart && newest && newest.at(-1)!.t > (chart.chart.daily.at(-1)?.t ?? 0) ? { ...chart.chart, daily: newest } : chart?.chart;
    return <>
      {bars?.m5.length || (visual && bars?.daily.length) ? <Replay day={entry.day} symbol={entry.ticker} entryStamp={entry.fill.stamp}
        chart={bars} events={[entry.fill, ...(visual ? exits : sameSession)]} cleanMarks={visual} compact={visual} through={exits.at(-1)?.stamp}
        initialDaily={visual && Boolean(bars.daily.length)} fixedTimeframe={false} />
        : <p className="text-sm">Kursdaten fehlen im Import.</p>}
      <ul className="deck-fills">
        <li>{eastern(entry.fill.stamp).slice(11, 16)} ET {entry.fill.action} zu {entry.fill.price.toFixed(2).replace(".", ",")} USD</li>
        {exits.map((exit) => <li key={exit.id} data-stop={exit.action === "Stop-Out" ? "true" : undefined}>
          {eastern(exit.stamp).startsWith(entry.day) ? "" : `${eastern(exit.stamp).slice(8, 10)}.${eastern(exit.stamp).slice(5, 7)}. `}{eastern(exit.stamp).slice(11, 16)} ET {exit.action} zu {exit.price.toFixed(2).replace(".", ",")} USD
          {!eastern(exit.stamp).startsWith(entry.day) && <> <a className="review-link" href={`/daily-review?date=${eastern(exit.stamp).slice(0, 10)}`}>Tag öffnen</a></>}
        </li>)}
      </ul>
    </>;
  }

  function renderEntryNotes(entry: WeeklyEntry) {
    const trade = trades.find((item) => item.id === entry.id);
    return trade ? <details className="review-fold">
      <summary>Notizen zum Trade</summary>
      <WeeklyTradeCard key={trade.id} trade={trade} tickerSuggestions={tickerSuggestions} onUpdate={handleUpdateTradeCard} compact />
    </details> : null;
  }

  // The same notes in the reading view: text instead of fields, nothing if empty.
  function renderEntryText(entry: WeeklyEntry) {
    const trade = trades.find((item) => item.id === entry.id);
    const { recap, assessment } = splitWeeklyTradeNotes(trade?.verlauf ?? null);
    const notes = [["Beurteilung mit Abstand", assessment], ["Setup", trade?.setup], ["Trigger", trade?.trigger_tactic], ["Prozess und Ergebnis", trade?.prozess_vs_ergebnis], ["Verlauf", recap]]
      .filter((note): note is [string, string] => Boolean(note[1]?.trim()));
    return notes.length ? <div className="deck-notes sheet-pair">{notes.map(([label, text]) => <div key={label} className="sheet-note"><h3>{label}</h3><RichText text={text} /></div>)}</div> : null;
  }

  // Weeks before the visual layout keep chart and full card in one block.
  function renderEntryDetail(entry: WeeklyEntry) {
    const trade = trades.find((item) => item.id === entry.id);
    return <div className="space-y-3">
      <h3 className="review-subhead">{eastern(entry.fill.stamp)} ET · {entry.fill.action} {visual && <small>{berlinTime(entry.fill.stamp)} DE</small>}</h3>
      {renderEntryChart(entry)}
      {trade && <WeeklyTradeCard trade={trade} tickerSuggestions={tickerSuggestions} onUpdate={handleUpdateTradeCard} withTiming />}
    </div>;
  }
}

const weekdayFormat = new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "2-digit", month: "2-digit", timeZone: "UTC" });
function weekdayLabel(day: string) {
  return weekdayFormat.format(new Date(`${day}T12:00:00Z`));
}
function decimalFocus(value: number) {
  return (Math.round(value * 2) / 2).toLocaleString("de-DE", { maximumFractionDigits: 1 });
}
function signedR(value: number) {
  return `${value > 0 ? "+" : ""}${value.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} R`;
}
