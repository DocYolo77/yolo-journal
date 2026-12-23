import { compute, dailySessionDate, eastern, heldAtOpen } from "@/lib/review-engine";
import { entryChecksFor, entryModels, modelLabel, type EntryCheck, type TickerCheck } from "@/lib/daily-entry-check";
import type { Pack } from "@/lib/review-package";
import { PLAN_OUTCOME_START, planLines, planOutcomes } from "@/lib/plan-outcome";
import { rvolOn, rvolText } from "@/lib/rvol";
import { sideLabel, watchedOnly, type Side } from "@/lib/watchlist-side";

// Two separate questions per watchlist ticker and day (2026-12-19):
// the decision is the trader's (Gehandelt from the fills, otherwise Verpasst =
// unconscious, Skip = conscious), the signal outcome is the system's entry
// check. The old five-way status mixed both; stored old words are read through
// normalizeDecision (Guter Skip → Skip; Fehlschlag/Fehlsignal/Schwach were
// outcomes, not decisions, and fall back to "no decision").
// "Bestand" (2026-12-23): already in the book at the open, nothing to decide.
// "Beobachtet" (2026-12-23): on the list without a direction on a day that had
// some; only tickers with L or S are a plan and get asked about.
export const coverageStatuses = ["Gehandelt", "Bestand", "Verpasst", "Skip", "Beobachtet", "Kein Signal", "Offen"] as const;
type Status = typeof coverageStatuses[number];
export const decisionChoices = ["Verpasst", "Skip"] as const;
export type Decision = typeof decisionChoices[number];
// "Plan aufgegeben": the order was deleted or the idea dropped in the heat of the
// session although nothing had invalidated it. This is the execution gap itself.
export const missReasons = ["Plan aufgegeben", "Nicht gesehen", "Alarm vergessen", "Nicht verfügbar (Kliniktag)", "Gezögert", "Entry zu spät"];
// Why a mechanically valid trigger was consciously not taken — the context filter.
export const skipReasons = ["Zu extended vom EMA", "Kein Pullback", "Nicht tight genug", "Optimaler Entry schon abgelaufen",
  "Regime", "Earnings", "Limit erreicht (Risk, Heat, Slots)"];
export const reasonsFor = (status: string | null | undefined) => status === "Verpasst" ? missReasons : status === "Skip" ? skipReasons : null;
export function normalizeDecision(status: string | null | undefined): Decision | null {
  if (status === "Verpasst") return "Verpasst";
  return status === "Skip" || status === "Guter Skip" ? "Skip" : null;
}
export type Signal = "traded" | "held" | "failed" | "none" | "unknown";
// System entry-check codes: G traded, V a trigger held, F every trigger was
// stopped, S/x no trigger (S = top-3 rank), ? data incomplete.
export const signalFor = (code: string | null | undefined): Signal =>
  code === "G" ? "traded" : code === "V" ? "held" : code === "F" ? "failed" : code === "S" || code === "x" ? "none" : "unknown";
export const signalText: Record<Signal, string> = {
  traded: "Gehandelt", held: "Signal hielt", failed: "Signal gescheitert", none: "Kein Signal", unknown: "Kein Check",
};
export const signalSymbol: Record<Signal, string> = { traded: "G", held: "+", failed: "×", none: "–", unknown: "?" };
export const needsDecision = (signal: Signal) => signal === "held" || signal === "failed" || signal === "unknown";
export const coverageLegend = "G gehandelt · B im Bestand · V verpasst · S Skip · + Signal hielt · × Signal gescheitert · – kein Signal · ? kein Check · in Klammern nur beobachtet · · nicht auf der Tages-Watchlist";
export type DailyCoverage = Record<string, { status: string | null; reason: string | null; note?: string | null; side?: Side | null }>;
const weekdays = ["Mo", "Di", "Mi", "Do", "Fr"];

export type CoverageData = ReturnType<typeof collectCoverage>;
export type CoverageEdit = { status?: Status; reason?: string; note?: string; ems?: boolean; week_pct?: number; rs_vs_qqq?: number };
export type CoverageSettings = { gap: string; rows: Record<string, CoverageEdit> };
const header = "\n\n--- Stock Selection v1 ---\n";

export function readCoverage(value: string) {
  const offset = value.indexOf(header);
  if (offset >= 0) {
    try {
      const settings = JSON.parse(value.slice(offset + header.length)) as CoverageSettings;
      for (const row of Object.values(settings.rows ?? {})) {
        const stored = row.status as string | undefined;
        if (stored === "Guter Skip") row.status = "Skip";
        else if (stored && !["Bestand", "Verpasst", "Skip", "Kein Signal", "Offen"].includes(stored)) delete row.status;
      }
      return { notes: value.slice(0, offset), settings };
    } catch {}
  }
  return { notes: value, settings: { gap: "", rows: {} } as CoverageSettings };
}
export function writeCoverage(notes: string, settings: CoverageSettings) {
  return notes + header + JSON.stringify(settings);
}

export function collectCoverage(days: { day: string; tickers: string[]; pack?: Pack; coverage?: DailyCoverage }[], start: string, end: string) {
  const watchlist = Array.from(new Set(days.flatMap((day) => day.tickers))).sort();
  const snapshots = days.map(({ day, tickers, pack, coverage }) => {
    const book = pack ? compute(pack.fills, day) : null;
    const events = book?.events.filter((event) => !event.ignored && /^(Entry |Add |Exit → )/.test(event.action)) ?? [];
    // The stored checks, turned around for tickers planned as a short.
    const rows = tickers.map((ticker) => ({ ticker, side: coverage?.[ticker]?.side }));
    const checks = entryChecksFor(pack, rows)?.items ?? [];
    return { day, events, held: book ? heldAtOpen(book, day) : new Set<string>(), watched: watchedOnly(rows),
      plans: book ? planOutcomes(rows, checks, book, day) : [], checks: new Map(checks.map((item) => [item.ticker, item])) };
  });
  const traded = Array.from(new Set(snapshots.flatMap((item) => item.events.map((event) => event.symbol)))).sort();
  const shadowlist = watchlist.filter((ticker) => !traded.includes(ticker));
  const pct = (ticker: string) => {
    const pack = days.find((item) => item.day === end)?.pack;
    if (!pack || eastern(pack.asOf) < end + " 16:00:00") return null;
    const daily = pack.charts[ticker]?.daily ?? [];
    const previous = daily.findLast((bar) => dailySessionDate(bar.t) < start);
    const close = daily.find((bar) => dailySessionDate(bar.t) === end);
    return previous && close ? (close.c / previous.c - 1) * 100 : null;
  };
  const benchmark = pct("QQQ");
  let hits = 0, evaluatedDays = 0, tradingDays = 0, system = 0, evaluated = 0, total = 0;
  // Long models always, short models only in weeks with a planned short.
  const noCount = () => ({ triggered: 0, stopped: 0, missed: 0, ambiguous: 0 });
  const byModel: Record<string, ReturnType<typeof noCount>> = Object.fromEntries(entryModels.map((model) => [model, noCount()]));
  for (const { events, checks } of snapshots) {
    if (events.length) {
      tradingDays++;
      if ([...checks.values()].some((check) => check.rank !== null)) {
        evaluatedDays++;
        if (events.some((event) => (checks.get(event.symbol)?.rank ?? Infinity) <= 3)) hits++;
      }
    }
    // First entries in the direction the check looked for (long unless planned as a short).
    const symbols = new Set(events.map((event) => event.symbol).filter((symbol) =>
      Math.sign(events.find((event) => event.symbol === symbol)!.qty) === (checks.get(symbol)?.side === "short" ? -1 : 1)));
    for (const ticker of symbols) {
      total++;
      const fidelity = checks.get(ticker)?.fidelity;
      if (fidelity) evaluated++;
      if (fidelity === "system") system++;
    }
    for (const check of checks.values()) for (const entry of check.entries) {
      const row = byModel[modelLabel(entry.model, check.side)] ??= noCount();
      row.triggered++;
      if (entry.stopped === true) row.stopped++;
      if (entry.stopped === null) row.ambiguous++;
      if (check.status === "V" && entry.stopped === false) row.missed++;
    }
  }
  const leadership = watchlist.map((ticker) => {
    const week_pct = pct(ticker);
    const entries: (EntryCheck & { day: string; side?: Side })[] = [];
    // Decisions clicked in the Daily Review; the signal comes from the entry check.
    const answers: { day: string; status: Decision; reason: string | null; note: string | null; signal: Signal }[] = [];
    const signals: Signal[] = [];
    let inBook = false, watched = false;
    const daily = days.map(({ tickers, coverage }, i) => {
      if (!tickers.includes(ticker)) return null;
      const snapshot = snapshots[i];
      const check: TickerCheck | undefined = snapshot.checks.get(ticker);
      for (const entry of check?.entries ?? []) entries.push({ ...entry, day: weekdays[i], side: check?.side });
      if (snapshot.events.some((event) => event.symbol === ticker)) return "G";
      const answer = coverage?.[ticker];
      const decision = normalizeDecision(answer?.status);
      if (!decision && snapshot.held.has(ticker)) {
        inBook = true;
        return "B";
      }
      const signal = signalFor(check?.status ?? "?");
      if (!decision && snapshot.watched.has(ticker)) {
        watched = true;
        return `(${signalSymbol[signal]})`;
      }
      signals.push(signal);
      if (decision) answers.push({ day: weekdays[i], status: decision, reason: answer?.reason?.trim() || null, note: answer?.note?.trim() || null, signal });
      return (decision ? decision[0] : "") + signalSymbol[signal];
    });
    const rvol = days.map(({ day, tickers, pack }) => tickers.includes(ticker) ? rvolOn(pack?.charts[ticker]?.daily, day)?.value ?? null : null);
    const decided = answers.map((answer) => answer.status);
    const status: Status = traded.includes(ticker) ? "Gehandelt" : decided.includes("Verpasst") ? "Verpasst" : decided.includes("Skip") ? "Skip"
      : signals.some(needsDecision) ? "Offen" : inBook ? "Bestand" : watched && !signals.length ? "Beobachtet" : "Kein Signal";
    // Planned direction per day, null where none was set.
    const sides = days.map(({ tickers, coverage }) => tickers.includes(ticker) ? coverage?.[ticker]?.side ?? null : null);
    const latest = answers.filter((answer) => answer.status === status && (answer.reason || answer.note)).at(-1);
    const dailyReason = latest?.reason ?? null;
    const dailyNote = latest?.note ?? null;
    return { ticker, week_pct, rs_vs_qqq: benchmark !== null && week_pct !== null ? week_pct - benchmark : null, daily, sides, rvol, status, entries, answers, dailyReason, dailyNote };
  });
  return { watchlist, traded, shadowlist, leadership, selection_quality: { hits, trading_days: tradingDays, evaluated_days: evaluatedDays },
    entry_fidelity: { system, total, evaluated }, week: start,
    plans: snapshots.map(({ day, plans }, i) => ({ day, label: weekdays[i], outcomes: plans })).filter((row) => row.outcomes.length), by_model: byModel, imported_days: days.filter((day) => day.pack).length };
}


export function coverageMarkdown(data: CoverageData) {
  const values = (items: string[]) => items.join(", ") || "—";
  return [
    "### Automatische Wochenübersicht",
    `- Watchlist: ${values(data.watchlist)}`,
    `- Gehandelt: ${values(data.traded)}`,
    `- Shadowlist: ${values(data.shadowlist)}`,
    ...(data.week >= PLAN_OUTCOME_START ? planLines(data.plans) : [
      `- Selection Quality: ${data.selection_quality.hits}/${data.selection_quality.evaluated_days} auswertbare Tage`,
      `- Entry-Treue: ${data.entry_fidelity.system}/${data.entry_fidelity.evaluated} geprüft · ${data.entry_fidelity.total - data.entry_fidelity.evaluated} offen`,
    ]),
    ...Object.entries(data.by_model).map(([model, entry]) => `- ${model}: ${entry.triggered} ausgelöst · ${entry.stopped} ausgestoppt · ${entry.missed} verpasst · ${entry.ambiguous} offen`),
    `- Legende Tageszellen: ${coverageLegend}`,
    ...data.leadership.map((row) => `- ${row.ticker}: ${row.status} · ${row.daily.map((day) => day ?? "·").join(" ")}${row.sides.some(Boolean)
      ? " · geplant: " + row.sides.map((side, i) => side && `${weekdays[i]} ${sideLabel[side]}`).filter(Boolean).join(", ") : ""}${row.answers.length
      ? " · Daily: " + row.answers.map((answer) => `${answer.day} ${answer.status}${[answer.reason, answer.note].filter(Boolean).length ? ` (${[answer.reason, answer.note].filter(Boolean).join("; ")})` : ""}`).join(", ") : ""}${row.rvol.some((value) => value != null)
      ? " · RVOL " + row.rvol.map((value, i) => value == null ? null : `${weekdays[i]} ${rvolText(value)}`).filter(Boolean).join(", ") : ""}${row.entries.length ? " · " + row.entries.map((entry) => `${modelLabel(entry.model, entry.side)} (${entry.day} ${entry.time} ET bei ${entry.level.toFixed(2)} USD${entry.stopped === true ? ", gestoppt" : entry.stopped === null ? ", Stop offen" : ""})`).join(", ") : ""}`),
  ].join("\n");
}
