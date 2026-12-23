"use client";

import { useEffect } from "react";
import { GrowText } from "@/components/review/grow-text";
import { ShadowlistStoryButton } from "./shadowlist-story-button";
import { broker } from "@/app/daily-review/feeds";
import { exportDaily } from "@/app/daily-review/actions";
import { berlinTime, compute, fields, eastern, floatingPerformance, heldAtOpen, type Snapshot } from "@/lib/review-engine";
import { intradayMarkdown, readDailyFocus, readIntraday, writeDailyFocus } from "@/lib/daily-report-card";
import { entryChecksFor } from "@/lib/daily-entry-check";
import { NO_PLAY, NO_PLAY_NOTE, isNoPlay, noPlayReason, readPlays } from "@/lib/plays";
import { richPreview } from "@/lib/rich-text";
import { sideLabel, sidesFromPlan, watchedOnly, type Side } from "@/lib/watchlist-side";
import { planOutcomes, planSentence } from "@/lib/plan-outcome";
import type { CarriedSentence } from "@/lib/data/daily-review";
import { getDailyReviewStatus } from "@/lib/daily-review-status";
import { decimal, visualDailyStart } from "@/lib/review-visuals";
import { useRouter } from "next/navigation";
import { DaySheet } from "./day-sheet";
import { SidePick } from "./side-pick";
import { PerformanceHeader } from "./performance-header";
import { PortfolioList, portfolioDate } from "./portfolio-list";
import { portfolioOf, portfolioSummary } from "@/lib/portfolio";
import { adjacentTradingWeekday } from "@/lib/trade-date";
import { RiskBars } from "./risk-bars";
import { SignedRBar } from "./risk-bars";
import { EntryCheckGrid, ExecutionTimeline } from "./execution-viz";
import { exceedsTradeRisk, tractionR, tradeRiskLimit } from "@/lib/performance-metrics";
import { GradeLegend } from "./grade-legend";
import { Chapter } from "@/components/review/chapter";
import { SectionNav, type NavChapter } from "@/components/review/section-nav";
import { GradePicker } from "@/components/review/grade-picker";
import { ReviewTimer } from "@/components/review/review-timer";
import { gradeMeaning, isGoodDay, reportGrades } from "@/lib/report-grades";
import { DailyFocusFields, IntradaySegments } from "./daily-report-card";
import { PackageImport } from "./package-import";
import { EquityCurve } from "./equity-curve";
import { WatchlistCoverage } from "./watchlist-coverage";
import { FallbackReplay } from "./fallback-replay";
import { needsDecision, normalizeDecision, signalFor } from "@/lib/stock-coverage";
import "./sand.css";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import type {
  DailyReviewGuardrailRow,
  DailyReviewGuardrailStatus,
  DailyReviewRow,
  DailyReviewTradeRow,
  DailyReviewWatchlistRow,
} from "@/lib/supabase/types";
import {
  DAILY_REVIEW_GUARDRAILS,
  GUARDRAIL_STATUS_LABELS,
  GUARDRAIL_BREACHES,
  GUARDRAIL_BREACH_START,
  GUARDRAIL_STATUS_ORDER,
  guardrailTitle,
  SETUP_MERGE_CUTOVER_DATE,
  SHADOW_TEXTS,
  TRADES_FREITEXT_CUTOVER_DATE,
  normalizeTicker,
  parseFocusLevel,
  parseOptionalNumber,
} from "@/lib/validation/daily-review";
import {
  addTradeCardAction,
  addWatchlistTickerAction,
  clearGuardrailStatusAction,
  getMarkdownExportAction,
  removeTradeCardAction,
  removeWatchlistTickerAction,
  setGuardrailStatusAction,
  updateReviewFieldsAction,
  updateTradeCardAction,
  updateWatchlistTickerAction,
  updateWatchlistTickersAction,
} from "@/app/daily-review/actions";

// v2 Daily Review — one page, six blocks, autosave every 800ms per
// field, no submit button and no required field but trade_date. See
// CLAUDE.md / the "Umbau-Anweisung v2" spec section 3 for the full
// rationale — this component stores inputs, nothing more.

type SaveStatus = "idle" | "saving" | "saved" | "error";

const SaveStatusContext = createContext<{
  reportSaving: () => void;
  reportDone: (error: string | null) => void;
} | null>(null);

function useReportSave() {
  const ctx = useContext(SaveStatusContext);
  if (!ctx)
    throw new Error("useReportSave must be used inside DailyReviewForm");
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

  const status: SaveStatus = lastError
    ? "error"
    : inFlight > 0
      ? "saving"
      : justSaved
        ? "saved"
        : "idle";
  return { status, error: lastError, reportSaving, reportDone };
}

function SaveStatusIndicator({
  status,
  error,
}: {
  status: SaveStatus;
  error: string | null;
}) {
  if (status === "idle")
    return <span className="review-save">&nbsp;</span>;
  const label =
    status === "saving"
      ? "Speichert…"
      : status === "error"
        ? (error ?? "Fehler beim Speichern")
        : "Gespeichert";
  return (
    <span className="review-save" data-state={status} role="status">
      {label}
    </span>
  );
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
      className="w-full resize-y rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/70 focus:border-accent focus:outline-none"
    />
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label className="review-field-label">
        {label}
      </label>
      {children}
    </div>
  );
}

function Block({
  title,
  children,
  id,
  step,
  done,
  auto,
  optional,
  summary,
  defaultOpen,
}: {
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
    <Chapter id={id} step={step} title={title} done={done} auto={auto} optional={optional} summary={summary} defaultOpen={defaultOpen}>
      {children}
    </Chapter>
  );
}

const clip = (value: string | null | undefined, length = 110) => {
  const text = (value ?? "").replace(/\s+/g, " ").trim();
  return text.length > length ? text.slice(0, length - 1) + "…" : text;
};

/** Marks the start of a new session-phase group (e.g. "Trading Session", "Postmarket") — presentational only, not a numbered block. */
function SectionDivider({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-3 pt-2">
      <div className="h-px flex-1 bg-border" />
      <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </span>
      <div className="h-px flex-1 bg-border" />
    </div>
  );
}

// Splits a pasted ticker list on whitespace, commas, or semicolons —
// "AAPL, MSFT NVDA" / one-per-line all work — same delimiter set the
// old Commitment watchlist importer used, brought back here since
// pasting a whole list at once was more comfortable than one ticker at
// a time.
function splitTickerList(raw: string): string[] {
  return raw
    .split(/[\s,;]+/)
    .map((t) => normalizeTicker(t))
    .filter(Boolean);
}

function WatchlistChips({
  reviewId,
  items,
  onListChange,
}: {
  reviewId: string;
  items: DailyReviewWatchlistRow[];
  onListChange: React.Dispatch<React.SetStateAction<DailyReviewWatchlistRow[]>>;
}) {
  const { reportSaving, reportDone } = useReportSave();
  const [draft, setDraft] = useState("");
  const [, startTransition] = useTransition();

  function pickSide(item: DailyReviewWatchlistRow, side: Side | null) {
    const set = (value: Side | null) => onListChange((prev) => prev.map((row) => row.id === item.id ? { ...row, side: value } : row));
    set(side);
    reportSaving();
    void updateWatchlistTickerAction(item.id, { side }).then((result) => {
      if (result.error) set(item.side ?? null);
      reportDone(result.error);
    });
  }

  function importTickers(raw: string) {
    const existing = new Set(items.map((i) => i.ticker));
    const toAdd: string[] = [];
    for (const ticker of splitTickerList(raw)) {
      if (existing.has(ticker)) continue;
      existing.add(ticker);
      toAdd.push(ticker);
    }
    if (toAdd.length === 0) return;
    setDraft("");
    startTransition(async () => {
      for (const ticker of toAdd) {
        const result = await addWatchlistTickerAction(reviewId, ticker);
        if (result.data) {
          const added = result.data;
          onListChange((prev) =>
            prev.some((p) => p.ticker === added.ticker)
              ? prev
              : [...prev, added],
          );
        }
      }
    });
  }

  function handleRemove(id: string) {
    onListChange((prev) => prev.filter((item) => item.id !== id));
    startTransition(async () => {
      await removeWatchlistTickerAction(id);
    });
  }

  const watched = watchedOnly(items);
  return (
    <div className="review-chipset">
      {items.map((item) => (
        <span
          key={item.id}
          className="review-ticker-chip"
          data-side={item.side ?? undefined}
          data-watched={watched.has(item.ticker.trim().toUpperCase()) || undefined}
        >
          {item.ticker}
          <SidePick ticker={item.ticker} side={item.side ?? null} onPick={(side) => pickSide(item, side)} />
          <button
            type="button"
            onClick={() => handleRemove(item.id)}
            aria-label={`${item.ticker} entfernen`}
          >
            ×
          </button>
        </span>
      ))}
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onPaste={(e) => {
          const pasted = e.clipboardData.getData("text");
          if (/[\s,;]/.test(pasted.trim())) {
            e.preventDefault();
            importTickers(pasted);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            importTickers(draft);
          }
        }}
        onBlur={() => importTickers(draft)}
        placeholder="Ticker(s) einfügen + Enter"
        className="review-ticker-input"
      />
    </div>
  );
}

function TradeCard({
  trade,
  suggestions,
  useMergedSetupField,
  onUpdate,
  onRemove,
}: {
  trade: DailyReviewTradeRow;
  suggestions: {
    setup: string[];
    trigger_tactic: string[];
    stop_logic: string[];
  };
  /** True for trade_date >= SETUP_MERGE_CUTOVER_DATE — one merged Setup/Taktik/Stop-Placement field instead of the legacy three. */
  useMergedSetupField: boolean;
  onUpdate: (id: string, patch: Partial<DailyReviewTradeRow>) => void;
  onRemove: (id: string) => void;
}) {
  const { reportSaving, reportDone } = useReportSave();
  const timersRef = useRef<
    Partial<Record<string, ReturnType<typeof setTimeout>>>
  >({});

  type TradeField =
    | "ticker"
    | "setup"
    | "trigger_tactic"
    | "stop_logic"
    | "setup_taktik_stop"
    | "weitere_these"
    | "what_happened";

  const handleFieldChange = useCallback(
    (field: TradeField, value: string) => {
      const normalized = field === "ticker" ? normalizeTicker(value) : value;
      onUpdate(trade.id, {
        [field]: normalized,
      } as Partial<DailyReviewTradeRow>);
      const timers = timersRef.current;
      const existing = timers[field];
      if (existing) clearTimeout(existing);
      timers[field] = setTimeout(() => {
        reportSaving();
        void updateTradeCardAction(trade.id, { [field]: normalized }).then(
          (result) => reportDone(result.error),
        );
      }, DEBOUNCE_MS);
    },
    [trade.id, onUpdate, reportSaving, reportDone],
  );

  const tickerHandler = useCallback(
    (value: string) => handleFieldChange("ticker", value),
    [handleFieldChange],
  );
  const setupHandler = useCallback(
    (value: string) => handleFieldChange("setup", value),
    [handleFieldChange],
  );
  const triggerHandler = useCallback(
    (value: string) => handleFieldChange("trigger_tactic", value),
    [handleFieldChange],
  );
  const stopHandler = useCallback(
    (value: string) => handleFieldChange("stop_logic", value),
    [handleFieldChange],
  );
  const setupTaktikStopHandler = useCallback(
    (value: string) => handleFieldChange("setup_taktik_stop", value),
    [handleFieldChange],
  );
  const weitereTheseHandler = useCallback(
    (value: string) => handleFieldChange("weitere_these", value),
    [handleFieldChange],
  );
  const whatHappenedHandler = useCallback(
    (value: string) => handleFieldChange("what_happened", value),
    [handleFieldChange],
  );

  return (
    <div className="space-y-3 rounded-md border border-border bg-background p-3">
      <div className="flex items-center justify-between gap-2">
        <input
          defaultValue={trade.ticker}
          onChange={(e) => tickerHandler(e.target.value)}
          placeholder="Ticker"
          className="w-32 rounded-md border border-border bg-surface px-2 py-1 text-sm font-medium uppercase text-foreground focus:border-accent focus:outline-none"
        />
        <button
          type="button"
          onClick={() => onRemove(trade.id)}
          className="text-xs text-muted-foreground hover:text-negative"
        >
          Karte entfernen
        </button>
      </div>

      {useMergedSetupField ? (
        <Field label="Setup / Taktik / Stop Placement">
          <ShadowTextarea
            value={trade.setup_taktik_stop ?? ""}
            onChange={setupTaktikStopHandler}
            placeholder={SHADOW_TEXTS.tradeSetupTaktikStop}
            rows={4}
          />
        </Field>
      ) : (
        <>
          <Field label="Setup">
            <input
              list={`setup-suggestions-${trade.id}`}
              defaultValue={trade.setup ?? ""}
              onChange={(e) => setupHandler(e.target.value)}
              placeholder={SHADOW_TEXTS.tradeSetup}
              className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/70 focus:border-accent focus:outline-none"
            />
            <datalist id={`setup-suggestions-${trade.id}`}>
              {suggestions.setup.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </Field>

          <Field label="Taktik">
            <input
              list={`trigger-suggestions-${trade.id}`}
              defaultValue={trade.trigger_tactic ?? ""}
              onChange={(e) => triggerHandler(e.target.value)}
              placeholder={SHADOW_TEXTS.tradeTriggerTactic}
              className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/70 focus:border-accent focus:outline-none"
            />
            <datalist id={`trigger-suggestions-${trade.id}`}>
              {suggestions.trigger_tactic.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </Field>

          <Field label="Stop Placement">
            <input
              list={`stop-suggestions-${trade.id}`}
              defaultValue={trade.stop_logic ?? ""}
              onChange={(e) => stopHandler(e.target.value)}
              placeholder={SHADOW_TEXTS.tradeStopLogic}
              className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/70 focus:border-accent focus:outline-none"
            />
            <datalist id={`stop-suggestions-${trade.id}`}>
              {suggestions.stop_logic.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </Field>
        </>
      )}

      <Field label="Weitere These / Gedankengänge, falls notwendig">
        <ShadowTextarea
          value={trade.weitere_these ?? ""}
          onChange={weitereTheseHandler}
          placeholder={SHADOW_TEXTS.tradeWeitereThese}
          rows={2}
        />
      </Field>

      <Field label="D0 - Verlauf">
        <ShadowTextarea
          value={trade.what_happened ?? ""}
          onChange={whatHappenedHandler}
          placeholder={SHADOW_TEXTS.tradeWhatHappened}
        />
      </Field>
    </div>
  );
}

function GuardrailRow({
  reviewId,
  guardrailKey,
  label,
  current,
  onStatus,
  options = GUARDRAIL_STATUS_ORDER,
}: {
  reviewId: string;
  guardrailKey: string;
  label: string;
  /** From 2026-12-23 on only the breaches are offered; nothing clicked means kept. */
  options?: DailyReviewGuardrailStatus[];
  current: DailyReviewGuardrailRow | undefined;
  onStatus?: (key: string, status: DailyReviewGuardrailStatus | null) => void;
}) {
  const { reportSaving, reportDone } = useReportSave();
  const [status, setStatus] = useState<DailyReviewGuardrailStatus | null>(
    current?.status ?? null,
  );
  const [note, setNote] = useState(current?.note ?? "");
  const [noteOpen, setNoteOpen] = useState(Boolean(current?.note));
  const noteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  function handleClick(next: DailyReviewGuardrailStatus) {
    if (status === next) {
      // Clicking the active state again resets to empty — the default.
      setStatus(null);
      onStatus?.(guardrailKey, null);
      reportSaving();
      void clearGuardrailStatusAction(reviewId, guardrailKey).then((result) =>
        reportDone(result.error),
      );
      return;
    }
    setStatus(next);
    onStatus?.(guardrailKey, next);
    reportSaving();
    void setGuardrailStatusAction(
      reviewId,
      guardrailKey,
      next,
      note || null,
    ).then((result) => reportDone(result.error));
  }

  function handleNoteChange(value: string) {
    setNote(value);
    if (noteTimerRef.current) clearTimeout(noteTimerRef.current);
    if (!status) return;
    noteTimerRef.current = setTimeout(() => {
      reportSaving();
      void setGuardrailStatusAction(
        reviewId,
        guardrailKey,
        status,
        value || null,
      ).then((result) => reportDone(result.error));
    }, DEBOUNCE_MS);
  }

  return (
    <div className="review-guardrail" data-status={status ?? undefined}>
      <span className="review-guardrail-label">{label}</span>
      <div className="review-segmented" role="group" aria-label={label}>
        {options.map((option) => (
          <button
            key={option}
            aria-pressed={status === option}
            data-status={status === option ? option : undefined}
            type="button"
            onClick={() => handleClick(option)}
          >
            {GUARDRAIL_STATUS_LABELS[option]}
          </button>
        ))}
      </div>
      {status && options.includes(status) ? (
        noteOpen ? (
          <GrowText
            value={note}
            onChange={(e) => handleNoteChange(e.target.value)}
            placeholder="Notiz (optional)"
            className="review-guardrail-note"
          />
        ) : (
          <button type="button" className="review-link review-guardrail-add" onClick={() => setNoteOpen(true)}>
            + Notiz
          </button>
        )
      ) : null}
    </div>
  );
}

type ExtraKey = keyof typeof fields;
function Extra({
  name,
  review,
  hint = "",
  openChart,
  renderChart,
  label,
  value: controlledValue,
  onChange: controlledChange,
}: {
  label?: string;
  openChart?: (ticker: string) => void;
  renderChart?: (ticker: string) => React.ReactNode;
  name: ExtraKey;
  review: DailyReviewRow;
  hint?: string;
  value?: string;
  onChange?: (value: string) => void;
}) {
  const ctx = useContext(SaveStatusContext)!;
  const [ownValue, ownSet] = useAutosaveTextWithContext(
    review[name] ?? "",
    (v) => updateReviewFieldsAction(review.id, { [name]: v }),
    ctx,
  );
  const value = controlledValue ?? ownValue;
  const set = controlledChange ?? ownSet;
  if (name !== "plays")
    return (
      <Field label={label ?? fields[name]}>
        <ShadowTextarea
          value={value}
          onChange={set}
          placeholder={hint}
          rows={3}
        />
      </Field>
    );
  const saved = readPlays(value);
  const plays: string[][] = saved.length ? saved : [["", ""]];
  if (isNoPlay(plays[0])) return (
    <div className="review-play">
      <div className="review-inline">
        <strong>Heute kein Easiest Money.</strong>
        <button type="button" onClick={() => set(JSON.stringify([["", noPlayReason(plays[0])]]))}>Doch eintragen</button>
      </div>
      <Field label="Warum nicht? (optional)">
        <ShadowTextarea value={noPlayReason(plays[0])} rows={2} placeholder="Zum Beispiel: Longs alle maximal extended."
          onChange={(note) => set(JSON.stringify([[NO_PLAY, note || NO_PLAY_NOTE]]))} />
      </Field>
    </div>
  );
  return (
    <>
      {plays.map(([ticker, note], i) => {
        function update(k: number, v: string) {
          const copy = plays.map((p) => [...p]);
          copy[i][k] = v;
          set(JSON.stringify(copy));
        }
        return (
          <div key={i} className="review-play">
            <div className="review-inline">
              <input
                aria-label="Ticker"
                placeholder="Ticker"
                value={ticker}
                className="review-play-ticker"
                onChange={(e) => update(0, e.target.value.toUpperCase())}
              />
              <button
                type="button"
                disabled={!ticker.trim()}
                onClick={() => openChart?.(ticker.trim())}
              >
                Im Chart-Tab öffnen
              </button>
            </div>
            {ticker.trim() && renderChart ? renderChart(ticker.trim()) : null}
            <Field label="Kommentar zum Play">
              <ShadowTextarea
                value={note}
                onChange={(v) => update(1, v)}
                placeholder="Hier frei diktieren oder schreiben …"
              />
            </Field>
            {i > 0 && (
              <button
                onClick={() =>
                  set(JSON.stringify(plays.filter((_, j) => i !== j)))
                }
              >
                Play entfernen
              </button>
            )}
          </div>
        );
      })}
      {(!plays[0][0].trim() || !plays[0][1].trim()) && (
        <p className="review-missing">Für den Abschluss fehlen noch ein Move oder ein Kommentar.</p>
      )}
      <div className="review-inline">
        <button type="button" onClick={() => set(JSON.stringify([...plays, ["", ""]]))}>
          + Weiteres Play
        </button>
        {plays.length === 1 && !plays[0][0].trim() && (
          <button type="button" onClick={() => set(JSON.stringify([[NO_PLAY, plays[0][1].trim() || NO_PLAY_NOTE]]))}>Heute keins</button>
        )}
      </div>
    </>
  );
}

function SessionPerformance({ snapshot }: { snapshot: Snapshot }) {
  const p = snapshot.performance;
  const floating = floatingPerformance(snapshot);
  const decisive = p.wins + p.losses;
  const signed = (amount: number) => (
    <span className={amount > 0 ? "text-positive" : amount < 0 ? "text-negative" : undefined}>
      {amount > 0 ? "+" : ""}{amount.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
    </span>
  );
  const stats = [
    { title: "Trades", items: [
      ["Einstiege", p.trades], ["Wins", p.wins], ["Losses", p.losses],
      ["Partials", p.partials], ["Offen", p.open],
      ["Winrate", decisive ? `${Math.round(p.wins / decisive * 100)} %` : "—"],
    ] },
    { title: "Realisiert", items: [
      ["R Gains / Losses", p.measuredR ? <>{signed(p.gainsR)} / {signed(p.lossesR)} R</> : "—"],
      ["$ Gains / Losses", p.missingUsd && !p.gainsUsd && !p.lossesUsd
        ? "—" : <>{signed(p.gainsUsd)} / {signed(p.lossesUsd)} USD</>],
    ] },
    { title: "Offene Positionen", items: [
      ["Floating $", floating.usdCount || floating.positions === 0 ? <>{signed(floating.usd)} USD</> : "—"],
      ["Floating R", floating.rCount || floating.positions === 0 ? <>{signed(floating.r)} R</> : "—"],
      ["Floating Risk $ / R", floating.positions === undefined ? "—" : <>
        {floating.unknownRiskUsd && !floating.riskUsd ? "—"
          : `${floating.referenceRiskUsd ? "≈ " : ""}${floating.riskUsd.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD`}
        {" / "}{floating.riskR} R
      </>],
    ] },
  ] as const;
  return (
    <Block title="Performance">
      {snapshot.local ? (
        <>
          <div className="session-performance">
            {stats.map(({ title, items }) => (
              <div key={title} className="session-performance-card">
                <h4>{title}</h4>
                <dl>
                  {items.map(([label, value]) => (
                    <div key={label}>
                      <dt className="text-xs text-muted-foreground">{label}</dt>
                      <dd className="font-semibold tabular-nums">{value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            Trades = heutige Einstiege inkl. Adds. Wins und Losses = heute vollständig geschlossene Einstiege, inkl. Altbestand. Offen = Einstiege mit Restbestand.
            {p.breakeven > 0 ? ` Breakeven: ${p.breakeven}.` : ""}
            {p.missingR > 0 ? ` R auf Basis der belegten Initialstops (${p.missingR} Zuordnungen ohne R).` : ""}
            {p.missingUsd > 0 ? ` Bei ${p.missingUsd} Ausführungen fehlt das IBKR-Ergebnis.` : ""}
            {floating.positions !== undefined && floating.usdCount < floating.positions
              ? ` Floating $: ${floating.usdCount}/${floating.positions} Positionen mit IBKR-P&L.` : ""}
            {p.open > 0 && floating.rCount < p.open
              ? ` Floating R: ${floating.rCount}/${p.open} offene Einstiege mit belegtem Setup-R und Kurs/P&L.` : ""}
            {floating.referenceRiskUsd > 0 ? " ≈ Dollar-Risiko enthält Stop-Referenzen mit Status REPLACED." : ""}
            {floating.unknownRiskUsd > 0 ? ` Dollar-Risiko unvollständig (${floating.unknownRiskUsd} ohne Stopkurs).` : ""}
            {snapshot.incomplete ? " Die Fill-Historie ist unvollständig." : ""}
          </p>
        </>
      ) : <p className="text-sm text-muted-foreground">IBKR-Import fehlt.</p>}
    </Block>
  );
}

export function DailyReviewForm({
  tradeDate,
  review,
  watchlist: initialWatchlist,
  trades: initialTrades,
  guardrails: initialGuardrails,
  tradeFieldSuggestions,
  focusHabits = [],
  reviewSeconds = 0,
  carried = null,
  imported = true,
  initialSnapshot,
}: {
  focusHabits?: string[];
  /** "Was ich ab heute ändern muss" of the last reviewed session. */
  carried?: CarriedSentence | null;
  /** Broker data exists for this day. Without it the page opens with the plan, not with empty numbers. */
  imported?: boolean;
  initialSnapshot?: Promise<Snapshot | null>;
  reviewSeconds?: number;
  tradeDate: string;
  review: DailyReviewRow;
  watchlist: DailyReviewWatchlistRow[];
  trades: DailyReviewTradeRow[];
  guardrails: DailyReviewGuardrailRow[];
  tradeFieldSuggestions: {
    setup: string[];
    trigger_tactic: string[];
    stop_logic: string[];
  };
}) {
  const saveStatusState = useSaveStatusState();
  const visual = tradeDate >= visualDailyStart;
  const router = useRouter();
  // Read once on opening: a finished day opens as a sheet, and in edit mode with folded chapters.
  const [finished] = useState(() => visual && getDailyReviewStatus(review, tradeDate).status === "complete");
  const [reading, setReading] = useState(finished);
  const [watchlist, setWatchlist] = useState(initialWatchlist);
  const [tab, select] = useState(0),
    [ticker, pick] = useState("");
  const [chartStart, setChartStart] = useState({ daily: false, revision: 0 });
  const [snapshot, show] = useState<Snapshot>({
    ...compute([], tradeDate),
    notice: "Importarchiv wird geladen …",
  });
  // Until the import archive answered, a missing chart only means "not loaded yet".
  const snapshotReady = snapshot.notice !== "Importarchiv wird geladen …";
  const [reload, retry] = useState(0);
  useEffect(() => {
    let live = true;
    const first = reload === 0 ? initialSnapshot : undefined;
    // A promise handed over by the server is a bare thenable: its then() returns
    // nothing, so it is wrapped before anything is chained to it.
    (first
      ? new Promise<Snapshot | null>((resolve, reject) => { first.then(resolve, reject); }).then((r) => r ?? broker(tradeDate))
      : broker(tradeDate))
      .then((r) => {
        if (live) show(r);
      })
      .catch(() => {
        if (live)
          show({
            ...compute([], tradeDate),
            notice:
              "Importarchiv nicht erreichbar · Anmeldung und Migration prüfen",
          });
      });
    return () => {
      live = false;
    };
    // The promise belongs to the first render of this day; later loads ask again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tradeDate, reload]);
  const benchmarks = ["QQQ", "SPY"];
  const symbols = Array.from(
    new Set([
      ...benchmarks,
      ...Object.keys(snapshot.local?.charts ?? {}),
      ...snapshot.events.map((e) => e.symbol),
      ...watchlist.map((w) => w.ticker),
      ...initialTrades.map((t) => t.ticker),
      ...snapshot.pulse.map((e) => e.symbol),
      ticker,
    ]),
  ).filter(Boolean);
  const selected = symbols.includes(ticker) ? ticker
    : symbols.find((symbol) => snapshot.local?.charts[symbol]) ?? symbols[0];
  function jump(symbol: string, daily = false) {
    setChartStart((previous) => ({ daily, revision: previous.revision + 1 }));
    pick(symbol);
    select(3);
    window.scrollTo(0, 0);
  }
  async function download(json: boolean) {
    const content = json
      ? JSON.stringify(
          { ...(await exportDaily(tradeDate)), broker: snapshot },
          null,
          2,
        )
      : (await getMarkdownExportAction(tradeDate)).data;
    if (!content) {
      setMarkdownState({ status: "error", message: "Export fehlgeschlagen" });
      return;
    }
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([content], { type: "text/plain;charset=utf-8" }),
    );
    link.download = tradeDate + (json ? ".json" : ".md");
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  const [trades, setTrades] = useState(initialTrades);
  const [, startTransition] = useTransition();
  const [markdownState, setMarkdownState] = useState<{
    status: "idle" | "loading" | "copied" | "error";
    message?: string;
  }>({
    status: "idle",
  });

  const contextValue = useMemo(
    () => ({
      reportSaving: saveStatusState.reportSaving,
      reportDone: saveStatusState.reportDone,
    }),
    [saveStatusState.reportSaving, saveStatusState.reportDone],
  );

  const saveField = useCallback(
    (patch: Parameters<typeof updateReviewFieldsAction>[1]) =>
      updateReviewFieldsAction(review.id, patch),
    [review.id],
  );

  const [riskPct, onRiskPctChange] = useAutosaveNumberWithContext(
    review.risk_pct,
    (value) => saveField({ risk_pct: value }),
    parseOptionalNumber,
    contextValue,
  );
  const [rValueUsd, onRValueUsdChange] = useAutosaveNumberWithContext(
    review.r_value_usd,
    (value) => saveField({ r_value_usd: value }),
    parseOptionalNumber,
    contextValue,
  );
  const [nlvClose, onNlvCloseChange] = useAutosaveNumberWithContext(
    review.nlv_close,
    (value) => saveField({ nlv_close: value }),
    parseOptionalNumber,
    contextValue,
  );
  // Ticker plan for the session: one click premarket, a second click on the
  // same number clears it. Saved immediately, like every click in the review.
  const [tickerPlan, setTickerPlan] = useState<number | null>(review.ticker_plan ?? null);
  const pickTickerPlan = (value: number) => {
    const next = tickerPlan === value ? null : value;
    setTickerPlan(next);
    saveStatusState.reportSaving();
    void saveField({ ticker_plan: next }).then((result) => saveStatusState.reportDone(result.error));
  };
  const [tractionRecentTrades, onTractionRecentTradesChange] =
    useAutosaveTextWithContext(
      review.traction_recent_trades ?? "",
      (value) => saveField({ traction_recent_trades: value || null }),
      contextValue,
    );
  const [personalState, onPersonalStateChange] = useAutosaveTextWithContext(
    review.personal_state ?? "",
    (value) => saveField({ personal_state: value || null }),
    contextValue,
  );
  const [focusLevel, onFocusLevelChange] = useAutosaveNumberWithContext(
    review.focus_level,
    (value) => saveField({ focus_level: value }),
    parseFocusLevel,
    contextValue,
  );
  const [whatWentWell, onWhatWentWellChange] = useAutosaveTextWithContext(
    review.what_went_well ?? "",
    (value) => saveField({ what_went_well: value || null }),
    contextValue,
  );
  const [whatWentWrong, onWhatWentWrongChange] = useAutosaveTextWithContext(
    review.what_went_wrong ?? "",
    (value) => saveField({ what_went_wrong: value || null }),
    contextValue,
  );
  const [whatToImprove, onWhatToImproveChange] = useAutosaveTextWithContext(
    review.what_to_improve ?? "",
    (value) => saveField({ what_to_improve: value || null }),
    contextValue,
  );
  const [whatToRepeat, onWhatToRepeatChange] = useAutosaveTextWithContext(
    review.what_to_repeat ?? "",
    (value) => saveField({ what_to_repeat: value || null }),
    contextValue,
  );
  const [guardrailsNote, onGuardrailsNoteChange] = useAutosaveTextWithContext(
    review.guardrails_note ?? "",
    (value) => saveField({ guardrails_note: value || null }),
    contextValue,
  );
  const [selfGrade, onSelfGradeChange] = useAutosaveTextWithContext(
    review.self_grade ?? "",
    (value) => saveField({ self_grade: value || null }),
    contextValue,
  );
  const [sessionPlan, onSessionPlanChange] = useAutosaveTextWithContext(
    review.session_plan ?? "",
    (value) => saveField({ session_plan: value || null }),
    contextValue,
  );
  const [opportunitySpike, onOpportunitySpikeChange] =
    useAutosaveTextWithContext(
      review.opportunity_spike ?? "",
      (value) => saveField({ opportunity_spike: value || null }),
      contextValue,
    );
  const [portfolioManagement, onPortfolioManagementChange] =
    useAutosaveTextWithContext(
      review.portfolio_management ?? "",
      (value) => saveField({ portfolio_management: value || null }),
      contextValue,
    );
  const [tradesNotes, onTradesNotesChange] = useAutosaveTextWithContext(
    review.trades_notes ?? "",
    (value) => saveField({ trades_notes: value || null }),
    contextValue,
  );
  const [postSessionReview, onPostSessionReviewChange] =
    useAutosaveTextWithContext(
      review.post_session_review ?? "",
      (value) => saveField({ post_session_review: value || null }),
      contextValue,
    );

  const [intradayNote, setIntradayNote] = useAutosaveTextWithContext(
    review.intraday_note ?? "",
    (value) => saveField({ intraday_note: value || null }),
    contextValue,
  );
  // Fields that used to live inside <Extra> are lifted here so the
  // chapter status (done / summary) updates live while typing.
  const [plays, onPlaysChange] = useAutosaveTextWithContext(
    review.plays ?? "",
    (value) => saveField({ plays: value }),
    contextValue,
  );
  const [reminders, onRemindersChange] = useAutosaveTextWithContext(
    review.reminders ?? "",
    (value) => saveField({ reminders: value }),
    contextValue,
  );
  const [doing, onDoingChange] = useAutosaveTextWithContext(
    review.doing ?? "",
    (value) => saveField({ doing: value }),
    contextValue,
  );
  const [being, onBeingChange] = useAutosaveTextWithContext(
    review.being ?? "",
    (value) => saveField({ being: value }),
    contextValue,
  );
  const [coach, onCoachChange] = useAutosaveTextWithContext(
    review.coach ?? "",
    (value) => saveField({ coach: value }),
    contextValue,
  );
  const [guardrailLive, setGuardrailLive] = useState(
    () => new Map(initialGuardrails.map((row) => [row.guardrail_key, row.status])),
  );
  const onGuardrailStatus = useCallback((key: string, status: DailyReviewGuardrailStatus | null) => {
    setGuardrailLive((previous) => {
      const next = new Map(previous);
      if (status) next.set(key, status);
      else next.delete(key);
      return next;
    });
  }, []);
  const { note: overviewNote, rows: savedHabits } = readDailyFocus(postSessionReview);
  const dailyHabits = savedHabits ?? focusHabits.map((behavior) => ({ behavior, grade: "", comment: "" }));
  const grade = selfGrade.trim();
  // A weekly focus habit and a guardrail can describe the same rule
  // ("Nur Ticker aus der Watchlist" / "Nur Namen von der Vorab-Watchlist").
  // From the visual layout on, such a guardrail is graded once — as the
  // focus habit — and no longer asked a second time. Its rows stay in the
  // database and in the export untouched.
  const habitText = dailyHabits.map((row) => row.behavior.toLocaleLowerCase("de")).join(" ");
  const focusGuardrails = visual ? [
    ...(/watchlist|mit plan|geplant/.test(habitText) ? ["source"] : []),
    ...(/trigger/.test(habitText) ? ["own_trigger"] : []),
  ] : [];
  const breachOnly = visual && tradeDate >= GUARDRAIL_BREACH_START;
  const guardrailLabel = (key: string, label: string) =>
    key === "own_trigger" ? "Entry abgewartet" : key === "daily_limit" ? "Vereinbartes Entry-Limit eingehalten" : breachOnly ? guardrailTitle(key, tradeDate) : label;
  // "Tageslimit 3 Ticker" is counted automatically since 2026-12-19 (slot pill
  // against the premarket ticker plan), so it is no longer asked as a click.
  const guardrailRules = DAILY_REVIEW_GUARDRAILS.filter((rule) =>
    !["freq_stop", "stop_sacred"].includes(rule.key) && !focusGuardrails.includes(rule.key)
    && !(visual && rule.key === "daily_limit"));
  const guardrailStatus = new Map(initialGuardrails.map((row) => [row.guardrail_key, row]));
  const held = guardrailRules.filter((rule) => {
    const status = guardrailLive.get(rule.key);
    return status === "held" || status === "override";
  }).length;
  const playRows = readPlays(plays);
  const commentedPlays = playRows.filter(([ticker, note]) => ticker?.trim() && note?.trim());
  const graded = dailyHabits.filter((row) => row.grade).length;
  const guardrailsSet = guardrailRules.filter((rule) => guardrailLive.has(rule.key)).length;
  const breached = guardrailRules.filter((rule) => GUARDRAIL_BREACHES.includes(guardrailLive.get(rule.key)!)).map((rule) => guardrailLabel(rule.key, rule.label));
  const guardrailText = !breachOnly ? `${held}/${guardrailRules.length} Guardrails eingehalten`
    : breached.length ? `${breached.length} ${breached.length === 1 ? "Guardrail" : "Guardrails"} verletzt` : "";
  // Stored checks of the package, turned around for tickers planned as a short.
  const entryDay = useMemo(() => entryChecksFor(snapshot.local, watchlist), [snapshot.local, watchlist]);
  const entryChecks = entryDay?.items ?? [];
  const inBook = useMemo(() => heldAtOpen(snapshot, tradeDate), [snapshot, tradeDate]);
  // The day's own positions; until its import they are the ones of the session before.
  const positions = useMemo(() => portfolioOf(snapshot, parseOptionalNumber(riskPct).value) ?? snapshot.before ?? null, [snapshot, riskPct]);
  const morning = visual && !imported && !snapshot.local;
  // Only tickers with L or S are the plan of the day, as soon as one has a direction.
  const watched = useMemo(() => watchedOnly(watchlist), [watchlist]);
  const planText = useMemo(() => planSentence(planOutcomes(watchlist, entryDay?.items ?? [], snapshot, tradeDate)), [watchlist, entryDay, snapshot, tradeDate]);
  // Directions already written in the plan and not set on the list yet.
  const planSides = useMemo(() => {
    const found = sidesFromPlan(sessionPlan, watchlist.map((row) => row.ticker));
    return watchlist.flatMap((row) => found[row.ticker] && !row.side ? [{ row, side: found[row.ticker] }] : []);
  }, [sessionPlan, watchlist]);
  // Shadowlist decisions still missing: tickers with a signal (or no check) that
  // were neither traded nor marked Verpasst / Skip.
  const signalOf = (ticker: string) => signalFor(entryChecks.find((item) => item.ticker === ticker.trim().toUpperCase())?.status ?? "?");
  const reasonsOpen = watchlist.filter((row) => needsDecision(signalOf(row.ticker)) && !normalizeDecision(row.coverage_status)
    && !inBook.has(row.ticker.trim().toUpperCase()) && !watched.has(row.ticker.trim().toUpperCase())).map((row) => row.ticker);
  const listSummary = !watchlist.length ? "Watchlist leer"
    : !watchlist.some((row) => row.side) ? `${watchlist.length} Ticker · ${watchlist.map((row) => row.ticker).join(", ")}`
    : `geplant ${watchlist.filter((row) => row.side).map((row) => `${row.ticker} ${sideLabel[row.side!]}`).join(", ")}${watched.size ? ` · ${watched.size} beobachtet` : ""}`;
  const intradayText = intradayMarkdown(intradayNote);
  type ChapterMeta = NavChapter & { summary?: string };
  const chapterMeta: ChapterMeta[][] = [
    [
      ...(morning ? [{ id: "d-portfolio", label: "Portfolio", auto: true, done: Boolean(positions),
        summary: positions ? portfolioSummary(positions) : "" }] : []),
      { id: "d-risk", label: "Risiko & Watchlist", done: Boolean((riskPct || rValueUsd) && watchlist.length),
        summary: [riskPct && `${riskPct.replace(".", ",")} % je Trade`, tickerPlan != null && `max. ${tickerPlan} Ticker`, listSummary].filter(Boolean).join(" · ") },
      { id: "d-traction", label: "Traktion & Equity", auto: true, done: Boolean(snapshot.pulse.length || snapshot.equity),
        summary: "Letzte 12 Einstiege und Equity-Kurve" },
      { id: "d-plan", label: "Premarket Plan", done: Boolean(sessionPlan.trim()), summary: clip(richPreview(sessionPlan)) },
      { id: "d-temp", label: "Morning Temperature", done: Boolean(personalState.trim() && (focusLevel || visual)),
        summary: [focusLevel && `Fokus ${focusLevel}/5`, clip(personalState, 90)].filter(Boolean).join(" · ") },
    ],
    [
      { id: "d-intraday", label: "Intraday Report Card", optional: true, done: Boolean(intradayText.trim()),
        summary: clip(intradayText) || "Optional · nur wenn Zeit ist" },
      { id: "d-trades", label: "Trades & Portfolio", done: Boolean(tradesNotes.trim() || trades.length),
        summary: `${snapshot.events.length} Ausführungen${tradesNotes.trim() ? " · " + clip(tradesNotes, 80) : ""}` },
    ],
    [
      { id: "d-ems", label: "Easiest Money", done: commentedPlays.length > 0, summary: commentedPlays.map((row) => isNoPlay(row) ? "Heute keins" : row[0]).join(", ") },
      { id: "d-card", label: "Fokus & Guardrails",
        done: graded === dailyHabits.length && (breachOnly || guardrailsSet === guardrailRules.length),
        summary: `${graded}/${dailyHabits.length} Fokus benotet · ${breachOnly && !breached.length ? "kein Guardrail verletzt" : breachOnly ? `verletzt: ${breached.join(", ")}` : guardrailText}` },
      { id: "d-close", label: "Abschluss & Note",
        done: Boolean(selfGrade.trim() && (overviewNote.trim() || (whatWentWell.trim() && (whatToImprove.trim() || whatToRepeat.trim())))),
        summary: [selfGrade.trim() && `Note ${selfGrade.trim()}`, clip(overviewNote || whatWentWell, 90)].filter(Boolean).join(" · ") },
      { id: "d-entry", label: "Entry-Check & Shadowlist", done: entryChecks.length > 0 && reasonsOpen.length === 0,
        summary: !entryChecks.length ? "Kommt mit dem Kurspaket nach Handelsschluss"
          : reasonsOpen.length ? `Entscheidung offen: ${reasonsOpen.join(", ")}`
          : planText || watchlist.filter((row) => normalizeDecision(row.coverage_status) || signalOf(row.ticker) === "traded")
            .map((row) => `${row.ticker} ${signalOf(row.ticker) === "traded" ? "gehandelt" : normalizeDecision(row.coverage_status)}${row.coverage_reason ? ` (${row.coverage_reason})` : ""}`)
            .join(" · ") || "Kein Signal auf der Watchlist" },
      { id: "d-coach", label: "AI-Coaching-Fazit", optional: true, done: Boolean(coach.trim()), summary: coach.trim() ? clip(richPreview(coach)) : "Optional · separates Coaching einfügen" },
    ],
    [],
  ];
  const tabMeta = ["Premarket", "Trading Session", "Postmarket", "Charts"].map((label, index) => {
    const counted = chapterMeta[index].filter((chapter) => !chapter.auto && !chapter.optional);
    return { label, short: index === 1 ? "Session" : undefined, total: counted.length, done: counted.filter((chapter) => chapter.done).length };
  });
  const chapter = (id: string) => {
    for (const list of chapterMeta) {
      const index = list.findIndex((item) => item.id === id);
      if (index >= 0) {
        const item = list[index];
        return { id, step: visual ? index + 1 : undefined, done: visual ? item.done : undefined, auto: visual ? item.auto : undefined,
          optional: visual ? item.optional : undefined, summary: item.summary || undefined,
          // Optional chapters stay folded until opened; they are never "open work".
          // The broker data arrives a moment later, so a finished day cannot wait for "done".
          defaultOpen: !visual || (item.optional ? false : item.auto || (!item.done && !(finished && id === "d-entry"))) };
      }
    }
    return { id };
  };
  const intraday = readIntraday(intradayNote);
  // Finished days: one sheet instead of the four phases. The charts keep their tab.
  const sheet = () => <DaySheet
    day={tradeDate} snapshot={snapshot} pick={jump} grade={grade}
    overview={overviewNote} learned={whatWentWell} change={whatToImprove} repeat={whatToRepeat} being={being} doing={doing} wentWrong={whatWentWrong}
    tradesNotes={tradesNotes} portfolio={portfolioManagement} positions={positions} plays={playRows}
    plan={sessionPlan} marketContext={review.market_context} opportunity={opportunitySpike}
    personal={personalState} focusLevel={focusLevel} reminders={reminders} risk={riskPct} tickerPlan={tickerPlan}
    intradayNote={intraday.note} intradayRows={intraday.rows ?? []} habits={dailyHabits}
    guardrails={guardrailRules.map((rule) => {
      const status = guardrailLive.get(rule.key);
      return { label: guardrailLabel(rule.key, rule.label), status, statusLabel: status && GUARDRAIL_STATUS_LABELS[status], note: guardrailStatus.get(rule.key)?.note };
    })}
    breachOnly={breachOnly} guardrailsNote={guardrailsNote} watchlist={watchlist} planText={planText} checks={entryChecks} held={inBook} coach={coach}
    equity={snapshot.pulse.length || snapshot.equity ? <div id="sheet-equity" className="sheet-part"><h2>Traktion &amp; Equity</h2>{tractionContent()}</div> : null}
  />;
  const sheetParts = [
    { id: "sheet-fazit", label: "Fazit" },
    ...(snapshot.events.length || tradesNotes.trim() ? [{ id: "sheet-trades", label: "Trades" }] : []),
    ...(positions?.rows.length ? [{ id: "sheet-portfolio", label: "Portfolio" }] : []),
    ...(sessionPlan.trim() ? [{ id: "sheet-plan", label: "Plan" }] : []),
    ...(coach.trim() ? [{ id: "sheet-coach", label: "Coaching" }] : []),
    ...(snapshot.pulse.length || snapshot.equity ? [{ id: "sheet-equity", label: "Equity" }] : []),
  ];

  function takePlanSides() {
    const before = planSides;
    const set = (value: (id: string) => Side | null) => setWatchlist((rows) => rows.map((row) =>
      before.some((item) => item.row.id === row.id) ? { ...row, side: value(row.id) } : row));
    set((id) => before.find((item) => item.row.id === id)!.side);
    saveStatusState.reportSaving();
    void Promise.all((["long", "short"] as const).map((side) =>
      updateWatchlistTickersAction(before.filter((item) => item.side === side).map((item) => item.row.id), { side }))).then((results) => {
      const error = results.find((result) => result.error)?.error ?? null;
      if (error) set(() => null);
      saveStatusState.reportDone(error);
    });
  }

  function handleAddTradeCard() {
    startTransition(async () => {
      const result = await addTradeCardAction(review.id);
      if (result.data) setTrades((prev) => [...prev, result.data]);
    });
  }

  function handleUpdateTradeCard(
    id: string,
    patch: Partial<DailyReviewTradeRow>,
  ) {
    setTrades((prev) =>
      prev.map((t) => (t.id === id ? { ...t, ...patch } : t)),
    );
  }

  function handleRemoveTradeCard(id: string) {
    setTrades((prev) => prev.filter((t) => t.id !== id));
    startTransition(async () => {
      await removeTradeCardAction(id);
    });
  }

  async function handleCopyMarkdown() {
    setMarkdownState({ status: "loading" });
    const result = await getMarkdownExportAction(tradeDate);
    if (result.error || !result.data) {
      setMarkdownState({
        status: "error",
        message: result.error ?? "Export fehlgeschlagen.",
      });
      return;
    }
    try {
      await navigator.clipboard.writeText(result.data);
      setMarkdownState({ status: "copied" });
      setTimeout(() => setMarkdownState({ status: "idle" }), 2500);
    } catch {
      setMarkdownState({
        status: "error",
        message: "Zwischenablage nicht verfügbar.",
      });
    }
  }

  const t = (visualTitle: string, legacyTitle: string) => (visual ? visualTitle : legacyTitle);
  const coveredHabits = (behavior: string) => {
    const lower = behavior.toLocaleLowerCase("de");
    return focusGuardrails.filter((key) => (key === "source" ? /watchlist|mit plan|geplant/ : /trigger/).test(lower));
  };

  return (
    <SaveStatusContext.Provider value={contextValue}>
      <div className={visual ? "review-v2" : undefined}>
        {visual && (imported || snapshot.local || parseOptionalNumber(nlvClose).value != null) && <PerformanceHeader snapshot={snapshot} nlv={parseOptionalNumber(nlvClose).value}
          override={parseOptionalNumber(rValueUsd).value} grade={grade} guardrails={guardrailText} breached={breached.length > 0}
          plan={parseOptionalNumber(riskPct).value} tickerPlan={tickerPlan} reading={reading}
          portfolio={reading || tab === 3 ? null : positions} pick={jump}
          onSaved={() => retry((revision) => revision + 1)} />}
        <SectionNav
          label="Abschnitte im Daily Review"
          tabs={reading ? [{ label: "Tagesblatt", done: 0, total: 0 }, { label: "Charts", done: 0, total: 0 }] : tabMeta}
          activeTab={reading ? tab === 3 ? 1 : 0 : tab}
          onTab={(index) => select(reading ? index ? 3 : 0 : index)}
          plain={reading}
          chapters={reading ? tab === 3 ? [] : sheetParts : chapterMeta[tab].map(({ id, label, done, auto }) => ({ id, label, done, auto }))}
          right={<>
            <SaveStatusIndicator status={saveStatusState.status} error={saveStatusState.error} />
            {visual && <ReviewTimer day={tradeDate} area="daily" initialSeconds={reviewSeconds} />}
            {visual && <button type="button" aria-pressed={reading} onClick={() => {
              if (!reading) router.refresh();
              // What is added to a finished day belongs to the evening.
              else if (tab === 0) select(2);
              setReading(!reading);
            }}>{reading ? "Bearbeiten" : "Lesen"}</button>}
          </>}
        />
        {visual && tab === 0 && !reading && (carried || dailyHabits.length > 0) && <aside className="carry" aria-label="Vorsatz für heute">
          {carried && <blockquote>
            <p>{carried.text}</p>
            <footer>Das wolltest du {carried.kind === "repeat" ? "von" : "ab"} {new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "2-digit", month: "2-digit", timeZone: "UTC" }).format(new Date(`${carried.day}T12:00:00Z`))} {carried.kind === "repeat" ? "wiederholen" : "ändern"}</footer>
          </blockquote>}
          {dailyHabits.length > 0 && <ul aria-label="Fokus der Woche">{dailyHabits.map(({ behavior }) => <li key={behavior}>{behavior}</li>)}</ul>}
        </aside>}
        {snapshot.notice && !(reading && snapshot.local) && <p className="review-notice">{visual ? snapshot.notice.replace(/\d{4}-(\d\d)-(\d\d) (\d\d:\d\d):\d\d/, "$2.$1., $3") : snapshot.notice}</p>}
        <div hidden={reading}><PackageImport
          day={tradeDate}
          snapshot={snapshot}
          done={() => retry((r) => r + 1)}
        /></div>
        {reading && tab < 3 && sheet()}

        <div hidden={tab !== 0 || reading}>
          {morning && <Block title="Portfolio" {...chapter("d-portfolio")}>
            {positions ? <>
              <h3 className="review-subhead">{portfolioDate(positions, tradeDate)}</h3>
              <PortfolioList portfolio={positions} pick={jump} />
            </> : <p className="portfolio-wait">{snapshotReady
              ? `Für ${new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "2-digit", month: "2-digit", timeZone: "UTC" }).format(new Date(`${adjacentTradingWeekday(tradeDate, -1)}T12:00:00Z`))} fehlt der Import.`
              : "Wird geladen …"}</p>}
          </Block>}
          <Block title={t("Risiko & Watchlist", "1 · Risk Assessment")} {...chapter("d-risk")}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Field label={visual ? "Max. Risiko je Trade (%)" : "Risk %"}>
                <input
                  value={riskPct}
                  onChange={(e) => onRiskPctChange(e.target.value)}
                  placeholder="z.B. 0,5"
                  inputMode="decimal"
                  className="w-full"
                />
              </Field>
              <Field label="1% in USD">
                <input
                  value={rValueUsd}
                  onChange={(e) => onRValueUsdChange(e.target.value)}
                  placeholder="z.B. 35"
                  inputMode="decimal"
                  className="w-full"
                />
              </Field>
              {!visual && <Field label="NLV Close (optional)">
                <input
                  value={nlvClose}
                  onChange={(e) => onNlvCloseChange(e.target.value)}
                  placeholder="wird im Gespräch live gezogen"
                  inputMode="decimal"
                  className="w-full"
                />
              </Field>}
            </div>
            <div className="review-ticker-plan">
              <span className="review-field-label">Max. Ticker heute</span>
              <div className="review-why-chips" role="radiogroup" aria-label="Max. Ticker heute">
                {[1, 2, 3, 4, 5, 6].map((value) => (
                  <button key={value} type="button" role="radio" aria-checked={tickerPlan === value}
                    data-guide={value === 3 ? "true" : undefined} onClick={() => pickTickerPlan(value)}>{value}</button>
                ))}
              </div>
              <small>Richtzahl 3. Vor der Session festlegen, passend zu Watchlist und offener Heat. Über dem eigenen Plan zählt als Bruch, über 3 nur als Hinweis.</small>
            </div>
            <Field label="Watchlist">
              <p className="mb-2 text-sm text-muted-foreground">
                {SHADOW_TEXTS.watchlist}
              </p>
              <WatchlistChips
                reviewId={review.id}
                items={watchlist}
                onListChange={setWatchlist}
              />
              {visual && watchlist.length > 0 && <small className="review-side-hint">Mit L oder S ist ein Ticker geplant. Die übrigen gelten dann nur als beobachtet und werden abends nicht abgefragt.</small>}
            </Field>
            {!visual && tractionContent()}
          </Block>

          {visual && <Block title="Traktion & Equity" {...chapter("d-traction")}>
            {tractionContent()}
          </Block>}

          <Block title={t("Premarket Plan", "2 · Premarket Plan")} {...chapter("d-plan")}>
            <Field label="Plan, Gedankengänge & Marktumgebung">
              <ShadowTextarea
                value={sessionPlan}
                onChange={onSessionPlanChange}
                placeholder={SHADOW_TEXTS.sessionPlan}
                rows={7}
              />
            </Field>
            {review.market_context && <Extra name="market_context" review={review} />}
            {review.opportunity_spike && (
              <Field label="Opportunity Spike">
                <ShadowTextarea
                  value={opportunitySpike}
                  onChange={onOpportunitySpikeChange}
                  placeholder={SHADOW_TEXTS.opportunitySpike}
                  rows={2}
                />
              </Field>
            )}
          </Block>

          {/* Outside the chapter, so it stays in sight when the finished plan is folded. */}
          {visual && planSides.length > 0 && <div className="plan-sides">
            <p>Richtung laut Plan: <strong>{planSides.map(({ row, side }) => `${row.ticker} ${sideLabel[side]}`).join(", ")}</strong></p>
            <button type="button" onClick={takePlanSides}>Übernehmen</button>
          </div>}

          <Block title={t("Morning Temperature", "3 · Morning Temperature")} {...chapter("d-temp")}>
            <Field label="Persönliche Lage / Mentales">
              <ShadowTextarea
                value={personalState}
                onChange={onPersonalStateChange}
                placeholder={SHADOW_TEXTS.personalState}
              />
            </Field>
            {/* The 1–5 scale stood on 4 whatever the day was like (2026-12-23); it only shows where it holds a value. */}
            {(!visual || review.focus_level != null) && <Field label="Fokus">
              {visual ? (
                <div className="review-focus-scale" role="radiogroup" aria-label="Fokus">
                  {focusLevel && !["1", "2", "3", "4", "5"].includes(focusLevel) && <span className="review-pill">bisher · {focusLevel}</span>}
                  {[
                    ["1", "Unfokussiert, gedanklich woanders"],
                    ["2", "Deutlich eingeschränkt, etwa müde oder abgelenkt"],
                    ["3", "Normal"],
                    ["4", "Klar und präsent"],
                    ["5", "Maximale Stärke"],
                  ].map(([level, meaning]) => (
                    <button key={level} type="button" role="radio" aria-checked={focusLevel === level} title={meaning}
                      onClick={() => onFocusLevelChange(focusLevel === level ? "" : level)}>
                      <strong>{level}</strong><small>{meaning}</small>
                    </button>
                  ))}
                </div>
              ) : (
                <select
                  aria-label="Fokus"
                  value={focusLevel}
                  onChange={(e) => onFocusLevelChange(e.target.value)}
                  className="w-full max-w-sm"
                >
                  <option value="">—</option>
                  {focusLevel && !["1", "2", "3", "4", "5"].includes(focusLevel) && (
                    <option value={focusLevel}>{focusLevel} · bisheriger Wert</option>
                  )}
                  <option value="1">1 · Unfokussiert, gedanklich woanders</option>
                  <option value="2">2 · Deutlich eingeschränkt, etwa müde oder abgelenkt</option>
                  <option value="3">3 · Normal</option>
                  <option value="4">4 · Klar und präsent</option>
                  <option value="5">5 · Maximale Stärke</option>
                </select>
              )}
            </Field>}
            {/* Replaced by the sentence carried over from the last session (2026-12-22). */}
            {(!visual || review.reminders?.trim()) && <Extra
              name="reminders"
              review={review}
              value={reminders}
              onChange={onRemindersChange}
              hint="Woran soll ich noch denken? Was will ich heute bewusst machen?"
            />}
            {!visual && <div className="review-focus-today">
              <span className="review-field-label">Fokus für heute</span>
              {dailyHabits.length ? (
                <ul>
                  {dailyHabits.map(({ behavior }) => <li key={behavior}>{behavior}</li>)}
                </ul>
              ) : <p className="text-sm text-muted-foreground">Für diese Woche sind noch keine Fokus-Gewohnheiten eingetragen.</p>}
            </div>}
          </Block>
        </div>

        <div hidden={tab !== 1 || reading}>
          {!visual && <SectionDivider label="Trading Session" />}

          <Block title={t("Intraday Report Card", "4 · Intraday Report Card")} {...chapter("d-intraday")}>
            <IntradaySegments value={intradayNote} onChange={setIntradayNote} day={visual ? tradeDate : undefined} />
          </Block>

          <Block title={t("Trades & Portfolio", "5 · Trades & Portfolio")} {...chapter("d-trades")}>
            <h3 className="review-subhead">{visual ? "Ausführungen · ET / deutsche Zeit" : "Ausführungen · deutsche Zeit"}</h3>
            {visual && <ExecutionTimeline snapshot={snapshot} pick={jump} />}
            <div className="review-executions">
            {snapshot.events.map((e) => {
              const action = e.action.startsWith("Entry") ? "NEW"
                : e.action.startsWith("Add") ? "ADD"
                : e.action === "Partial" ? "PARTIAL"
                : e.action.startsWith("Exit →") ? "EXIT / NEW" : "EXIT";
              const realized = e.realized;
              const entry = action === "NEW" || action === "ADD";
              const singleLegacyEntry = entry && !snapshot.events.some((event) =>
                event.symbol === e.symbol && event.id !== e.id && /^(Entry|Add) /.test(event.action),
              );
              const stop = entry
                ? e.initial_stop ?? (singleLegacyEntry ? snapshot.local?.charts[e.symbol]?.stop : undefined)
                : undefined;
              const initialUsd = stop === undefined ? undefined
                : Number(Math.abs((e.price - stop) * e.qty).toFixed(8));
              const referenceUsd = parseOptionalNumber(rValueUsd).value;
              const base = visual ? snapshot.openingNlvUsd : referenceUsd ? referenceUsd * 100 : null;
              const actualPct = initialUsd != null && base ? initialUsd * 100 / base : null;
              const planned = tradeRiskLimit(parseOptionalNumber(riskPct).value, e.plannedRiskPct);
              const offPlan = exceedsTradeRisk(actualPct, planned);
              return (
              <button
                type="button"
                className="execution"
                data-action={action}
                key={e.id}
                onClick={() => jump(e.symbol)}
              >
                <span>
                  {visual ? <>{eastern(e.stamp).slice(11)} ET <small className="block text-muted-foreground">{berlinTime(e.stamp)} DE</small></> : new Date(e.stamp).toLocaleTimeString("de-DE", {
                    timeZone: "Europe/Berlin",
                  })}
                </span>
                <span>
                  <b>{e.symbol} <span className="review-action">{action}</span></b>
                  <small className="ml-2 text-muted-foreground" title={e.action}>
                    {Math.abs(e.qty)}
                  </small>
                  {initialUsd !== undefined && (
                    <small className="block text-muted-foreground">
                      Stop {stop?.toFixed(2)} USD · Initial $ {initialUsd.toFixed(2)}
                      {actualPct != null && ` · Initialrisiko ${decimal.format(actualPct)} %`}
                      {initialUsd > 0 ? " · Initial R 1,00" : ""}
                      {visual && planned != null && <> · Trade-Limit {decimal.format(planned)} %
                        {offPlan !== null && <span title="Slippage-Toleranz bis 0,1 Prozentpunkte über dem Trade-Limit" className="review-pill ml-1" data-tone={offPlan ? "amber" : "green"}>{offPlan ? "Abweichung" : "im Soll"}</span>}
                      </>}
                    </small>
                  )}
                </span>
                <span className={realized === undefined || realized === 0 ? "text-muted-foreground" : realized > 0 ? "text-positive" : "text-negative"}>
                  {realized === undefined || ((action === "NEW" || action === "ADD") && realized === 0)
                    ? "—"
                    : `${realized > 0 ? "+" : ""}${realized.toFixed(2)} USD`}
                </span>
                <span>{e.price.toFixed(3)} $ ↗{visual && e.exitR != null && <SignedRBar value={e.exitR} />}</span>
              </button>
              );
            })}
            </div>
            {tradeDate >= TRADES_FREITEXT_CUTOVER_DATE ? (
              <Field label="Trades und Portfolio Management">
                <ShadowTextarea
                  value={tradesNotes}
                  onChange={onTradesNotesChange}
                  placeholder="Trades, Entscheidungen und Änderungen an bestehenden Positionen"
                  rows={8}
                />
              </Field>
            ) : (
              <>
                <div className="flex items-center gap-2">
                  <select defaultValue="neue_position">
                    <option value="neue_position">Neue Position</option>
                  </select>
                  <button type="button" onClick={handleAddTradeCard}>
                    + Hinzufügen
                  </button>
                </div>
                <div className="space-y-3">
                  {trades.map((trade) => (
                    <TradeCard
                      key={trade.id}
                      trade={trade}
                      suggestions={tradeFieldSuggestions}
                      useMergedSetupField={
                        tradeDate >= SETUP_MERGE_CUTOVER_DATE
                      }
                      onUpdate={handleUpdateTradeCard}
                      onRemove={handleRemoveTradeCard}
                    />
                  ))}
                </div>
              </>
            )}
            {(review.portfolio_management || tradeDate < TRADES_FREITEXT_CUTOVER_DATE) && (
              <details className="rounded border border-border p-3 text-sm">
                <summary className="cursor-pointer">Bisherige Portfolio-Notizen</summary>
                <Field label="Portfolio Management">
                  <ShadowTextarea
                    value={portfolioManagement}
                    onChange={onPortfolioManagementChange}
                    placeholder={SHADOW_TEXTS.portfolioManagement}
                    rows={4}
                  />
                </Field>
              </details>
            )}
          </Block>
        </div>

        <div hidden={tab !== 2 || reading}>
          {!visual && <SectionDivider label="Postmarket" />}
          {!visual && <SessionPerformance snapshot={snapshot} />}
          <Block title={t("Easiest Money · Move des Tages", "6 · Easiest Money · Move des Tages")} {...chapter("d-ems")}>
            <p className="text-sm text-muted-foreground">
              Universum: Ticker aus dem Marktausblick der Woche und den Watchlists bis zu diesem Handelstag.
            </p>
            <Extra
              openChart={(symbol) => jump(symbol, true)}
              renderChart={visual ? (symbol) => (
                <div className="review-inline-chart">
                  <FallbackReplay
                    key={`${symbol}-${snapshot.local?.asOf ?? ""}`}
                    ready={snapshotReady}
                    initialDaily
                    fixedTimeframe={false}
                    cleanMarks
                    chart={snapshot.local?.charts[symbol]}
                    day={tradeDate}
                    symbol={symbol}
                    events={snapshot.events.filter((event) => event.symbol === symbol)}
                  />
                </div>
              ) : undefined}
              name="plays"
              review={review}
              value={plays}
              onChange={onPlaysChange}
            />
          </Block>

          <Block title={t("Fokus & Guardrails", "Daily Report Card")} {...chapter("d-card")}>
            <div className="space-y-2">
              <h3 className="review-subhead">{visual ? "Fokus der Woche" : "7 · Fokus"}</h3>
              <DailyFocusFields habits={dailyHabits}
                onChange={(habits) => onPostSessionReviewChange(writeDailyFocus(overviewNote, habits))}
                annotate={visual ? (behavior) => {
                  const keys = coveredHabits(behavior);
                  if (!keys.length) return null;
                  return <span className="review-inline review-covered">
                    {keys.filter((key) => guardrailLive.has(key)).map((key) => {
                      const status = guardrailLive.get(key);
                      const rule = DAILY_REVIEW_GUARDRAILS.find((item) => item.key === key)!;
                      return <span key={key} className="review-pill" data-status={status}
                        title="Diese Regel wird über den Fokus bewertet und nicht mehr zusätzlich als Guardrail abgefragt.">
                        ersetzt Guardrail „{guardrailLabel(key, rule.label)}“{status ? ` · bisher ${GUARDRAIL_STATUS_LABELS[status]}` : ""}
                      </span>;
                    })}
                  </span>;
                } : undefined} />
            </div>
            <div>
              <h3 className="review-subhead">{breachOnly ? "Guardrails" : visual ? `Guardrails · ${held}/${guardrailRules.length} eingehalten` : "8 · Guardrails"}</h3>
              {breachOnly && <p className="text-sm text-muted-foreground">Nur anklicken, was du gebrochen hast. Alles andere zählt als eingehalten.</p>}
              <div className="review-guardrails">
                {DAILY_REVIEW_GUARDRAILS.filter(
                  (g) =>
                    (!["freq_stop", "stop_sacred"].includes(g.key) ||
                    initialGuardrails.some((r) => r.guardrail_key === g.key)) && !focusGuardrails.includes(g.key)
                    && !(visual && g.key === "daily_limit"),
                ).map((g) => (
                  <GuardrailRow
                    key={g.key}
                    reviewId={review.id}
                    guardrailKey={g.key}
                    label={guardrailLabel(g.key, g.label)}
                    current={initialGuardrails.find(
                      (row) => row.guardrail_key === g.key,
                    )}
                    onStatus={onGuardrailStatus}
                    options={breachOnly ? GUARDRAIL_BREACHES : undefined}
                  />
                ))}
              </div>
              {(!breachOnly || review.guardrails_note) && <div className="mt-2">
                <ShadowTextarea
                  value={guardrailsNote}
                  onChange={onGuardrailsNoteChange}
                  placeholder={SHADOW_TEXTS.guardrailsNote}
                  rows={2}
                />
              </div>}
            </div>
            {!visual && <>
              <Field label="9 · Was ich heute gelernt habe">
                <ShadowTextarea value={whatWentWell} onChange={onWhatWentWellChange} placeholder={SHADOW_TEXTS.whatWentWell} />
              </Field>
              <Field label="10 · Was ich ab heute ändern muss">
                <ShadowTextarea value={whatToImprove} onChange={onWhatToImproveChange} placeholder={SHADOW_TEXTS.whatToImprove} rows={2} />
              </Field>
              <Extra name="doing" label="11 · Doing" review={review} value={doing} onChange={onDoingChange} hint="Wie war die Entscheidung mit dem Wissen von damals?" />
              <Extra name="being" label="12 · Being" review={review} value={being} onChange={onBeingChange} hint="Wie ging es mir und was hat das verändert?" />
              <Field label="13 · Gesamtüberblick">
                <ShadowTextarea
                  value={overviewNote}
                  onChange={(value) => onPostSessionReviewChange(savedHabits ? writeDailyFocus(value, savedHabits) : value)}
                  placeholder="Meine persönliche Zusammenfassung"
                />
              </Field>
              <Field label="14 · Self Grade">
                <select value={selfGrade} data-grade={selfGrade} onChange={(e) => onSelfGradeChange(e.target.value)}>
                  <option value="">—</option>
                  {selfGrade && !reportGrades.some((grade) => grade === selfGrade) && <option value={selfGrade}>Archiv · {selfGrade}</option>}
                  {reportGrades.map((grade) => <option key={grade} value={grade}>{grade} · {gradeMeaning[grade]}</option>)}
                </select>
              </Field>
              <GradeLegend />
            </>}
          </Block>

          {/* One closing chapter (2026-12-19): a free overall Fazit first (stream of
              thought, may be diffuse), then the grade, because it decides the question:
              A and B days are asked what to repeat, the others what to change. A field
              that already holds text always stays. Doing was folded away. */}
          {visual && <Block title="Abschluss & Note" {...chapter("d-close")}>
            <Field label="Gesamtfazit">
              <ShadowTextarea
                value={overviewNote}
                onChange={(value) => onPostSessionReviewChange(savedHabits ? writeDailyFocus(value, savedHabits) : value)}
                placeholder="Freier Gedankenfluss: Prozess, Gefühl, Markt, alles, was heute hängen bleibt. Darf diffus sein."
                rows={6}
              />
            </Field>
            <div>
              <span className="review-field-label">Self Grade</span>
              <GradePicker label="Self Grade" value={selfGrade} onChange={onSelfGradeChange} />
              {selfGrade && reportGrades.some((item) => item === selfGrade) && (
                <p className="mt-2 text-sm text-muted-foreground">{gradeMeaning[selfGrade as keyof typeof gradeMeaning]}</p>
              )}
            </div>
            <div className="review-two-col">
              <Field label="Was ich heute gelernt habe">
                <ShadowTextarea value={whatWentWell} onChange={onWhatWentWellChange} placeholder={SHADOW_TEXTS.whatWentWell} />
              </Field>
              {(isGoodDay(grade) || review.what_to_repeat || whatToRepeat.trim()) && <Field label="Was will ich davon wiederholen?">
                <ShadowTextarea value={whatToRepeat} onChange={onWhatToRepeatChange} placeholder={SHADOW_TEXTS.whatToRepeat} rows={2} />
              </Field>}
              {(!isGoodDay(grade) || review.what_to_improve || whatToImprove.trim()) && <Field label="Was ich ab heute ändern muss">
                <ShadowTextarea value={whatToImprove} onChange={onWhatToImproveChange} placeholder={SHADOW_TEXTS.whatToImprove} rows={2} />
              </Field>}
            </div>
            <Extra name="being" label="Being" review={review} value={being} onChange={onBeingChange}
              hint="Wie ging es mir, welches Gefühl wollte ich nicht aushalten, und was hat das verändert?" />
            {review.doing?.trim() && <Extra name="doing" label="Doing" review={review} value={doing} onChange={onDoingChange} hint="Wie war die Entscheidung mit dem Wissen von damals?" />}
            {review.what_went_wrong && (
              <Field label="Was lief nicht gut">
                <ShadowTextarea value={whatWentWrong} onChange={onWhatWentWrongChange} placeholder={SHADOW_TEXTS.whatWentWrong} />
              </Field>
            )}
          </Block>}

          {!visual && review.what_went_wrong && (
            <Field label="Was lief nicht gut">
              <ShadowTextarea value={whatWentWrong} onChange={onWhatWentWrongChange} placeholder={SHADOW_TEXTS.whatWentWrong} />
            </Field>
          )}

          <Block title={t("Entry-Check & Shadowlist", "15 · Long-Entry-Check · Watchlist")} {...chapter("d-entry")}>
            {visual && <WatchlistCoverage rows={watchlist} checks={entryChecks} held={inBook} watched={watched} planText={planText} charts={snapshot.local?.charts ?? {}} day={tradeDate}
              partial={Boolean(snapshot.local?.asOf && eastern(snapshot.local.asOf) < `${tradeDate} 16:00:00`)}
              onRowChange={(id, patch) => setWatchlist((rows) => rows.map((row) => row.id === id ? { ...row, ...patch } : row))} />}
            {visual && watchlist.length > 0 && <ShadowlistStoryButton tradeDate={tradeDate} />}
            {visual && entryDay?.items.length ? (
              <details className="review-fold">
                <summary>Entry-Modelle im Detail · {entryDay.items.length} Ticker</summary>
                <EntryCheckGrid checks={entryDay} />
              </details>
            ) : snapshot.local?.entryChecks ? (
              <div className="space-y-2">
                {snapshot.local.entryChecks.items.map(({ ticker, status, entries, fidelity, complete }) => (
                  <details key={ticker} className="rounded border border-border p-2">
                    <summary className="cursor-pointer font-semibold">{ticker} · {status}{fidelity ? ` · ${fidelity}` : ""}</summary>
                    <ul className="mt-2 space-y-1 text-sm">
                      {["m5 ORB", "m15 ORB", "m30 ORB", "SVWAP Reclaim"].map((model) => {
                        const entry = entries.find((item) => item.model === model);
                        return <li key={model}>{model} · {entry ? `${entry.time} ET · ${entry.level.toFixed(2)} USD · ${entry.stops.map((stop) => `${stop.reference} ${stop.level.toFixed(2)}: ${stop.stopped === null ? "offen" : stop.stopped ? "gerissen" : "gehalten"}`).join(" / ")}` : !complete ? "Kursdaten unvollständig" : "kein Trigger im geprüften Datensatz"}</li>;
                      })}
                    </ul>
                  </details>
                ))}
              </div>
            ) : <p className="text-sm text-muted-foreground">Der Entry-Check wird mit dem Kurspaket nach dem regulären Handelsschluss gespeichert.</p>}
          </Block>

          <Block title={t("AI-Coaching-Fazit", "16 · AI-Coaching-Fazit")} {...chapter("d-coach")}>
            <Extra
              name="coach"
              review={review}
              value={coach}
              onChange={onCoachChange}
              hint="Separates Coaching einfügen"
            />
          </Block>
        </div>

        <div hidden={tab !== 3}>
          {!visual && <SectionDivider label="17 · Charts" />}
          <section className="review-charts">
            <div className="controls">
              {symbols.map((sym) => (
                <button
                  key={sym}
                  type="button"
                  className={benchmarks.includes(sym) ? "benchmark-ticker" : undefined}
                  aria-pressed={sym === selected}
                  onClick={() => pick(sym)}
                >
                  {sym}
                </button>
              ))}
            </div>
            {tab === 3 && selected ? (
              <FallbackReplay
                key={`${selected}-${snapshot.local?.asOf ?? ""}-${reload}-${chartStart.revision}`}
                ready={snapshotReady}
                initialDaily={chartStart.daily}
                fixedTimeframe={false}
                cleanMarks={visual}
                chart={snapshot.local?.charts[selected]}
                day={tradeDate}
                symbol={selected}
                events={snapshot.events.filter((e) => e.symbol === selected)}
              />
            ) : (
              <p>Keine Ticker für diesen Tag.</p>
            )}
          </section>
        </div>
        <div className="review-export">
          {markdownState.status === "error" ? (
            <span className="text-xs text-negative">
              {markdownState.message}
            </span>
          ) : null}
          {markdownState.status === "copied" ? (
            <span className="text-xs text-positive">
              In Zwischenablage kopiert
            </span>
          ) : null}
          <button type="button" onClick={() => download(true)}>JSON</button>
          <button type="button" onClick={() => download(false)}>Markdown</button>
          <button
            type="button"
            onClick={handleCopyMarkdown}
            disabled={markdownState.status === "loading"}
          >
            Markdown kopieren
          </button>
          <a href={`/daily-review/pdf?date=${tradeDate}`}>
            PDF exportieren
          </a>
        </div>
      </div>
    </SaveStatusContext.Provider>
  );

  // Plain render helper (not a component), so the equity chart keeps its
  // state across re-renders while typing elsewhere on the page.
  function tractionContent() {
    return <>
      {(!visual || snapshot.pulse.length > 0) && <h3 className="review-subhead">Deine letzten {visual ? snapshot.pulse.length : 12} Einstiege</h3>}
      {visual ? <RiskBars fromEnd entries={snapshot.pulse.map((lot) => ({
        key: lot.id, label: lot.symbol, sublabel: `${lot.qty > 0 ? "Long" : "Short"} ${eastern(lot.stamp).slice(8, 10)}.${eastern(lot.stamp).slice(5, 7)}.`,
        value: tractionR(lot, snapshot), open: lot.left > 1e-8,
      }))} onPick={(id) => {
        const lot = snapshot.pulse.find((entry) => entry.id === id);
        if (lot) jump(lot.symbol);
      }} /> : <>
        <small>
          Ältester Einstieg links · Teilfills zählen einmal · grün bei
          profitablem Partial oder Nettogewinn · BE am Einstand
        </small>
        <div className="pulses">
          {snapshot.pulse.map((e) => (
            <button
              key={e.id}
              type="button"
              className="bubble"
              data-result={e.status}
              onClick={() => jump(e.symbol)}
              title={
                eastern(e.stamp) + " ET · " + e.net.toFixed(2) + " USD"
              }
            >
              <b>{e.symbol}</b>
              <small>{e.qty > 0 ? "Long" : "Short"}</small>
              <small>{e.status}</small>
              <small>{eastern(e.stamp).slice(5, 10)}</small>
            </button>
          ))}
        </div>
      </>}
      {snapshot.equity && (
        <EquityCurve series={snapshot.equity} tradeDate={tradeDate} />
      )}
      {review.traction_recent_trades && (
        <Field label="Traktion in den letzten 3, 6, 12 Trades?">
          <ShadowTextarea
            value={tractionRecentTrades}
            onChange={onTractionRecentTradesChange}
            placeholder={SHADOW_TEXTS.tractionRecentTrades}
            rows={2}
          />
        </Field>
      )}
    </>;
  }
}

// Helpers used only above — split out so the hooks accept an explicit
// context value instead of relying on the Provider being mounted yet
// (the hooks run once per field at the top of DailyReviewForm, before
// the Provider's children — including this component itself — commit).
function useAutosaveTextWithContext(
  initialValue: string,
  save: (value: string) => Promise<{ error: string | null }>,
  ctx: { reportSaving: () => void; reportDone: (error: string | null) => void },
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
    [save, ctx],
  );

  return [value, onChange] as const;
}

function useAutosaveNumberWithContext(
  initialValue: number | null,
  save: (value: number | null) => Promise<{ error: string | null }>,
  parse: (raw: string) => { value: number | null; error?: string },
  ctx: { reportSaving: () => void; reportDone: (error: string | null) => void },
) {
  const [raw, setRaw] = useState(
    initialValue === null ? "" : String(initialValue),
  );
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
    [save, parse, ctx],
  );

  return [raw, onChange] as const;
}
