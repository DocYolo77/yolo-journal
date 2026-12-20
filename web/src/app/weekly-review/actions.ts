"use server";

import { broker } from "@/app/daily-review/feeds";
import { getAggregateBars } from "@/lib/market-data/massive-client";
import { getSupabaseAuthServerClient } from "@/lib/supabase/auth-server";
import { isValidTradeDate, shiftTradeDate } from "@/lib/trade-date";
import { eastern } from "@/lib/review-engine";
import { revalidatePath } from "next/cache";
import {
  addMissedCard,
  addWeeklyTradeCard,
  buildWeeklyMarkdownExport,
  getWeeklyReviewData,
  getWeeklyTickerSuggestions,
  removeMissedCard,
  removeWeeklyTradeCard,
  setDemonState,
  syncShadowlistTickerFromWatchlist,
  updateMissedCard,
  updateWeeklyReviewFields,
  updateWeeklyTradeCard,
  type WeeklyReviewFieldPatch,
} from "@/lib/data/weekly-review";

// Thin server-action wrappers around lib/data/weekly-review.ts, called
// directly from the client autosave logic in weekly-review-form.tsx —
// same "no <form action>, every field saves independently" pattern as
// app/daily-review/actions.ts.

export async function updateWeeklyReviewFieldsAction(reviewId: string, patch: WeeklyReviewFieldPatch): Promise<{ error: string | null }> {
  const result = await updateWeeklyReviewFields(reviewId, patch);
  if (!result.error) revalidatePath("/daily-review");
  return result;
}

export async function addWeeklyTradeCardAction(reviewId: string) {
  const result = await addWeeklyTradeCard(reviewId);
  if (!result.error) revalidatePath("/daily-review");
  return result;
}

export async function updateWeeklyTradeCardAction(
  id: string,
  patch: Partial<{
    ticker: string;
    seite: string | null;
    setup: string | null;
    trigger_tactic: string | null;
    verlauf: string | null;
    grade_selektion: string | null;
    grade_timing: string | null;
    grade_entry: string | null;
    grade_management: string | null;
    prozess_vs_ergebnis: string | null;
    chart_url: string | null;
  }>
) {
  const result = await updateWeeklyTradeCard(id, patch);
  if (!result.error) revalidatePath("/daily-review");
  return result;
}

export async function removeWeeklyTradeCardAction(id: string) {
  const result = await removeWeeklyTradeCard(id);
  if (!result.error) revalidatePath("/daily-review");
  return result;
}

export async function addMissedCardAction(reviewId: string, ticker = "") {
  const symbol = ticker.trim().toUpperCase();
  if (symbol && !/^[A-Z][A-Z0-9.\-]{0,14}$/.test(symbol)) return { data: null, error: "Ungültiger Ticker." };
  const result = await addMissedCard(reviewId, symbol);
  if (!result.error) revalidatePath("/daily-review");
  return result;
}

export async function updateMissedCardAction(id: string, patch: Partial<{ ticker: string; chart_url: string | null; text: string | null }>) {
  const result = await updateMissedCard(id, patch);
  if (!result.error) revalidatePath("/daily-review");
  return result;
}

export async function removeMissedCardAction(id: string) {
  const result = await removeMissedCard(id);
  if (!result.error) revalidatePath("/daily-review");
  return result;
}

export async function setDemonStateAction(reviewId: string, demonKey: string, aktiv: boolean, text: string | null) {
  const result = await setDemonState(reviewId, demonKey, aktiv, text);
  if (!result.error) revalidatePath("/daily-review");
  return result;
}

export async function syncShadowlistTickerFromWatchlistAction(
  reviewId: string,
  weekStart: string,
  weekEnd: string
): Promise<{ data: string[]; error: string | null }> {
  const result = await syncShadowlistTickerFromWatchlist(reviewId, weekStart, weekEnd);
  if (!result.error) revalidatePath("/daily-review");
  return result;
}

export async function getWeeklyTickerSuggestionsAction(): Promise<string[]> {
  return getWeeklyTickerSuggestions();
}

export async function getWeeklyMarkdownExportAction(
  weekStart: string,
  weekEnd: string
): Promise<{ data: string; error: null } | { data: null; error: string }> {
  const result = await getWeeklyReviewData(weekStart, weekEnd);
  if (result.error || !result.data) {
    return { data: null, error: result.error ?? "Markdown-Export konnte nicht erstellt werden." };
  }
  return { data: buildWeeklyMarkdownExport(result.data), error: null };
}


export async function loadWeeklyStudyChart(ticker: string, day: string) {
  if (!/^[A-Z][A-Z0-9.\-]{0,14}$/.test(ticker) || !isValidTradeDate(day) || day > eastern(Date.now()).slice(0, 10)) return null;
  const db = await getSupabaseAuthServerClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return null;
  const snapshot = await broker(day).catch(() => null);
  const existing = snapshot?.local?.charts[ticker];
  const events = snapshot?.events.filter((event) => event.symbol === ticker) ?? [];
  if (existing?.daily.length && existing.m5.length) return { ticker, day, chart: existing, events };
  if (!process.env.MASSIVE_API_KEY) return existing?.daily.length || existing?.m5.length ? { ticker, day, chart: existing, events } : null;
  const [daily, m5] = await Promise.all([
    existing?.daily.length ? existing.daily : getAggregateBars({
      ticker, multiplier: 1, timespan: "day", from: shiftTradeDate(day, -110), to: day, adjusted: false, sort: "asc",
    }).catch(() => []),
    existing?.m5.length ? existing.m5 : getAggregateBars({
      ticker, multiplier: 5, timespan: "minute", from: day, to: day, adjusted: false, sort: "asc",
    }).catch(() => []),
  ]);
  return daily.length || m5.length ? { ticker, day, chart: { ...existing, daily, m5 }, events } : null;
}
