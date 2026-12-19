import type { Snapshot } from "@/lib/review-engine";

// Hard daily limit: at most three tickers per session. Slots are counted by
// ticker, never by clicks: a ticker uses a slot with its first new entry of
// the day ("Entry" in the engine = position opened from flat). A re-entry in
// the same ticker and an add ("Add") to an existing position use no slot.
export const DAILY_TICKER_LIMIT = 3;

export function slotTickers(events: Snapshot["events"]): string[] {
  return [...new Set(events.filter((event) => !event.ignored && event.action.startsWith("Entry ")).map((event) => event.symbol))];
}
