import type { Snapshot } from "@/lib/review-engine";

// Ticker slots. Slots are counted by ticker, never by clicks: a ticker uses a
// slot with its first new entry of the day ("Entry" in the engine = position
// opened from flat). A re-entry in the same ticker and an add ("Add") to an
// existing position use no slot.
//
// Since 2026-12-19 three tickers are the guideline, not a hard limit. Before
// the session the trader may set his own plan (daily_reviews.ticker_plan).
// Above the guideline is information (amber), above the own plan is a breach
// of a decision taken in calm (red). Without a plan only the guideline counts.
export const TICKER_GUIDELINE = 3;

export type SlotState = "ok" | "guideline" | "plan";
export type SlotDay = { day: string; tickers: string[]; plan: number | null };

export function slotTickers(events: Snapshot["events"]): string[] {
  return [...new Set(events.filter((event) => !event.ignored && event.action.startsWith("Entry ")).map((event) => event.symbol))];
}

export function slotState(count: number, plan: number | null): SlotState {
  if (plan != null && count > plan) return "plan";
  if (count > TICKER_GUIDELINE) return "guideline";
  return "ok";
}

export function slotSummary(days: SlotDay[]) {
  const active = days.filter((row) => row.tickers.length > 0);
  return {
    avg: active.length ? active.reduce((total, row) => total + row.tickers.length, 0) / active.length : null,
    max: active.length ? Math.max(...active.map((row) => row.tickers.length)) : null,
    overPlan: days.filter((row) => slotState(row.tickers.length, row.plan) === "plan"),
    overGuideline: days.filter((row) => slotState(row.tickers.length, row.plan) === "guideline"),
    planned: days.filter((row) => row.plan != null).length,
  };
}
