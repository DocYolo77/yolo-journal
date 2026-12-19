"use client";

import { useEffect } from "react";
import { broker } from "@/app/daily-review/feeds";
import { exportDaily } from "@/app/daily-review/actions";
import { berlinTime, compute, extras, fields, eastern, floatingPerformance, type Snapshot } from "@/lib/review-engine";
import { intradayMarkdown, readDailyFocus, writeDailyFocus } from "@/lib/daily-report-card";
import { getDailyReviewStatus } from "@/lib/daily-review-status";
import { decimal, visualDailyStart } from "@/lib/review-visuals";
import { useRouter } from "next/navigation";
import { GradeChip, ReviewReading, type ReadingGroup } from "./review-reading";
import { PerformanceHeader } from "./performance-header";
import { RiskBars } from "./risk-bars";
import { SignedRBar } from "./risk-bars";
import { EntryCheckGrid, ExecutionTimeline } from "./execution-viz";
import { tractionR } from "@/lib/performance-metrics";
import { GradeLegend } from "./grade-legend";
import { gradeMeaning, reportGrades } from "@/lib/report-grades";
import { DailyFocusFields, IntradaySegments } from "./daily-report-card";
import { PackageImport } from "./package-import";
import { Replay } from "./replay";
import { EquityCurve } from "./equity-curve";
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
  GUARDRAIL_STATUS_ORDER,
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
    return <span className="text-xs text-muted-foreground">&nbsp;</span>;
  const label =
    status === "saving"
      ? "Speichert…"
      : status === "error"
        ? (error ?? "Fehler beim Speichern")
        : "Gespeichert";
  return (
    <span
      className={`text-xs ${status === "error" ? "text-negative" : "text-muted-foreground"}`}
    >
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
      <label className="mb-1 block text-xs font-medium text-muted-foreground">
        {label}
      </label>
      {children}
    </div>
  );
}

function Block({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-lg border border-border bg-surface/40 p-4">
      <h2 className="mb-3 text-sm font-semibold text-foreground">{title}</h2>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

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
  const [draft, setDraft] = useState("");
  const [, startTransition] = useTransition();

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

  return (
    <div className="flex flex-wrap items-center gap-2">
      {items.map((item) => (
        <span
          key={item.id}
          className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-3 py-1 text-sm text-foreground"
        >
          {item.ticker}
          <button
            type="button"
            onClick={() => handleRemove(item.id)}
            className="text-muted-foreground hover:text-negative"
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
        className="w-28 rounded-full border border-dashed border-border bg-transparent px-3 py-1 text-sm text-foreground placeholder:text-muted-foreground/70 focus:border-accent focus:outline-none"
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
}: {
  reviewId: string;
  guardrailKey: string;
  label: string;
  current: DailyReviewGuardrailRow | undefined;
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
      reportSaving();
      void clearGuardrailStatusAction(reviewId, guardrailKey).then((result) =>
        reportDone(result.error),
      );
      return;
    }
    setStatus(next);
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
    <div className="rounded-md border border-border bg-background p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm text-foreground">{label}</span>
        <div className="flex flex-wrap gap-1">
          {GUARDRAIL_STATUS_ORDER.map((option) => (
            <button
              key={option}
              aria-pressed={status === option}
              data-status={status === option ? option : undefined}
              type="button"
              onClick={() => handleClick(option)}
              className={`rounded-md border px-2 py-1 text-xs transition-colors ${
                status === option
                  ? "border-accent bg-accent/10 text-accent"
                  : "border-border text-muted-foreground hover:border-accent/40 hover:text-foreground"
              }`}
            >
              {GUARDRAIL_STATUS_LABELS[option]}
            </button>
          ))}
        </div>
      </div>
      {status ? (
        <div className="mt-2">
          {noteOpen ? (
            <input
              value={note}
              onChange={(e) => handleNoteChange(e.target.value)}
              placeholder="Notiz (optional)"
              className="w-full rounded-md border border-border bg-surface px-2 py-1 text-xs text-foreground placeholder:text-muted-foreground/70 focus:border-accent focus:outline-none"
            />
          ) : (
            <button
              type="button"
              onClick={() => setNoteOpen(true)}
              className="text-xs text-muted-foreground hover:text-foreground"
            >
              + Notiz
            </button>
          )}
        </div>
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
  label,
}: {
  label?: string;
  openChart?: (ticker: string) => void;
  name: ExtraKey;
  review: DailyReviewRow;
  hint?: string;
}) {
  const ctx = useContext(SaveStatusContext)!;
  const [value, set] = useAutosaveTextWithContext(
    review[name] ?? "",
    (v) => updateReviewFieldsAction(review.id, { [name]: v }),
    ctx,
  );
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
  const plays: string[][] = value ? JSON.parse(value) : [["", ""]];
  return (
    <>
      {plays.map(([ticker, note], i) => {
        function update(k: number, v: string) {
          const copy = plays.map((p) => [...p]);
          copy[i][k] = v;
          set(JSON.stringify(copy));
        }
        return (
          <div key={i}>
            <input
              aria-label="Ticker"
              placeholder="Ticker"
              value={ticker}
              onChange={(e) => update(0, e.target.value.toUpperCase())}
            />
            <button
              disabled={!ticker.trim()}
              onClick={() => openChart?.(ticker.trim())}
            >
              Charts ↗
            </button>
            <details open>
              <summary>Kommentar zum Play</summary>
              <ShadowTextarea
                value={note}
                onChange={(v) => update(1, v)}
                placeholder="Hier frei diktieren oder schreiben …"
              />
            </details>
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
        <p>Für den Abschluss fehlen noch ein Move oder ein Kommentar.</p>
      )}
      <button onClick={() => set(JSON.stringify([...plays, ["", ""]]))}>
        + Weiteres Play
      </button>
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
}: {
  focusHabits?: string[];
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
  const [reading, setReading] = useState(() => visual && getDailyReviewStatus(review, tradeDate).status === "complete");
  const [sizingTolerance, setSizingTolerance] = useState(20);
  const [watchlist, setWatchlist] = useState(initialWatchlist);
  const [tab, select] = useState(0),
    [ticker, pick] = useState("");
  const [chartStart, setChartStart] = useState({ daily: false, revision: 0 });
  const [snapshot, show] = useState<Snapshot>({
    ...compute([], tradeDate),
    notice: "Importarchiv wird geladen …",
  });
  const [reload, retry] = useState(0);
  useEffect(() => {
    let live = true;
    broker(tradeDate)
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
  const { note: overviewNote, rows: savedHabits } = readDailyFocus(postSessionReview);
  const dailyHabits = savedHabits ?? focusHabits.map((behavior) => ({ behavior, grade: "", comment: "" }));
  const grade = selfGrade.trim();
  const guardrailRules = DAILY_REVIEW_GUARDRAILS.filter((rule) => !["freq_stop", "stop_sacred"].includes(rule.key));
  const guardrailStatus = new Map(initialGuardrails.map((row) => [row.guardrail_key, row]));
  const held = guardrailRules.filter((rule) => {
    const status = guardrailStatus.get(rule.key)?.status;
    return status === "held" || status === "override";
  }).length;
  const reviewReading: ReadingGroup[][] = [
    [
      { title: "Risk Assessment", fields: [
        ["Risiko", riskPct && riskPct + " %"], ["1% in USD", rValueUsd],
        ["Watchlist", watchlist.map(({ ticker }) => ticker).join(", ")], ["Traktion", tractionRecentTrades],
      ] },
      { title: "Premarket Plan", fields: [["Gameplan", sessionPlan], ["Marktkontext", review.market_context], ["Opportunity Spike", opportunitySpike]] },
      { title: "Morning Temperature", content: focusLevel ? <span className="review-pill">Fokus {focusLevel}/5</span> : undefined,
        fields: [["Persönliche Lage", personalState], ["Reminders", review.reminders], ["Fokus für heute", focusHabits.join(" · ")]] },
    ],
    [
      { title: "Intraday Report Card", fields: [["Verlauf", intradayMarkdown(intradayNote)]] },
      { title: "Trades & Portfolio", content: snapshot.events.length ? <ExecutionTimeline snapshot={snapshot} pick={jump} /> : undefined,
        fields: [["Trade-Kommentare", tradesNotes], ["Portfolio Management", portfolioManagement],
        ...snapshot.events.map((event) => [event.symbol, `${eastern(event.stamp).slice(11)} ET · ${berlinTime(event.stamp)} DE · ${event.action} · ${event.price.toFixed(3)} USD`] as const)] },
    ],
    [
      { title: "Easiest Money", fields: extras({ plays: review.plays }).map(([label, value]) => [label, value]) },
      { title: "Fokus", fields: [], content: dailyHabits.some((row) => row.grade || row.comment) ?
        <ul className="review-focus-read">{dailyHabits.map((row) => <li key={row.behavior}><strong>{row.behavior}</strong>
          {row.grade && <GradeChip grade={row.grade} />} {row.comment}</li>)}</ul> : undefined },
      { title: "Guardrails", content: <div className="review-inline">
        <strong>{held}/{guardrailRules.length} eingehalten</strong>
        {guardrailRules.map((rule) => {
          const row = guardrailStatus.get(rule.key);
          return <span key={rule.key} className="review-pill" data-status={row?.status} title={row?.note ?? undefined}>
            {rule.key === "own_trigger" ? "Entry abgewartet" : rule.label} · {row ? GUARDRAIL_STATUS_LABELS[row.status] : "offen"}
          </span>;
        })}
      </div>, fields: [["Notizen", guardrailsNote], ...initialGuardrails.filter((row) => row.note).map((row) =>
        [guardrailRules.find((rule) => rule.key === row.guardrail_key)?.label ?? row.guardrail_key, row.note] as const)] },
      { title: "Was ich heute gelernt habe", fields: [["", whatWentWell]] },
      { title: "Was ich ab heute ändern muss", fields: [["", whatToImprove]] },
      { title: "Doing", fields: [["", review.doing]] },
      { title: "Being", fields: [["", review.being]] },
      { title: "Gesamtüberblick", fields: [["", overviewNote], ["Was nicht gut lief", whatWentWrong]] },
      { title: "Self Grade", fields: [], content: grade ? <GradeChip grade={grade} /> : undefined },
      { title: "AI-Coaching-Fazit", fields: [["", review.coach]] },
      { title: "Long-Entry-Check", fields: [], content: snapshot.local?.entryChecks?.items.length
        ? <EntryCheckGrid checks={snapshot.local.entryChecks} /> : undefined },
    ],
  ];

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

  return (
    <SaveStatusContext.Provider value={contextValue}>
      <div className={visual ? "space-y-4 review-v2" : "space-y-4"}>
        <div className="flex items-center justify-end">
          <SaveStatusIndicator
            status={saveStatusState.status}
            error={saveStatusState.error}
          />
          {visual && <button type="button" className="ml-3" aria-pressed={reading} onClick={() => {
            if (!reading) router.refresh();
            setReading(!reading);
          }}>{reading ? "Bearbeiten" : "Lesen"}</button>}
        </div>
        {visual && <PerformanceHeader snapshot={snapshot} nlv={parseOptionalNumber(nlvClose).value}
          override={parseOptionalNumber(rValueUsd).value} grade={grade} held={held} rules={guardrailRules.length}
          plan={parseOptionalNumber(riskPct).value} reading={reading} showPositions={tab === 2}
          tolerance={sizingTolerance} onTolerance={setSizingTolerance}
          onSaved={() => retry((revision) => revision + 1)} />}
        <nav className="controls">
          {["Premarket", "Trading Session", "Postmarket", "Charts"].map(
            (title, i) => (
              <button
                key={title}
                aria-pressed={tab === i}
                onClick={() => select(i)}
              >
                {title}
              </button>
            ),
          )}
        </nav>
        <div className="controls">
          <small>{snapshot.notice}</small>
        </div>
        <div hidden={reading}><PackageImport
          day={tradeDate}
          snapshot={snapshot}
          done={() => retry((r) => r + 1)}
        /></div>
        {reading && tab < 3 && <ReviewReading groups={reviewReading[tab]} />}
        <div hidden={tab !== 0 || reading}>
          <Block title="1 · Risk Assessment">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Field label="Risk %">
                <input
                  value={riskPct}
                  onChange={(e) => onRiskPctChange(e.target.value)}
                  placeholder="z.B. 0,5"
                  inputMode="decimal"
                  className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/70 focus:border-accent focus:outline-none"
                />
              </Field>
              <Field label="1% in USD">
                <input
                  value={rValueUsd}
                  onChange={(e) => onRValueUsdChange(e.target.value)}
                  placeholder="z.B. 35"
                  inputMode="decimal"
                  className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/70 focus:border-accent focus:outline-none"
                />
              </Field>
              <Field label="NLV Close (optional)">
                <input
                  value={nlvClose}
                  onChange={(e) => onNlvCloseChange(e.target.value)}
                  placeholder="wird im Gespräch live gezogen"
                  inputMode="decimal"
                  className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/70 focus:border-accent focus:outline-none"
                />
              </Field>
            </div>
            <h3>Deine letzten 12 Einstiege</h3>
            {visual ? <RiskBars entries={snapshot.pulse.map((lot) => ({
              key: lot.id, label: lot.symbol, sublabel: `${lot.qty > 0 ? "Long" : "Short"} · ${eastern(lot.stamp).slice(0, 10)}`,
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
              <>
                <Field label="Traktion in den letzten 3, 6, 12 Trades?">
                  <ShadowTextarea
                    value={tractionRecentTrades}
                    onChange={onTractionRecentTradesChange}
                    placeholder={SHADOW_TEXTS.tractionRecentTrades}
                    rows={2}
                  />
                </Field>
              </>
            )}
            <Field label="Watchlist">
              <p className="mb-2 text-xs text-muted-foreground">
                {SHADOW_TEXTS.watchlist}
              </p>
              <WatchlistChips
                reviewId={review.id}
                items={watchlist}
                onListChange={setWatchlist}
              />
            </Field>
          </Block>

          <Block title="2 · Premarket Plan">
            <Field label="Plan, Gedankengänge & Marktumgebung">
              <ShadowTextarea
                value={sessionPlan}
                onChange={onSessionPlanChange}
                placeholder={SHADOW_TEXTS.sessionPlan}
                rows={7}
              />
            </Field>
            <Extra name="market_context" review={review} />
            {review.opportunity_spike && (
              <>
                <Field label="Opportunity Spike">
                  <ShadowTextarea
                    value={opportunitySpike}
                    onChange={onOpportunitySpikeChange}
                    placeholder={SHADOW_TEXTS.opportunitySpike}
                    rows={2}
                  />
                </Field>
              </>
            )}
          </Block>

          <Block title="3 · Morning Temperature">
            <Field label="Persönliche Lage / Mentales">
              <ShadowTextarea
                value={personalState}
                onChange={onPersonalStateChange}
                placeholder={SHADOW_TEXTS.personalState}
              />
            </Field>
            <Field label="Fokus">
              <select
                aria-label="Fokus"
                value={focusLevel}
                onChange={(e) => onFocusLevelChange(e.target.value)}
                className="w-full max-w-sm rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground focus:border-accent focus:outline-none"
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
            </Field>
            <Extra
              name="reminders"
              review={review}
              hint="Woran soll ich noch denken? Was will ich heute bewusst machen?"
            />
            <div className="space-y-2">
              <h3 className="font-bold">Fokus für heute</h3>
              {dailyHabits.length ? (
                <ul className="list-disc space-y-1 pl-5 text-sm">
                  {dailyHabits.map(({ behavior }) => <li key={behavior}>{behavior}</li>)}
                </ul>
              ) : <p className="text-sm text-muted-foreground">Für diese Woche sind noch keine Fokus-Gewohnheiten eingetragen.</p>}
            </div>
          </Block>
        </div>
        <div hidden={tab !== 1 || reading}>
          <SectionDivider label="Trading Session" />

          <Block title="4 · Intraday Report Card">
            <IntradaySegments value={intradayNote} onChange={setIntradayNote} day={visual ? tradeDate : undefined} />
          </Block>

          <Block title="5 · Trades & Portfolio">
            <h3>{visual ? "Ausführungen · ET / deutsche Zeit" : "Ausführungen · deutsche Zeit"}</h3>
            {visual && <ExecutionTimeline snapshot={snapshot} pick={jump} />}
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
              const planned = e.plannedRiskPct ?? parseOptionalNumber(riskPct).value;
              const offPlan = planned && actualPct !== null ? Math.abs(actualPct - planned) / planned * 100 > sizingTolerance : null;
              return (
              <button
                className="execution"
                key={e.id}
                onClick={() => jump(e.symbol)}
              >
                <span>
                  {visual ? <>{eastern(e.stamp).slice(11)} ET <small className="block text-muted-foreground">{berlinTime(e.stamp)} DE</small></> : new Date(e.stamp).toLocaleTimeString("de-DE", {
                    timeZone: "Europe/Berlin",
                  })}
                </span>
                <span>
                  <b>{e.symbol} {action}</b>
                  <small className="ml-2 text-muted-foreground" title={e.action}>
                    {Math.abs(e.qty)}
                  </small>
                  {initialUsd !== undefined && (
                    <small className="block text-muted-foreground">
                      Stop {stop?.toFixed(2)} USD · Initial $ {initialUsd.toFixed(2)}
                      {actualPct != null && ` · Initialrisiko ${decimal.format(actualPct)} %`}
                      {initialUsd > 0 ? " · Initial R 1,00" : ""}
                      {visual && planned != null && <> · Plan {decimal.format(planned)} %
                        {offPlan !== null && <span className="review-pill ml-1" data-tone={offPlan ? "amber" : "green"}>{offPlan ? "Abweichung" : "im Plan"}</span>}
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
                  <select
                    defaultValue="neue_position"
                    className="rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground focus:border-accent focus:outline-none"
                  >
                    <option value="neue_position">Neue Position</option>
                  </select>
                  <button
                    type="button"
                    onClick={handleAddTradeCard}
                    className="rounded-md border border-dashed border-border px-3 py-1.5 text-sm text-muted-foreground hover:border-accent hover:text-accent"
                  >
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
          <SectionDivider label="Postmarket" />
          {!visual && <SessionPerformance snapshot={snapshot} />}
          <Block title="6 · Easiest Money · Move des Tages">
            <p className="text-xs text-muted-foreground">
              Universum: Ticker aus dem Marktausblick der Woche und den Watchlists bis zu diesem Handelstag.
            </p>
            <Extra openChart={(symbol) => jump(symbol, true)} name="plays" review={review} />
          </Block>
          <Block title="Daily Report Card">
            <div className="space-y-2">
              <h3 className="font-bold">7 · Fokus</h3>
              <DailyFocusFields habits={dailyHabits}
                onChange={(habits) => onPostSessionReviewChange(writeDailyFocus(overviewNote, habits))} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">
                8 · Guardrails
              </label>
              <div className="space-y-1.5">
                {DAILY_REVIEW_GUARDRAILS.filter(
                  (g) =>
                    !["freq_stop", "stop_sacred"].includes(g.key) ||
                    initialGuardrails.some((r) => r.guardrail_key === g.key),
                ).map((g) => (
                  <GuardrailRow
                    key={g.key}
                    reviewId={review.id}
                    guardrailKey={g.key}
                    label={
                      g.key === "own_trigger"
                        ? "Entry abgewartet"
                        : g.key === "daily_limit"
                          ? "Vereinbartes Entry-Limit eingehalten"
                          : g.label
                    }
                    current={initialGuardrails.find(
                      (row) => row.guardrail_key === g.key,
                    )}
                  />
                ))}
              </div>
              <div className="mt-2">
                <ShadowTextarea
                  value={guardrailsNote}
                  onChange={onGuardrailsNoteChange}
                  placeholder={SHADOW_TEXTS.guardrailsNote}
                  rows={2}
                />
              </div>
            </div>
            <Field label="9 · Was ich heute gelernt habe">
              <ShadowTextarea
                value={whatWentWell}
                onChange={onWhatWentWellChange}
                placeholder={SHADOW_TEXTS.whatWentWell}
              />
            </Field>
            <Field label="10 · Was ich ab heute ändern muss">
              <ShadowTextarea
                value={whatToImprove}
                onChange={onWhatToImproveChange}
                placeholder={SHADOW_TEXTS.whatToImprove}
                rows={2}
              />
            </Field>
            <Extra
              name="doing"
              label="11 · Doing"
              review={review}
              hint="Wie war die Entscheidung mit dem Wissen von damals?"
            />
            <Extra
              name="being"
              label="12 · Being"
              review={review}
              hint="Wie ging es mir und was hat das verändert?"
            />
            <Field label="13 · Gesamtüberblick">
              <ShadowTextarea
                value={overviewNote}
                onChange={(value) => onPostSessionReviewChange(savedHabits ? writeDailyFocus(value, savedHabits) : value)}
                placeholder="Meine persönliche Zusammenfassung"
              />
            </Field>
            <Field label="14 · Self Grade">
              <select value={selfGrade} data-grade={selfGrade} onChange={(e) => onSelfGradeChange(e.target.value)}
                className="rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground">
                <option value="">—</option>
                {selfGrade && !reportGrades.some((grade) => grade === selfGrade) && <option value={selfGrade}>Archiv · {selfGrade}</option>}
                {reportGrades.map((grade) => <option key={grade} value={grade}>{grade} · {gradeMeaning[grade]}</option>)}
              </select>
            </Field>
            <GradeLegend />
          </Block>

            {review.what_went_wrong && (
              <>
                <Field label="Was lief nicht gut">
                  <ShadowTextarea
                    value={whatWentWrong}
                    onChange={onWhatWentWrongChange}
                    placeholder={SHADOW_TEXTS.whatWentWrong}
                  />
                </Field>
              </>
            )}
          <Block title="15 · Long-Entry-Check · Watchlist">
            {visual && snapshot.local?.entryChecks?.items.length ? <EntryCheckGrid checks={snapshot.local.entryChecks} /> : snapshot.local?.entryChecks ? (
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

          <Block title="16 · AI-Coaching-Fazit">
            <Extra
              name="coach"
              review={review}
              hint="Separates Coaching einfügen"
            />
          </Block>
        </div>
        <div hidden={tab !== 3}>
          <SectionDivider label="17 · Charts" />
          <div className="controls">
            {symbols.map((sym) => (
              <button
                key={sym}
                className={benchmarks.includes(sym) ? "benchmark-ticker" : undefined}
                aria-pressed={sym === selected}
                onClick={() => pick(sym)}
              >
                {sym}
              </button>
            ))}
          </div>
          {tab === 3 && selected ? (
            <Replay
              key={`${selected}-${snapshot.local?.asOf ?? ""}-${reload}-${chartStart.revision}`}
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
        </div>
        <div className="flex items-center justify-end gap-3 pt-2">
          {markdownState.status === "error" ? (
            <span className="text-xs text-negative">
              {markdownState.message}
            </span>
          ) : null}
          <button onClick={() => download(true)}>JSON</button>
          <button onClick={() => download(false)}>Markdown</button>
          {markdownState.status === "copied" ? (
            <span className="text-xs text-positive">
              In Zwischenablage kopiert
            </span>
          ) : null}
          <button
            type="button"
            onClick={handleCopyMarkdown}
            disabled={markdownState.status === "loading"}
            className="rounded-md border border-border px-3 py-1.5 text-sm text-foreground hover:border-accent hover:text-accent disabled:opacity-50"
          >
            Markdown kopieren
          </button>
          <a
            href={`/daily-review/pdf?date=${tradeDate}`}
            className="rounded-md border border-border px-3 py-1.5 text-sm text-foreground hover:border-accent hover:text-accent"
          >
            PDF exportieren
          </a>
        </div>
      </div>
    </SaveStatusContext.Provider>
  );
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
