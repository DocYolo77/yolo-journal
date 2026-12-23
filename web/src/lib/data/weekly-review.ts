import { readWeeklyGrade } from "@/lib/report-grades";
import { gradeDistributionLines } from "@/lib/trade-grades";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { DECEMBER_PERFORMANCE_HEADERS, DECEMBER_PERFORMANCE_NOTE, DECEMBER_THIRD_WEEK, JUNE_FIRST_WEEK } from "@/lib/weekly-performance";
import type {
  WeeklyReviewDemonRow,
  WeeklyReviewMissedRow,
  WeeklyReviewRow,
  WeeklyReviewTradeRow,
} from "@/lib/supabase/types";
import { splitWeeklyTradeNotes } from "@/lib/weekly-trade-notes";
import { readCoverage } from "@/lib/stock-coverage";
import { isNoPlay } from "@/lib/plays";
import { asSide, type Side } from "@/lib/watchlist-side";
import { splitWeeklyArchive } from "@/lib/weekly-archive";
import { focusMarkdown, initialFocus, readFocus, type WeeklyFocus } from "@/lib/weekly-focus";
import { getIsoWeek, shiftTradeDate } from "@/lib/trade-date";
import { WEEKLY_DEMON_ITEMS, WEEKLY_HANDOVER_MARKDOWN } from "@/lib/validation/weekly-review";

// Weekly Review v2 data layer — a pure capture tool, same shape as
// lib/data/daily-review.ts. Every function here stores or retrieves
// inputs; none of them judge, enforce, or compute. See CLAUDE.md's
// "Weekly Review v2" section for the product rationale.

const POSTGRES_UNIQUE_VIOLATION = "23505";

export type WeeklyStudy = { day: string; ticker: string; note: string };

export type WeeklyReviewData = {
  studies: WeeklyStudy[];
  previousFocus: WeeklyFocus | null;
  earlierFocus: WeeklyFocus | null;
  dailyWatchlists: { day: string; tickers: string[]; coverage: Record<string, { status: string | null; reason: string | null; note: string | null; side: Side | null }> }[];
  dailyPerformance: { day: string; nlv: number | null; grade: string | null; portfolioR: number | null }[];
  /** Ticker plan per session (daily_reviews.ticker_plan), for the slot statistics. */
  dailyPlans: Record<string, number>;
  dailyMental: { day: string; state: string | null; focus: number | null; being: string | null }[];
  dailyLearnings: { day: string; learned: string | null; change: string | null; repeat: string | null }[];
  review: WeeklyReviewRow;
  trades: WeeklyReviewTradeRow[];
  missed: WeeklyReviewMissedRow[];
  demons: WeeklyReviewDemonRow[];
};

/**
 * Distinct Daily Review watchlist tickers for every trade_date in
 * [weekStart, weekEnd] — the "Cache/Vorrat" that links the Daily
 * Review's watchlist to that week's Shadowlist-Auswertung (Block 6),
 * sorted alphabetically, comma-joined for direct use in the
 * shadowlist_ticker field.
 */
export async function getWatchlistTickersForWeek(weekStart: string, weekEnd: string): Promise<string[]> {
  try {
    const supabase = getSupabaseAdmin();
    const { data: reviews, error: reviewsError } = await supabase
      .from("daily_reviews")
      .select("id")
      .gte("trade_date", weekStart)
      .lte("trade_date", weekEnd);
    if (reviewsError || !reviews || reviews.length === 0) return [];

    const reviewIds = reviews.map((r) => r.id as string);
    const { data: watchlistRows, error: watchlistError } = await supabase
      .from("daily_review_watchlist")
      .select("ticker")
      .in("review_id", reviewIds);
    if (watchlistError) return [];

    const tickers = new Set<string>();
    for (const row of watchlistRows ?? []) {
      const ticker = (row as { ticker: string }).ticker;
      if (ticker && ticker.trim() !== "") tickers.add(ticker.trim());
    }
    return Array.from(tickers).sort((a, b) => a.localeCompare(b, "de"));
  } catch (e) {
    console.error("getWatchlistTickersForWeek failed", e);
    return [];
  }
}

/**
 * Gets the weekly_reviews row for the Monday-Friday week containing
 * weekStart, creating an empty one on request. Keyed on
 * (iso_year, iso_week) — idempotent under concurrent calls via a
 * unique-violation retry, same pattern as getOrCreateDailyReview. A
 * freshly created row's shadowlist_ticker is prefilled from that week's
 * Daily Review watchlists (the user's "Cache/Vorrat" request) — a
 * one-time convenience at creation, never overwriting anything the user
 * later edits; see syncShadowlistTickerFromWatchlist for the manual
 * re-pull.
 */
async function getWeeklyReviewRow(
  weekStart: string,
  weekEnd: string,
  createIfMissing: boolean,
): Promise<{ data: WeeklyReviewRow; error: null } | { data: null; error: string | null }> {
  const { isoYear, isoWeek } = getIsoWeek(weekStart);

  try {
    const supabase = getSupabaseAdmin();

    const { data: existing, error: selectError } = await supabase
      .from("weekly_reviews")
      .select("*")
      .eq("iso_year", isoYear)
      .eq("iso_week", isoWeek)
      .maybeSingle();

    if (selectError) {
      console.error("getWeeklyReviewRow: select failed", selectError);
      return { data: null, error: "Weekly Review konnte nicht geladen werden." };
    }
    if (existing) {
      return { data: existing as WeeklyReviewRow, error: null };
    }
    if (!createIfMissing) return { data: null, error: null };

    const watchlistTickers = await getWatchlistTickersForWeek(weekStart, weekEnd);

    const { data: inserted, error: insertError } = await supabase
      .from("weekly_reviews")
      .insert({
        iso_year: isoYear,
        iso_week: isoWeek,
        week_start: weekStart,
        week_end: weekEnd,
        shadowlist_ticker: watchlistTickers.length > 0 ? watchlistTickers.join(", ") : null,
      })
      .select("*")
      .single();

    if (insertError) {
      if (insertError.code === POSTGRES_UNIQUE_VIOLATION) {
        const { data: retried, error: retryError } = await supabase
          .from("weekly_reviews")
          .select("*")
          .eq("iso_year", isoYear)
          .eq("iso_week", isoWeek)
          .single();
        if (retryError || !retried) {
          console.error("getWeeklyReviewRow: retry-after-conflict failed", retryError);
          return { data: null, error: "Weekly Review konnte nicht geladen werden." };
        }
        return { data: retried as WeeklyReviewRow, error: null };
      }
      console.error("getWeeklyReviewRow: insert failed", insertError);
      return { data: null, error: "Weekly Review konnte nicht angelegt werden." };
    }

    return { data: inserted as WeeklyReviewRow, error: null };
  } catch (e) {
    console.error("getWeeklyReviewRow failed", e);
    return { data: null, error: "Weekly Review konnte nicht geladen werden." };
  }
}

export async function getWeeklyReviewData(
  weekStart: string,
  weekEnd: string,
  createIfMissing = true,
): Promise<{ data: WeeklyReviewData; error: null } | { data: null; error: string | null }> {
  const reviewResult = await getWeeklyReviewRow(weekStart, weekEnd, createIfMissing);
  if (!reviewResult.data) return { data: null, error: reviewResult.error };
  const review = reviewResult.data;
  const previousMonday = shiftTradeDate(review.week_start, -7);
  const earlierMonday = shiftTradeDate(review.week_start, -14);

  try {
    const supabase = getSupabaseAdmin();

    const [{ data: trades }, { data: missed }, { data: demons }, daily, focusHistory] = await Promise.all([
      supabase.from("weekly_review_trades").select("*").eq("review_id", review.id).order("sort_order"),
      supabase.from("weekly_review_missed").select("*").eq("review_id", review.id).order("sort_order"),
      supabase.from("weekly_review_demons").select("*").eq("review_id", review.id),
      supabase.from("daily_reviews")
        .select("trade_date,plays,personal_state,focus_level,being,nlv_close,self_grade,r_value_usd,what_went_well,what_to_improve,what_to_repeat,ticker_plan,daily_review_watchlist(ticker,coverage_status,coverage_reason,note,side)").gte("trade_date", weekStart)
        .lte("trade_date", weekEnd).order("trade_date"),
      supabase.from("weekly_reviews").select("week_start,idea_capture").in("week_start", [previousMonday, earlierMonday]),
    ]);

    if (daily?.error) throw daily.error;
    const studies: WeeklyStudy[] = [];
    for (const row of daily?.data ?? []) {
      if (row.trade_date < "2026-12-18" || !row.plays) continue;
      let entries: unknown;
      try {
        entries = JSON.parse(row.plays);
      } catch {
        continue;
      }
      if (!Array.isArray(entries)) continue;
      for (const entry of entries) {
        if (!Array.isArray(entry) || typeof entry[0] !== "string" || typeof entry[1] !== "string") continue;
        const ticker = entry[0].trim().toUpperCase();
        const note = entry[1].trim();
        if (ticker && note && !isNoPlay(entry)) studies.push({ day: row.trade_date, ticker, note });
      }
    }

    return {
      data: {
        review,
        previousFocus: readFocus(focusHistory.data?.find((row) => row.week_start === previousMonday)?.idea_capture ?? "").focus,
        earlierFocus: readFocus(focusHistory.data?.find((row) => row.week_start === earlierMonday)?.idea_capture ?? "").focus,
        studies,
        dailyWatchlists: (daily.data ?? []).map((row) => ({
          day: row.trade_date,
          tickers: (row.daily_review_watchlist ?? []).map(({ ticker }) => ticker),
          coverage: Object.fromEntries((row.daily_review_watchlist ?? []).map((item) => [item.ticker, { status: item.coverage_status ?? null, reason: item.coverage_reason ?? null, note: item.note ?? null, side: asSide(item.side) }])),
        })),
        dailyPerformance: (daily.data ?? []).filter((row) => row.nlv_close != null || row.self_grade || row.r_value_usd != null)
          .map((row) => ({ day: row.trade_date, nlv: row.nlv_close, grade: row.self_grade, portfolioR: row.r_value_usd })),
        dailyPlans: Object.fromEntries((daily.data ?? []).filter((row) => row.ticker_plan != null).map((row) => [row.trade_date, Number(row.ticker_plan)])),
        dailyMental: (daily.data ?? []).filter((row) => row.personal_state?.trim() || row.being?.trim() || row.focus_level != null)
          .map((row) => ({ day: row.trade_date, state: row.personal_state, focus: row.focus_level, being: row.being })),
        dailyLearnings: (daily.data ?? []).filter((row) => row.what_went_well?.trim() || row.what_to_improve?.trim() || row.what_to_repeat?.trim())
          .map((row) => ({ day: row.trade_date, learned: row.what_went_well, change: row.what_to_improve, repeat: row.what_to_repeat })),
        trades: (trades ?? []) as WeeklyReviewTradeRow[],
        missed: (missed ?? []) as WeeklyReviewMissedRow[],
        demons: (demons ?? []) as WeeklyReviewDemonRow[],
      },
      error: null,
    };
  } catch (e) {
    console.error("getWeeklyReviewData failed", e);
    return { data: null, error: "Weekly Review konnte nicht geladen werden." };
  }
}

export type WeeklyReviewFieldPatch = Partial<
  Pick<
    WeeklyReviewRow,
    | "brueche"
    | "regime"
    | "bias_flip"
    | "bias_flip_text"
    | "leadership"
    | "satz_der_woche"
    | "mental_tags"
    | "fokus"
    | "mental_text"
    | "staerkste_namen"
    | "gehandelt"
    | "nicht_gehandelt"
    | "verpasst"
    | "guter_skip"
    | "shadowlist_ticker"
    | "daily_selection"
    | "weekly_leadership"
    | "diskretion_vs_random"
    | "hauptbefund"
    | "research_fragen"
    | "gemeinsame_eigenschaften"
    | "worst_trade_ticker"
    | "worst_trade_text"
    | "wiederholung"
    | "wiederholung_text"
    | "good_trade_ticker"
    | "good_trade_text"
    | "rolle_stockpicker_ja_nein"
    | "rolle_stockpicker_text"
    | "rolle_allocator_ja_nein"
    | "rolle_allocator_text"
    | "rolle_operator_ja_nein"
    | "rolle_operator_text"
    | "self_grade"
    | "self_grade_begruendung"
    | "regel"
    | "regel_konkret"
    | "regel_pruefung"
    | "idea_capture"
    | "coach"
  >
>;

/** Re-pulls that week's Daily Review watchlist tickers into shadowlist_ticker, overwriting whatever was there — the manual "Aus Watchlist übernehmen" refresh, for when the watchlist changed after the week's row was first created. */
export async function syncShadowlistTickerFromWatchlist(
  reviewId: string,
  weekStart: string,
  weekEnd: string
): Promise<{ data: string[]; error: string | null }> {
  const tickers = await getWatchlistTickersForWeek(weekStart, weekEnd);
  const result = await updateWeeklyReviewFields(reviewId, { shadowlist_ticker: tickers.length > 0 ? tickers.join(", ") : null });
  return { data: tickers, error: result.error };
}

/** Generic partial update of the flat weekly_reviews columns — the autosave target for every field outside the repeatable cards. */
export async function updateWeeklyReviewFields(reviewId: string, patch: WeeklyReviewFieldPatch): Promise<{ error: string | null }> {
  try {
    const supabase = getSupabaseAdmin();
    const { error } = await supabase.from("weekly_reviews").update(patch).eq("id", reviewId);
    if (error) {
      console.error("updateWeeklyReviewFields failed", error);
      return { error: "Änderung konnte nicht gespeichert werden." };
    }
    return { error: null };
  } catch (e) {
    console.error("updateWeeklyReviewFields failed", e);
    return { error: "Änderung konnte nicht gespeichert werden." };
  }
}

export async function addWeeklyTradeCard(
  reviewId: string
): Promise<{ data: WeeklyReviewTradeRow; error: null } | { data: null; error: string }> {
  try {
    const supabase = getSupabaseAdmin();
    const { data: lastRow } = await supabase
      .from("weekly_review_trades")
      .select("sort_order")
      .eq("review_id", reviewId)
      .order("sort_order", { ascending: false })
      .limit(1);
    const nextSortOrder = lastRow && lastRow.length > 0 ? (lastRow[0].sort_order as number) + 1 : 0;

    const { data, error } = await supabase
      .from("weekly_review_trades")
      .insert({ review_id: reviewId, ticker: "", sort_order: nextSortOrder })
      .select("*")
      .single();

    if (error || !data) {
      console.error("addWeeklyTradeCard failed", error);
      return { data: null, error: "Trade-Karte konnte nicht hinzugefügt werden." };
    }
    return { data: data as WeeklyReviewTradeRow, error: null };
  } catch (e) {
    console.error("addWeeklyTradeCard failed", e);
    return { data: null, error: "Trade-Karte konnte nicht hinzugefügt werden." };
  }
}

export async function updateWeeklyTradeCard(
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
): Promise<{ error: string | null }> {
  try {
    const supabase = getSupabaseAdmin();
    const { error } = await supabase.from("weekly_review_trades").update(patch).eq("id", id);
    if (error) {
      console.error("updateWeeklyTradeCard failed", error);
      return { error: "Änderung konnte nicht gespeichert werden." };
    }
    return { error: null };
  } catch (e) {
    console.error("updateWeeklyTradeCard failed", e);
    return { error: "Änderung konnte nicht gespeichert werden." };
  }
}

export async function removeWeeklyTradeCard(id: string): Promise<{ error: string | null }> {
  try {
    const supabase = getSupabaseAdmin();
    const { error } = await supabase.from("weekly_review_trades").delete().eq("id", id);
    if (error) {
      console.error("removeWeeklyTradeCard failed", error);
      return { error: "Trade-Karte konnte nicht entfernt werden." };
    }
    return { error: null };
  } catch (e) {
    console.error("removeWeeklyTradeCard failed", e);
    return { error: "Trade-Karte konnte nicht entfernt werden." };
  }
}

export async function addMissedCard(
  reviewId: string, ticker = ""
): Promise<{ data: WeeklyReviewMissedRow; error: null } | { data: null; error: string }> {
  try {
    const supabase = getSupabaseAdmin();
    const { data: lastRow } = await supabase
      .from("weekly_review_missed")
      .select("sort_order")
      .eq("review_id", reviewId)
      .order("sort_order", { ascending: false })
      .limit(1);
    const nextSortOrder = lastRow && lastRow.length > 0 ? (lastRow[0].sort_order as number) + 1 : 0;

    const { data, error } = await supabase
      .from("weekly_review_missed")
      .insert({ review_id: reviewId, ticker, sort_order: nextSortOrder })
      .select("*")
      .single();

    if (error || !data) {
      console.error("addMissedCard failed", error);
      return { data: null, error: "Karte konnte nicht hinzugefügt werden." };
    }
    return { data: data as WeeklyReviewMissedRow, error: null };
  } catch (e) {
    console.error("addMissedCard failed", e);
    return { data: null, error: "Karte konnte nicht hinzugefügt werden." };
  }
}

export async function updateMissedCard(
  id: string,
  patch: Partial<{ ticker: string; chart_url: string | null; text: string | null }>
): Promise<{ error: string | null }> {
  try {
    const supabase = getSupabaseAdmin();
    const { error } = await supabase.from("weekly_review_missed").update(patch).eq("id", id);
    if (error) {
      console.error("updateMissedCard failed", error);
      return { error: "Änderung konnte nicht gespeichert werden." };
    }
    return { error: null };
  } catch (e) {
    console.error("updateMissedCard failed", e);
    return { error: "Änderung konnte nicht gespeichert werden." };
  }
}

export async function removeMissedCard(id: string): Promise<{ error: string | null }> {
  try {
    const supabase = getSupabaseAdmin();
    const { error } = await supabase.from("weekly_review_missed").delete().eq("id", id);
    if (error) {
      console.error("removeMissedCard failed", error);
      return { error: "Karte konnte nicht entfernt werden." };
    }
    return { error: null };
  } catch (e) {
    console.error("removeMissedCard failed", e);
    return { error: "Karte konnte nicht entfernt werden." };
  }
}

/** Sets a Demon Finder row's state (upsert on the unique(review_id, demon_key) pair). Deletes the row instead once both aktiv and text go back to empty — default state is absent, not "false". */
export async function setDemonState(
  reviewId: string,
  demonKey: string,
  aktiv: boolean,
  text: string | null
): Promise<{ error: string | null }> {
  try {
    const supabase = getSupabaseAdmin();
    if (!aktiv && !text) {
      const { error } = await supabase
        .from("weekly_review_demons")
        .delete()
        .eq("review_id", reviewId)
        .eq("demon_key", demonKey);
      if (error) {
        console.error("setDemonState: delete failed", error);
        return { error: "Änderung konnte nicht gespeichert werden." };
      }
      return { error: null };
    }

    const { error } = await supabase
      .from("weekly_review_demons")
      .upsert({ review_id: reviewId, demon_key: demonKey, aktiv, text }, { onConflict: "review_id,demon_key" });
    if (error) {
      console.error("setDemonState: upsert failed", error);
      return { error: "Änderung konnte nicht gespeichert werden." };
    }
    return { error: null };
  } catch (e) {
    console.error("setDemonState failed", e);
    return { error: "Änderung konnte nicht gespeichert werden." };
  }
}

/** Distinct historical tickers across Daily Review trades and past Weekly Review cards — the "Autocomplete aus der Historie" for every ticker field on this page. */
export async function getWeeklyTickerSuggestions(): Promise<string[]> {
  try {
    const supabase = getSupabaseAdmin();
    const [{ data: dailyTrades }, { data: weeklyTrades }, { data: missedCards }] = await Promise.all([
      supabase.from("daily_review_trades").select("ticker").not("ticker", "is", null),
      supabase.from("weekly_review_trades").select("ticker").not("ticker", "is", null),
      supabase.from("weekly_review_missed").select("ticker").not("ticker", "is", null),
    ]);

    const values = new Set<string>();
    for (const row of [...(dailyTrades ?? []), ...(weeklyTrades ?? []), ...(missedCards ?? [])]) {
      const ticker = (row as { ticker: string | null }).ticker;
      if (ticker && ticker.trim() !== "") values.add(ticker.trim());
    }
    return Array.from(values).sort((a, b) => a.localeCompare(b, "de"));
  } catch (e) {
    console.error("getWeeklyTickerSuggestions failed", e);
    return [];
  }
}

function formatGermanDate(isoDate: string): string {
  const [year, month, day] = isoDate.split("-");
  return `${day}.${month}.${year}`;
}

const ROLE_LABELS = {
  stockpicker: "Stock Picker (Selektion/Watchlist)",
  allocator: "Allocator (welcher Name bekommt Slot und Size)",
  operator: "Operator (Execution/Management)",
} as const;

/**
 * §5 — the Markdown export ("Für Claude kopieren"). Fixed section order,
 * empty fields/sections omitted entirely, no interpretation or
 * summarization. Block 12 always appears, verbatim, even on an otherwise
 * empty week.
 */
export function buildWeeklyMarkdownExport(data: WeeklyReviewData): string {
  const { review, trades, missed, demons } = data;
  const { isoWeek: kw, isoYear: jahr } = { isoWeek: review.iso_week, isoYear: review.iso_year };
  const lines: string[] = [
    `# WEEKLY REVIEW — KW${kw} ${jahr} (${formatGermanDate(review.week_start)}–${formatGermanDate(review.week_end)})`,
  ];

  lines.push("## 1. Performance, Kennzahlen und Statistik");
  if (review.week_start === "2026-12-14") {
    lines.push(`| ${DECEMBER_PERFORMANCE_HEADERS.join(" | ")} |`, "| --- | --- | --- | --- | --- |");
    for (const row of DECEMBER_THIRD_WEEK.days) lines.push(`| ${row.join(" | ")} |`);
    lines.push("", `IBKR · ${DECEMBER_THIRD_WEEK.asOf}. ${DECEMBER_PERFORMANCE_NOTE}`);
  } else if (review.week_start === "2026-06-01") {
    lines.push("| Tag | IBKR USD | Daily-Review-Angabe | Kern-Treiber |", "| --- | --- | --- | --- |");
    for (const row of JUNE_FIRST_WEEK.days) lines.push(`| ${row.join(" | ")} |`);
    lines.push("", "| Metrik | Wert | Bemerkung |", "| --- | --- | --- |");
    for (const row of JUNE_FIRST_WEEK.metrics) lines.push(`| ${row.join(" | ")} |`);
  } else if (data.dailyPerformance.length) {
    lines.push("| Tag | NLV zum Close (USD) | Tagesnote |", "| --- | --- | --- |");
    for (const { day, nlv, grade } of data.dailyPerformance) lines.push(`| ${day} | ${nlv ?? "—"} | ${grade ?? "—"} |`);
  }
  const { editable: problems, archive } = splitWeeklyArchive(review.brueche ?? "");
  if (archive.performance?.length) lines.push("", "### Kennzahlen aus dem Archiv", ...archive.performance);
  if (archive.source?.length) lines.push("", "### Originalquelle und weitere Archivnotizen", ...archive.source);

  const marktLines: string[] = [];
  if (review.regime) marktLines.push(`- Regime: ${review.regime}`);
  if (review.bias_flip !== null) marktLines.push(`- Bias-Flip: ${review.bias_flip ? "Ja" : "Nein"}`);
  if (review.bias_flip_text) marktLines.push(`- Wann erkennbar: ${review.bias_flip_text}`);
  if (review.leadership) marktLines.push(`- Leadership: ${review.leadership}`);
  if (review.satz_der_woche) marktLines.push(`- Kommentar zum Wochenverlauf: ${review.satz_der_woche}`);
  if (archive.market?.length) marktLines.push(...archive.market);
  if (marktLines.length > 0) lines.push("## 2 · Marktumgebung", ...marktLines);

  const mentalLines: string[] = [];
  if (problems) mentalLines.push("### Größte Brüche und Probleme", problems);
  if (archive.mental?.length) mentalLines.push(...archive.mental);
  if (review.mental_tags.length > 0) mentalLines.push(`- Tags: ${review.mental_tags.join(", ")}`);
  if (review.fokus !== null) mentalLines.push(`- Fokus: ${review.fokus}/5`);
  if (review.mental_text) mentalLines.push(review.mental_text);
  for (const note of data.dailyMental) {
    mentalLines.push(`### ${note.day}`);
    if (note.focus !== null) mentalLines.push(`- Fokus: ${note.focus}/5`);
    if (note.state) mentalLines.push(note.state);
    if (note.being) mentalLines.push(`Being: ${note.being}`);
  }
  const demonLines: string[] = [];
  for (const item of WEEKLY_DEMON_ITEMS) {
    const row = demons.find((d) => d.demon_key === item.key);
    if (!row) continue;
    const suffix = row.text ? ` — ${row.text}` : "";
    demonLines.push(`- ${item.label}: ${row.aktiv ? "Ja" : "Nein"}${suffix}`);
  }
  if (review.worst_trade_ticker) demonLines.push(`- Worst Trade: ${review.worst_trade_ticker}`);
  if (review.worst_trade_text) demonLines.push(`- Was hätte stattdessen passieren müssen: ${review.worst_trade_text}`);
  if (review.wiederholung !== null) demonLines.push(`- Wiederholung: ${review.wiederholung ? "Ja" : "Nein"}`);
  if (review.wiederholung_text) demonLines.push(`- Seit wann / wie oft: ${review.wiederholung_text}`);
  if (mentalLines.length || demonLines.length) {
    lines.push("## 3 · Mentaler Zustand & Demon Finder", ...mentalLines);
    if (demonLines.length) lines.push("### Demon Finder", ...demonLines);
  }

  const tradesWithTicker = trades.filter((t) => t.ticker.trim() !== "");
  if (tradesWithTicker.length > 0) {
    lines.push("## 4 · Trade-Karten");
    lines.push(...gradeDistributionLines(tradesWithTicker));
    for (const t of tradesWithTicker) {
      lines.push(`### ${t.ticker}`);
      if (t.seite) lines.push(`- Seite: ${t.seite}`);
      if (t.setup) lines.push(`- Setup: ${t.setup}`);
      if (t.trigger_tactic) lines.push(`- Trigger: ${t.trigger_tactic}`);
      const { recap, assessment } = splitWeeklyTradeNotes(t.verlauf);
      if (recap) lines.push(`- Verlauf: ${recap}`);
      if (assessment) lines.push(`- Beurteilung mit Abstand: ${assessment}`);
      if (t.grade_selektion) lines.push(`- Grade Selektion: ${t.grade_selektion}`);
      if (t.grade_timing) lines.push(`- Grade Timing: ${t.grade_timing}`);
      if (t.grade_entry) lines.push(`- Grade Entry: ${t.grade_entry}`);
      if (t.grade_management) lines.push(`- Grade Management: ${t.grade_management}`);
      if (t.prozess_vs_ergebnis) lines.push(`- Prozess vs. Ergebnis: ${t.prozess_vs_ergebnis}`);
      if (t.chart_url) lines.push(`- Chart: ${t.chart_url}`);
    }
  }

  const universumLines: string[] = [];
  if (review.staerkste_namen) universumLines.push(`- Stärkste Namen: ${review.staerkste_namen}`);
  if (review.gehandelt) universumLines.push(`- Gehandelt: ${review.gehandelt}`);
  if (review.nicht_gehandelt) universumLines.push(`- Nicht gehandelt: ${review.nicht_gehandelt}`);
  if (review.verpasst) universumLines.push(`- Verpasst: ${review.verpasst}`);
  if (review.guter_skip) universumLines.push(`- Guter Skip: ${review.guter_skip}`);


  const shadowLogLines: string[] = [];
  if (review.shadowlist_ticker) shadowLogLines.push(`- Ticker der Woche: ${review.shadowlist_ticker}`);
  if (review.daily_selection) shadowLogLines.push(`- Daily Selection: ${review.daily_selection}`);
  if (review.weekly_leadership) {
    const coverage = readCoverage(review.weekly_leadership);
    if (coverage.notes) shadowLogLines.push(`- Weekly Leadership: ${coverage.notes}`);
    if (coverage.settings.gap) shadowLogLines.push(`- Coverage-Lücke: ${coverage.settings.gap}`);
    for (const [ticker, row] of Object.entries(coverage.settings.rows)) {
      shadowLogLines.push(`- ${ticker}: ${[row.status, row.reason, row.note, row.ems ? "EMS" : null].filter(Boolean).join(" · ")}`);
    }
  }
  if (review.diskretion_vs_random) shadowLogLines.push(`- Diskretion vs. Random: ${review.diskretion_vs_random}`);
  if (review.hauptbefund) shadowLogLines.push(`- Hauptbefund: ${review.hauptbefund}`);
  if (review.research_fragen) shadowLogLines.push(`- Research-Frage für die nächsten Wochen: ${review.research_fragen}`);
  if (universumLines.length || shadowLogLines.length) lines.push("## 5 · Stock Selection & Coverage", ...universumLines, ...shadowLogLines);

  const missedWithTicker = missed.filter((m) => m.ticker.trim() !== "");
  const missedLines: string[] = [];
  for (const m of missedWithTicker) {
    missedLines.push(`### ${m.ticker}`);
    if (m.chart_url) missedLines.push(`- Chart: ${m.chart_url}`);
    if (m.text) missedLines.push(m.text);
  }
  for (const study of data.studies) {
    missedLines.push(`### ${study.day} · ${study.ticker}`, `[Daily Review](/daily-review?date=${study.day})`, study.note);
  }
  if (missedLines.length > 0 || review.gemeinsame_eigenschaften) {
    lines.push("## 6 · Easiest Money Studies", ...missedLines);
    if (review.gemeinsame_eigenschaften) lines.push(`**Gemeinsame Eigenschaften:** ${review.gemeinsame_eigenschaften}`);
  }



  const goodLines: string[] = [];
  if (review.good_trade_ticker) goodLines.push(`- Ticker: ${review.good_trade_ticker}`);
  if (review.good_trade_text) goodLines.push(review.good_trade_text);
  if (goodLines.length > 0) lines.push("## 7 · Bester Prozess der Woche", ...goodLines);

  const rollenLines: string[] = [];
  const roles: { key: keyof typeof ROLE_LABELS; jaNein: boolean | null; text: string | null }[] = [
    { key: "stockpicker", jaNein: review.rolle_stockpicker_ja_nein, text: review.rolle_stockpicker_text },
    { key: "allocator", jaNein: review.rolle_allocator_ja_nein, text: review.rolle_allocator_text },
    { key: "operator", jaNein: review.rolle_operator_ja_nein, text: review.rolle_operator_text },
  ];
  for (const role of roles) {
    if (role.jaNein === null && !role.text) continue;
    const jaNeinLabel = role.jaNein === null ? "" : role.jaNein ? "Ja" : "Nein";
    const suffix = role.text ? ` — ${role.text}` : "";
    rollenLines.push(`- ${ROLE_LABELS[role.key]}: ${jaNeinLabel}${suffix}`);
  }
  const grade = readWeeklyGrade(review.self_grade_begruendung, review.self_grade);
  if (grade.grade || grade.historical || grade.note) {
    rollenLines.push(`- Self Grade: ${grade.grade || (grade.historical ? "Archiv · " + grade.historical : "—")}${grade.note ? " — " + grade.note : ""}`);
  }

  const regelLines: string[] = [];
  if (review.regel) regelLines.push(`- Regel: ${review.regel}`);
  if (review.regel_konkret) regelLines.push(`- Konkret: ${review.regel_konkret}`);
  if (review.regel_pruefung) regelLines.push(`- Prüfung: ${review.regel_pruefung}`);
  const { idea, focus } = readFocus(review.idea_capture ?? "");
  if (idea) regelLines.push(`- Idea Capture: ${idea}`);

  const focusLines = focusMarkdown(focus ?? initialFocus(data.previousFocus, data.earlierFocus));
  if (focusLines.length || regelLines.length) lines.push("## Fokus", ...focusLines);
  if (regelLines.length) lines.push("### Frühere Regeln und Notizen", ...regelLines);
  if (rollenLines.length) lines.push("## 8 · Rollen-Check & Self-Grade", ...rollenLines);
  if (review.coach?.trim()) lines.push("## AI-Coaching-Fazit", review.coach.trim());

  lines.push(WEEKLY_HANDOVER_MARKDOWN);

  return lines.join("\n");
}
