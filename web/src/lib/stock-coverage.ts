import { compute, dailySessionDate, eastern } from "@/lib/review-engine";
import { entryModels, type EntryCheck, type TickerCheck } from "@/lib/daily-entry-check";
import type { Pack } from "@/lib/review-package";
import { rvolOn, rvolText } from "@/lib/rvol";

// Two separate questions per watchlist ticker and day (2026-12-19):
// the decision is the trader's (Gehandelt from the fills, otherwise Verpasst =
// unconscious, Skip = conscious), the signal outcome is the system's entry
// check. The old five-way status mixed both; stored old words are read through
// normalizeDecision (Guter Skip → Skip; Fehlschlag/Fehlsignal/Schwach were
// outcomes, not decisions, and fall back to "no decision").
export const coverageStatuses = ["Gehandelt", "Verpasst", "Skip", "Kein Signal", "Offen"] as const;
type Status = typeof coverageStatuses[number];
export const decisionChoices = ["Verpasst", "Skip"] as const;
export type Decision = typeof decisionChoices[number];
export const missReasons = ["Nicht gesehen", "Alarm vergessen", "Nicht verfügbar (Kliniktag)", "Gezögert", "Entry zu spät"];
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
export const coverageLegend = "G gehandelt · V verpasst · S Skip · + Signal hielt · × Signal gescheitert · – kein Signal · ? kein Check · · nicht auf der Tages-Watchlist";
export type DailyCoverage = Record<string, { status: string | null; reason: string | null; note?: string | null }>;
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
        else if (stored && !["Verpasst", "Skip", "Kein Signal", "Offen"].includes(stored)) delete row.status;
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
  const snapshots = days.map(({ day, pack }) => {
    const events = pack ? compute(pack.fills, day).events.filter((event) => !event.ignored && /^(Entry |Add |Exit → )/.test(event.action)) : [];
    return { day, events, checks: new Map(pack?.entryChecks?.items.map((item) => [item.ticker, item])) };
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
  const byModel = Object.fromEntries(entryModels.map((model) => [model, { triggered: 0, stopped: 0, missed: 0, ambiguous: 0 }]));
  for (const { events, checks } of snapshots) {
    if (events.length) {
      tradingDays++;
      if ([...checks.values()].some((check) => check.rank !== null)) {
        evaluatedDays++;
        if (events.some((event) => (checks.get(event.symbol)?.rank ?? Infinity) <= 3)) hits++;
      }
    }
    const symbols = new Set(events.map((event) => event.symbol).filter((symbol) => events.find((event) => event.symbol === symbol)!.qty > 0));
    for (const ticker of symbols) {
      total++;
      const fidelity = checks.get(ticker)?.fidelity;
      if (fidelity) evaluated++;
      if (fidelity === "system") system++;
    }
    for (const check of checks.values()) for (const entry of check.entries) {
      const row = byModel[entry.model];
      row.triggered++;
      if (entry.stopped === true) row.stopped++;
      if (entry.stopped === null) row.ambiguous++;
      if (check.status === "V" && entry.stopped === false) row.missed++;
    }
  }
  const leadership = watchlist.map((ticker) => {
    const week_pct = pct(ticker);
    const entries: (EntryCheck & { day: string })[] = [];
    // Decisions clicked in the Daily Review; the signal comes from the entry check.
    const answers: { day: string; status: Decision; reason: string | null; note: string | null; signal: Signal }[] = [];
    const signals: Signal[] = [];
    const daily = days.map(({ tickers, coverage }, i) => {
      if (!tickers.includes(ticker)) return null;
      const snapshot = snapshots[i];
      const check: TickerCheck | undefined = snapshot.checks.get(ticker);
      for (const entry of check?.entries ?? []) entries.push({ ...entry, day: weekdays[i] });
      if (snapshot.events.some((event) => event.symbol === ticker)) return "G";
      const signal = signalFor(check?.status ?? "?");
      signals.push(signal);
      const answer = coverage?.[ticker];
      const decision = normalizeDecision(answer?.status);
      if (decision) answers.push({ day: weekdays[i], status: decision, reason: answer?.reason?.trim() || null, note: answer?.note?.trim() || null, signal });
      return (decision ? decision[0] : "") + signalSymbol[signal];
    });
    const rvol = days.map(({ day, tickers, pack }) => tickers.includes(ticker) ? rvolOn(pack?.charts[ticker]?.daily, day)?.value ?? null : null);
    const decided = answers.map((answer) => answer.status);
    const status: Status = traded.includes(ticker) ? "Gehandelt" : decided.includes("Verpasst") ? "Verpasst" : decided.includes("Skip") ? "Skip"
      : signals.some(needsDecision) ? "Offen" : "Kein Signal";
    const latest = answers.filter((answer) => answer.status === status && (answer.reason || answer.note)).at(-1);
    const dailyReason = latest?.reason ?? null;
    const dailyNote = latest?.note ?? null;
    return { ticker, week_pct, rs_vs_qqq: benchmark !== null && week_pct !== null ? week_pct - benchmark : null, daily, rvol, status, entries, answers, dailyReason, dailyNote };
  });
  return { watchlist, traded, shadowlist, leadership, selection_quality: { hits, trading_days: tradingDays, evaluated_days: evaluatedDays },
    entry_fidelity: { system, total, evaluated }, by_model: byModel, imported_days: days.filter((day) => day.pack).length };
}


export function coverageMarkdown(data: CoverageData) {
  const values = (items: string[]) => items.join(", ") || "—";
  return [
    "### Automatische Wochenübersicht",
    `- Watchlist: ${values(data.watchlist)}`,
    `- Gehandelt: ${values(data.traded)}`,
    `- Shadowlist: ${values(data.shadowlist)}`,
    `- Selection Quality: ${data.selection_quality.hits}/${data.selection_quality.evaluated_days} auswertbare Tage`,
    `- Entry-Treue: ${data.entry_fidelity.system}/${data.entry_fidelity.evaluated} geprüft · ${data.entry_fidelity.total - data.entry_fidelity.evaluated} offen`,
    ...Object.entries(data.by_model).map(([model, entry]) => `- ${model}: ${entry.triggered} ausgelöst · ${entry.stopped} ausgestoppt · ${entry.missed} verpasst · ${entry.ambiguous} offen`),
    `- Legende Tageszellen: ${coverageLegend}`,
    ...data.leadership.map((row) => `- ${row.ticker}: ${row.status} · ${row.daily.map((day) => day ?? "·").join(" ")}${row.answers.length
      ? " · Daily: " + row.answers.map((answer) => `${answer.day} ${answer.status}${[answer.reason, answer.note].filter(Boolean).length ? ` (${[answer.reason, answer.note].filter(Boolean).join("; ")})` : ""}`).join(", ") : ""}${row.rvol.some((value) => value != null)
      ? " · RVOL " + row.rvol.map((value, i) => value == null ? null : `${weekdays[i]} ${rvolText(value)}`).filter(Boolean).join(", ") : ""}${row.entries.length ? " · " + row.entries.map((entry) => `${entry.model} (${entry.day} ${entry.time} ET bei ${entry.level.toFixed(2)} USD${entry.stopped === true ? ", gestoppt" : entry.stopped === null ? ", Stop offen" : ""})`).join(", ") : ""}`),
  ].join("\n");
}
