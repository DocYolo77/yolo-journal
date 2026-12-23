"use server";
import { normalizeDecision, signalFor, signalText } from "@/lib/stock-coverage";
import { rvolOn, rvolText } from "@/lib/rvol";

import { readDailyFocus, readIntraday } from "@/lib/daily-report-card";
import {broker} from "./feeds"
import { eastern, heldAtOpen, summaries } from "@/lib/review-engine"
import { entryChecksFor } from "@/lib/daily-entry-check";
import { sideLabel, watchedOnly, type Side } from "@/lib/watchlist-side";
import { planLines, planOutcomes } from "@/lib/plan-outcome";
import { performanceLines, reviewMetrics } from "@/lib/performance-metrics";
import { visualDailyStart } from "@/lib/review-visuals";
import { revalidatePath } from "next/cache";
import {
  addTradeCard,
  addWatchlistTicker,
  buildMarkdownExport,
  clearGuardrailStatus,
  getDailyReviewData,
  getFieldSuggestions,
  removeTradeCard,
  removeWatchlistTicker,
  setGuardrailStatus,
  updateDailyReviewFields,
  updateTradeCard,
  updateWatchlistTicker,
  updateWatchlistTickers,
  type DailyReviewFieldPatch,
  type TradeAutocompleteField,
  type WatchlistPatch,
} from "@/lib/data/daily-review";
import type { DailyReviewGuardrailStatus } from "@/lib/supabase/types";

// Thin server-action wrappers around lib/data/daily-review.ts, called
// directly from the client autosave logic in daily-review-form.tsx
// (not through <form action=...> — every field saves independently on
// its own debounce, there is no single page-level submit).

export async function updateReviewFieldsAction(reviewId: string, patch: DailyReviewFieldPatch): Promise<{ error: string | null }> {
  const result = await updateDailyReviewFields(reviewId, patch);
  if (!result.error) revalidatePath("/daily-review");
  return result;
}

export async function addWatchlistTickerAction(reviewId: string, ticker: string) {
  const result = await addWatchlistTicker(reviewId, ticker);
  if (!result.error) revalidatePath("/daily-review");
  return result;
}

export async function updateWatchlistTickerAction(id: string, patch: WatchlistPatch) {
  const result = await updateWatchlistTicker(id, patch);
  if (!result.error) revalidatePath("/daily-review");
  return result;
}

/** One click, several tickers: "Skip für alle" and the directions read from the plan. */
export async function updateWatchlistTickersAction(ids: string[], patch: WatchlistPatch) {
  const result = await updateWatchlistTickers(ids, patch);
  if (!result.error) revalidatePath("/daily-review");
  return result;
}

export async function removeWatchlistTickerAction(id: string) {
  const result = await removeWatchlistTicker(id);
  if (!result.error) revalidatePath("/daily-review");
  return result;
}

export async function addTradeCardAction(reviewId: string) {
  const result = await addTradeCard(reviewId);
  if (!result.error) revalidatePath("/daily-review");
  return result;
}

export async function updateTradeCardAction(
  id: string,
  patch: Partial<{
    ticker: string;
    setup: string;
    trigger_tactic: string;
    stop_logic: string;
    setup_taktik_stop: string;
    what_happened: string;
    weitere_these: string;
  }>
) {
  const result = await updateTradeCard(id, patch);
  if (!result.error) revalidatePath("/daily-review");
  return result;
}

export async function removeTradeCardAction(id: string) {
  const result = await removeTradeCard(id);
  if (!result.error) revalidatePath("/daily-review");
  return result;
}

export async function setGuardrailStatusAction(
  reviewId: string,
  guardrailKey: string,
  status: DailyReviewGuardrailStatus,
  notes: string | null
) {
  const result = await setGuardrailStatus(reviewId, guardrailKey, status, notes);
  if (!result.error) revalidatePath("/daily-review");
  return result;
}

export async function clearGuardrailStatusAction(reviewId: string, guardrailKey: string) {
  const result = await clearGuardrailStatus(reviewId, guardrailKey);
  if (!result.error) revalidatePath("/daily-review");
  return result;
}

export async function getFieldSuggestionsAction(field: TradeAutocompleteField): Promise<string[]> {
  return getFieldSuggestions(field);
}

export async function exportDaily(day:string){
 const result=await getDailyReviewData(day)
 if(!result.data)throw Error("Export fehlgeschlagen")
 const metrics = day >= visualDailyStart ? reviewMetrics(await broker(day), result.data.review.nlv_close, result.data.review.risk_pct) : undefined;
 return {
   ...result.data,
   performance: metrics,
   daily_focus: readDailyFocus(result.data.review.post_session_review).rows,
   intraday_segments: readIntraday(result.data.review.intraday_note).rows,
 }
}
export async function getMarkdownExportAction(tradeDate: string): Promise<{ data: string; error: null } | { data: null; error: string }> {
  const result = await getDailyReviewData(tradeDate);
  if (result.error || !result.data) {
    return { data: null, error: result.error ?? "Markdown-Export konnte nicht erstellt werden." };
  }
  const snapshot = await broker(tradeDate);
  const performance = tradeDate >= visualDailyStart
    ? ["## Performance", ...performanceLines(reviewMetrics(snapshot, result.data.review.nlv_close, result.data.review.risk_pct))] : [];
  const shadow = tradeDate >= visualDailyStart ? shadowlistLines(result.data.watchlist, snapshot, tradeDate) : [];
  return { data: [buildMarkdownExport(result.data), ...performance, ...(shadow.length ? ["## Shadowlist", shadow.join("\n")] : []),
    "## IBKR",...summaries(snapshot)].join("\n\n"), error: null };
}

// First how the planned signals ended, then one line per watchlist ticker: decision
// (or Gehandelt), optional reason and note, the system signal and the day's RVOL.
// Rows with nothing to say are left out, before the first package all undecided ones.
function shadowlistLines(watchlist: { ticker: string; coverage_status: string | null; coverage_reason: string | null; note: string | null; side: Side | null }[],
  snapshot: Awaited<ReturnType<typeof broker>>, day: string) {
  const checks = entryChecksFor(snapshot.local, watchlist)?.items ?? [];
  const held = heldAtOpen(snapshot, day);
  const watched = watchedOnly(watchlist);
  const partial = Boolean(snapshot.local?.asOf && eastern(snapshot.local.asOf) < `${day} 16:00:00`);
  // Signals are only checked on a closed session.
  const plans = snapshot.local && !partial ? planLines([{ outcomes: planOutcomes(watchlist, checks, snapshot, day) }]) : [];
  return [...plans, ...watchlist.flatMap((row) => {
    const ticker = row.ticker.trim().toUpperCase();
    const signal = signalFor(checks.find((check) => check.ticker === ticker)?.status ?? "?");
    const decision = signal === "traded" ? "Gehandelt" : normalizeDecision(row.coverage_status) ?? (held.has(ticker) ? "Im Bestand" : watched.has(ticker) ? "nur beobachtet" : null);
    if (!snapshot.local && !normalizeDecision(row.coverage_status)) return [];
    const rvol = rvolOn(snapshot.local?.charts[ticker]?.daily, day);
    const details = [row.coverage_reason, row.note?.trim()].filter(Boolean).join("; ");
    if (!decision && !rvol && signal === "none") return [];
    return [`- ${ticker}${row.side ? ` (${sideLabel[row.side]})` : ""}: ${decision ?? "keine Entscheidung"}${signal === "traded" && watched.has(ticker) ? " ohne Plan" : ""}${details ? ` (${details})` : ""}${signal === "traded" ? "" : ` · ${signalText[signal]}`}${rvol ? ` · RVOL ${rvolText(rvol.value)}${partial ? " (laufend)" : ""}` : ""}`];
  })];
}
