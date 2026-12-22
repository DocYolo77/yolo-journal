import { createHash } from "node:crypto";
import { broker } from "@/app/daily-review/feeds";
import { getWeeklyReviewData, getWeeklyTickerSuggestions } from "@/lib/data/weekly-review";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { collectCoverage } from "@/lib/stock-coverage";
import { buildWeeklyStatistics } from "@/lib/weekly-statistics";
import { dailyTradeBlock } from "@/lib/weekly-trade-notes";
import type { WeeklyReviewTradeRow } from "@/lib/supabase/types";
import { shiftTradeDate } from "@/lib/trade-date";
import type { WeeklyChart, WeeklyEntry } from "./weekly-charts";
import { WeeklyReviewForm } from "./weekly-review-form";
import { NavLink } from "@/components/review/nav-link";
import { visualWeeklyStart } from "@/lib/review-visuals";
import { getReviewSeconds } from "@/lib/data/review-time";
import type { DemonWeek } from "./weekly-mental-viz";

export async function WeeklyReviewSection({ monday, startReview }: {
  monday: string;
  startReview: boolean;
}) {
  const { data, error } = await getWeeklyReviewData(monday, shiftTradeDate(monday, 4), startReview);

  if (error) return <p className="text-sm text-negative">{error}</p>;
  if (!data) {
    return (
      <div className="rv-empty">
        <p>Für diese Woche gibt es noch kein Weekly Review. Zahlen, Trades und Watchlists kommen beim Start automatisch dazu.</p>
        <NavLink href={`/weekly-review?week=${monday}&edit=1`}>Weekly Review beginnen</NavLink>
      </div>
    );
  }

  const [tickerSuggestions, chartDays, demonArchive, reviewSeconds] = await Promise.all([
    getWeeklyTickerSuggestions(),
    monday < "2026-12-14" ? null : Promise.all(Array.from({ length: 5 }, async (_, offset) => {
      const day = shiftTradeDate(monday, offset);
      const studies = data.studies.filter((study) => study.day === day);
      const snapshot = await broker(day).catch(() => null);
      const events = snapshot?.events ?? [];
      const tickers = new Set([...studies.map((study) => study.ticker), ...events.map((event) => event.symbol)]);
      const charts = Array.from(tickers, (ticker): WeeklyChart => ({
        day, ticker, chart: snapshot?.local?.charts[ticker],
        events: events.filter((event) => event.symbol === ticker),
      }));
      return { charts, snapshot };
    })),
    monday >= visualWeeklyStart ? getSupabaseAdmin().from("weekly_reviews")
      .select("week_start,weekly_review_demons(demon_key,aktiv)").gte("week_start", shiftTradeDate(monday, -63))
      .lte("week_start", monday) : null,
    getReviewSeconds(monday, "weekly"),
  ]);
  const demonHistory: DemonWeek[] = Array.from({ length: 10 }, (_, i) => {
    const week = shiftTradeDate(monday, (i - 9) * 7);
    const match = demonArchive?.data?.find((row) => row.week_start === week);
    return { week, documented: Boolean(match?.weekly_review_demons.length), active: match?.weekly_review_demons.filter((row) => row.aktiv).map((row) => row.demon_key) ?? [] };
  });

  const charts = chartDays?.flatMap((day) => day.charts) ?? null;
  const packs = chartDays?.flatMap(({ snapshot }) => snapshot?.local ? [snapshot.local] : []) ?? [];
  const equity = chartDays?.flatMap(({ snapshot }) => snapshot?.equity ? [snapshot.equity] : []).at(-1);
  const statistics = chartDays ? buildWeeklyStatistics(packs, monday, shiftTradeDate(monday, 4), equity, data.dailyPlans) : null;

  const coverage = collectCoverage(Array.from({ length: 5 }, (_, i) => {
    const day = shiftTradeDate(monday, i);
    const watch = data.dailyWatchlists.find((row) => row.day === day);
    return { day, tickers: watch?.tickers ?? [], coverage: watch?.coverage, pack: packs.find((pack) => pack.day === day) };
  }), monday, shiftTradeDate(monday, 4));

  const entries: WeeklyEntry[] = (charts ?? []).flatMap((chart) => chart.events.flatMap((fill) => {
    if (fill.ignored || !/^(Entry |Add |Exit → )/.test(fill.action)) return [];
    const key = createHash("sha256").update(JSON.stringify([data.review.id, chart.day, chart.ticker, fill.order_key, Math.sign(fill.qty)])).digest("hex");
    const id = `${key.slice(0, 8)}-${key.slice(8, 12)}-${key.slice(12, 16)}-${key.slice(16, 20)}-${key.slice(20, 32)}`;
    return [{ id, day: chart.day, ticker: chart.ticker, fill }];
  }));

  const existing = new Map(data.trades.map((trade) => [trade.id, trade]));
  const candidates = entries.filter(({ id }) => {
    const row = existing.get(id);
    return !row || (!row.setup && !row.trigger_tactic && !row.verlauf && row.updated_at === row.created_at);
  });
  let entryError = false;
  if (candidates.length) {
    const db = getSupabaseAdmin();
    const { data: daily, error: dailyError } = await db.from("daily_reviews")
      .select("id,trade_date,trades_notes,risk_pct,r_value_usd").in("trade_date", Array.from(new Set(candidates.map((entry) => entry.day))));
    const dailyIds = (daily ?? []).map((row) => row.id);
    const structured = dailyIds.length ? await db.from("daily_review_trades")
      .select("review_id,ticker,setup,trigger_tactic,stop_logic,setup_taktik_stop,what_happened,weitere_these").in("review_id", dailyIds) : null;
    const seeds = candidates.map(({ id, day, ticker, fill }) => {
      const session = daily?.find((row) => row.trade_date === day);
      const tickers = new Set([ticker, ...(charts ?? []).filter((chart) => chart.day === day).map((chart) => chart.ticker)]);
      const matches = (structured?.data ?? []).filter((trade) => trade.review_id === session?.id && trade.ticker.trim().toUpperCase() === ticker);
      const singleEntry = entries.filter((entry) => entry.day === day && entry.ticker === ticker).length === 1;
      const fields = matches.length === 1 && singleEntry ? matches[0] : undefined;
      const note = dailyTradeBlock(session?.trades_notes ?? null, ticker, tickers);
      const risk = [
        session?.risk_pct != null && `Tagesvorgabe: maximal ${session.risk_pct} % Risiko je Trade`,
        session?.r_value_usd != null && `1% Depotwert = ${session.r_value_usd} USD`,
      ].filter(Boolean).join(" · ");
      const recap = [
        risk,
        fields?.stop_logic,
        fields?.what_happened,
        fields?.weitere_these,
        note && `${singleEntry ? "Trade-Kommentar" : "Tageskommentar zum Ticker (mehrere Einstiege)"} · ${day}\n${note}`,
      ].filter(Boolean).join("\n\n");
      return {
        id, review_id: data.review.id, ticker, seite: fill.qty > 0 ? "Long" : "Short",
        setup: fields?.setup_taktik_stop ?? fields?.setup ??
          (singleEntry ? note.match(/^(?:[-*]\s*)?(?:Struktur(?: \/ Setup)?|Setup)\s*:\s*(.+)$/im)?.[1] : undefined) ?? null,
        trigger_tactic: fields?.trigger_tactic ??
          (singleEntry ? note.match(/^(?:[-*]\s*)?(?:Trigger(?: \/ Taktik)?|Taktik)\s*:\s*(.+)$/im)?.[1] : undefined) ?? null,
        verlauf: recap || null,
      };
    });
    const newRows = seeds.filter((row) => !existing.has(row.id));
    const previousRows = seeds.filter((row) => existing.has(row.id) && (row.setup || row.trigger_tactic || row.verlauf));
    const writes = [
      ...(newRows.length ? [db.from("weekly_review_trades").upsert(newRows, { onConflict: "id", ignoreDuplicates: true })] : []),
      ...previousRows.map(({ id, setup, trigger_tactic, verlauf }) => db.from("weekly_review_trades")
        .update({ setup, trigger_tactic, verlauf }).eq("id", id).eq("updated_at", existing.get(id)!.updated_at)
        .is("setup", null).is("trigger_tactic", null).is("verlauf", null)),
    ];
    const savedResults = await Promise.all(writes);
    const { data: saved, error: loadError } = await db.from("weekly_review_trades")
      .select("*").eq("review_id", data.review.id).in("id", candidates.map((entry) => entry.id));
    if (savedResults.some((result) => result.error) || loadError || dailyError || structured?.error) entryError = true;
    const refreshed = (saved ?? []) as WeeklyReviewTradeRow[];
    for (const trade of refreshed) existing.set(trade.id, trade);
    data.trades = [...existing.values()];
  }

  return <>
    {entryError && <p className="text-sm text-negative">Einige Eingabefelder für automatische Trade-Karten konnten nicht geladen werden.</p>}
    <WeeklyReviewForm key={data.review.id} {...data} reviewSeconds={reviewSeconds} charts={charts} entries={entries} statistics={statistics} coverage={coverage} tickerSuggestions={tickerSuggestions} demonHistory={demonHistory} />
  </>;
}
