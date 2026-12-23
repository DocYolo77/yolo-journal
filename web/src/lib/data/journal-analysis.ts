import { dailyFocusMarkdown, readDailyFocus } from "@/lib/daily-report-card";
import { getDailyReviewStatus } from "@/lib/daily-review-status";
import { eastern, extras, type Fill } from "@/lib/review-engine";
import type { getSupabaseAuthServerClient } from "@/lib/supabase/auth-server";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import type { DailyReviewLegacyRow, DailyReviewRow, DailyReviewTradeRow, DailyReviewWatchlistRow, DailyReviewGuardrailRow } from "@/lib/supabase/types";
import { shiftTradeDate } from "@/lib/trade-date";
import { GUARDRAIL_STATUS_LABELS, guardrailRest, guardrailTitle } from "@/lib/validation/daily-review";
import { sideLabel, watchlistLines } from "@/lib/watchlist-side";

type AuthClient = Awaited<ReturnType<typeof getSupabaseAuthServerClient>>;
type DateRange = { from: string; to: string };
type Section = [label: string, text: string];
type OptionalSection = [label: string, text: string | null | undefined];
type JournalDay = { date: string; status: string; sections: Section[] };
type JournalRow = DailyReviewRow & {
  daily_review_watchlist: DailyReviewWatchlistRow[];
  daily_review_trades: DailyReviewTradeRow[];
  daily_review_guardrails: DailyReviewGuardrailRow[];
};

function populated(sections: OptionalSection[]): Section[] {
  return sections.flatMap(([label, text]) => typeof text === "string" && text.trim() ? [[label, text]] : []);
}

function describeDay(row: JournalRow): JournalDay | null {
  const { status, missing } = getDailyReviewStatus(row, row.trade_date);
  if (status === "missing") return null;

  const risk = [
    row.risk_pct != null && `Risk ${row.risk_pct} %`,
    row.r_value_usd != null && `1% in USD = ${row.r_value_usd} USD`,
  ].filter(Boolean).join(" · ");
  const watchlist = watchlistLines([...row.daily_review_watchlist].sort((a, b) => a.sort_order - b.sort_order),
    (item) => [item.ticker, item.side && sideLabel[item.side], item.note && `(${item.note})`].filter(Boolean).join(" "));
  const tradeCards = [...row.daily_review_trades].sort((a, b) => a.sort_order - b.sort_order)
    .filter((trade) => trade.ticker.trim())
    .map((trade) => [
      trade.ticker, trade.setup_taktik_stop || [trade.setup, trade.trigger_tactic, trade.stop_logic].filter(Boolean).join(" · "),
      trade.weitere_these, trade.what_happened,
    ].filter(Boolean).join("\n")).join("\n\n");
  const guardrails = row.daily_review_guardrails.map((item) => {
    return [guardrailTitle(item.guardrail_key, row.trade_date), GUARDRAIL_STATUS_LABELS[item.status], item.note].filter(Boolean).join(" · ");
  });
  const extraSections = extras(row).map(([label, text]): OptionalSection => [label, text]);

  return {
    date: row.trade_date,
    status: status === "complete" ? "Fertig" : `Lückenhaft · Offen: ${missing.join(", ")}`,
    sections: populated([
      ["Risiko", risk],
      ["Traktion", row.traction_recent_trades],
      ...watchlist,
      ["Premarket-Plan", row.session_plan],
      ["Persönliche Lage", row.personal_state],
      ["Fokus", row.focus_level == null ? null : `${row.focus_level}/5`],
      ["Trade Kommentare", [row.trades_notes, tradeCards].filter(Boolean).join("\n\n")],
      ["Portfolio Management", row.portfolio_management],
      ...extraSections,
      ["Gelernt / verbessert", row.what_went_well],
      ["Was lief weniger gut", row.what_went_wrong],
      ["Was ich ändern muss", row.what_to_improve],
      ["Was ich wiederholen will", row.what_to_repeat],
      ["Fokus-Gewohnheiten", dailyFocusMarkdown(row.post_session_review)],
      ["Gesamtüberblick", readDailyFocus(row.post_session_review).note],
      ["Guardrails", [...guardrails, guardrailRest(row.trade_date, row.daily_review_guardrails.map((item) => item.status), Boolean(row.self_grade)), row.guardrails_note].filter(Boolean).join("\n")],
      ["Tagesnote", row.self_grade],
    ]),
  };
}

function describeLegacy(row: DailyReviewLegacyRow): JournalDay {
  const trades = (row.ticker_reviews ?? []).map((trade) =>
    [trade.ticker, trade.setup, trade.entry_tactic, trade.stop_placement, trade.thesis, trade.notes]
      .filter(Boolean).join(" · ")).filter(Boolean).join("\n");
  return {
    date: row.trade_date,
    status: row.status === "COMPLETED" ? "Fertig · Archiv" : "Lückenhaft · Archiv",
    sections: populated([
      ["Marktumgebung", row.market_environment],
      ["Gedanken", row.market_thought],
      ["Persönliche Lage", row.mental?.influence_note],
      ["Trade Kommentare", trades],
      ["Portfolio Management", row.portfolio_comment],
      ["Gut", row.positive],
      ["Schwächen", row.weakness],
      ["Coaching", row.coaching_take],
      ["Tagesnote", [row.self_grade, row.grade_reason].filter(Boolean).join(" · ")],
    ]),
  };
}

async function getReviewDays({ from, to }: DateRange) {
  const db = getSupabaseAdmin();
  const [current, archive] = await Promise.all([
    db.from("daily_reviews")
      .select("*, daily_review_watchlist(*), daily_review_trades(*), daily_review_guardrails(*)")
      .gte("trade_date", from).lte("trade_date", to),
    db.from("daily_reviews_legacy")
      .select("trade_date, status, market_environment, market_thought, mental, ticker_reviews, portfolio_comment, positive, weakness, coaching_take, self_grade, grade_reason")
      .gte("trade_date", from).lte("trade_date", to),
  ]);
  const byDate = new Map<string, JournalDay>();
  for (const row of archive.data ?? []) {
    byDate.set(row.trade_date, describeLegacy(row as DailyReviewLegacyRow));
  }
  for (const row of current.data ?? []) {
    const day = describeDay(row as JournalRow);
    if (day) byDate.set(day.date, day);
  }
  return {
    days: [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)),
    incomplete: Boolean(current.error || archive.error),
  };
}

async function getImportedFills(db: AuthClient, { from, to }: DateRange, today: string) {
  const byId = new Map<string, Fill>();
  const through = [today, shiftTradeDate(to, 30)].sort()[0];
  const pageSize = 25;
  for (let offset = 0; ; offset += pageSize) {
    // Later packages can contain earlier executions. Keep the newest copy of each fill.
    const { data, error } = await db.from("review_packages")
      .select("day, fills:payload->fills")
      .gte("day", from).lte("day", through)
      .order("day").order("imported_at").order("digest")
      .range(offset, offset + pageSize - 1);
    if (error) return { fills: [], error: true };
    for (const { fills } of data ?? []) {
      if (!Array.isArray(fills)) continue;
      for (const fill of fills as Fill[]) {
        if (!fill || typeof fill.id !== "string" || !Number.isFinite(Date.parse(fill.stamp))) continue;
        const date = eastern(fill.stamp).slice(0, 10);
        if (date >= from && date <= to) byId.set(fill.id, fill);
      }
    }
    if (!data || data.length < pageSize) break;
  }
  return { fills: [...byId.values()].sort((a, b) => a.stamp.localeCompare(b.stamp) || a.id.localeCompare(b.id)), error: false };
}

export async function getJournalAnalysis(db: AuthClient, range: DateRange, today: string) {
  const [reviews, broker] = await Promise.all([getReviewDays(range), getImportedFills(db, range, today)]);
  return { ...reviews, ...broker };
}

export const fillHeaders = ["Zeit (ET)", "Ticker", "Seite", "Stück", "Preis (USD)", "Gebühr", "Realisiert laut IBKR", "Hinweis"];

export function fillCells(fill: Fill): string[] {
  return [
    eastern(fill.stamp), fill.symbol, fill.qty > 0 ? "Kauf" : "Verkauf", String(Math.abs(fill.qty)),
    String(fill.price), String(fill.fee), fill.realized == null ? "–" : String(fill.realized),
    fill.ignored ? "Von Traktion ausgenommen" : "–",
  ];
}

export function buildAnalysisMarkdown(range: DateRange, { days, fills, incomplete, error }: Awaited<ReturnType<typeof getJournalAnalysis>>) {
  const lines = [`# KI-Analyse · ${range.from} bis ${range.to}`, "", "Quelle · Online-Journal und importierte IBKR-Ausführungen"];
  if (incomplete) lines.push("", "Das Journal konnte für diesen Zeitraum nur teilweise geladen werden.");
  if (days.length === 0 && !incomplete) lines.push("", "Keine ausgefüllten Daily Reviews im Zeitraum.");
  for (const day of days) {
    lines.push("", `## ${day.date}`, day.status);
    for (const [label, text] of day.sections) lines.push("", `### ${label}`, text);
  }
  lines.push("", "## IBKR-Fills");
  if (error) lines.push("Das Importarchiv konnte nicht geladen werden.");
  else if (!fills.length) lines.push("Keine importierten Fills im ausgewählten Zeitraum.");
  else {
    lines.push(`| ${fillHeaders.join(" | ")} |`, `| ${fillHeaders.map(() => "---").join(" | ")} |`);
    for (const fill of fills) lines.push(`| ${fillCells(fill).join(" | ")} |`);
  }
  return lines.join("\n");
}
