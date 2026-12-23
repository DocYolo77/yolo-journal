import { dailyFocusMarkdown, intradayMarkdown, readDailyFocus } from "@/lib/daily-report-card";
import type { DailyReviewRow } from "@/lib/supabase/types";

type ReviewContent = Partial<DailyReviewRow> & {
  daily_review_watchlist?: { id: string }[];
  daily_review_trades?: { id: string }[];
  daily_review_guardrails?: { id: string }[];
};

function hasText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export function getDailyReviewStatus(review: ReviewContent, date: string) {
  let plays: unknown = null;
  try {
    plays = review.plays ? JSON.parse(review.plays) : null;
  } catch {
    // Historical or malformed text can count as a note, but cannot confirm a play.
  }
  const playRows = Array.isArray(plays) ? plays.filter(Array.isArray) : [];
  const hasPlayNotes = playRows.some((row) => row.some(hasText));
  const hasCommentedPlay = playRows.some(([ticker, note]) => hasText(ticker) && hasText(note));
  const hasContent = [
    review.market_context, review.reminders, review.primary_goal, intradayMarkdown(review.intraday_note),
    review.doing, review.being, review.coach, review.traction_recent_trades,
    review.personal_state, review.session_plan, review.opportunity_spike,
    review.what_went_well, review.what_went_wrong, review.what_to_improve, review.what_to_repeat,
    readDailyFocus(review.post_session_review).note, dailyFocusMarkdown(review.post_session_review), review.guardrails_note, review.portfolio_management,
    review.trades_notes, review.self_grade,
  ].some(hasText) ||
    [review.risk_pct, review.r_value_usd, review.focus_level, review.nlv_close].some((value) => value != null) ||
    Boolean(review.daily_review_watchlist?.length || review.daily_review_trades?.length || review.daily_review_guardrails?.length) ||
    hasPlayNotes || (!Array.isArray(plays) && hasText(review.plays));
  if (!hasContent) return { status: "missing", missing: [] } as const;

  const missing = [];
  if (!hasText(review.self_grade)) missing.push("Tagesnote");
  if (!hasText(readDailyFocus(review.post_session_review).note) && !(hasText(review.what_went_well) && (hasText(review.what_to_improve) || hasText(review.what_to_repeat)))) {
    missing.push("Tagesfazit");
  }
  if (date >= "2026-12-16" && !hasCommentedPlay) {
    missing.push("Easiest Money Move mit Kommentar");
  }
  return { status: missing.length ? "partial" : "complete", missing } as const;
}
