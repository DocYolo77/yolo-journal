import { compute, dailySessionDate, eastern } from "@/lib/review-engine";
import { entryModels, type EntryCheck, type TickerCheck } from "@/lib/daily-entry-check";
import type { Pack } from "@/lib/review-package";

// "Fehlschlag" (signal triggered and then failed) was called "Fehlsignal"
// until 2026-12-19; saved rows with the old word are read as Fehlschlag.
export const coverageStatuses = ["Gehandelt", "Verpasst", "Fehlschlag", "Guter Skip", "Schwach", "Offen"] as const;
type Status = typeof coverageStatuses[number];
export const missReasons = ["Nicht gesehen", "Entry zu spät / zu extended", "Nicht verfügbar (Kliniktag)", "Gezögert", "Risk-/Heat-Limit erreicht", "Sonstiges"];
// Why a mechanically valid trigger was rightly not taken — the context
// filter, as opposed to missReasons for setups that should have been taken.
export const skipReasons = ["Zu extended vom EMA", "Kein Pullback", "Regime", "Earnings", "Nicht tight genug",
  "Optimaler Entry schon in den letzten Sessions abgelaufen", "Sonstiges"];
export const reasonsFor = (status: string | undefined) => status === "Verpasst" ? missReasons : status === "Guter Skip" ? skipReasons : null;
const labels: Record<string, Status> = { G: "Gehandelt", V: "Verpasst", F: "Fehlschlag", S: "Guter Skip", x: "Schwach", "?": "Offen" };
export const coverageLabel = (code: string | null | undefined) => code ? labels[code] ?? null : null;
const codeFor = (status: string | null | undefined) => {
  const normalized = status === "Fehlsignal" ? "Fehlschlag" : status;
  return Object.entries(labels).find(([, label]) => label === normalized)?.[0] ?? null;
};
export type DailyCoverage = Record<string, { status: string | null; reason: string | null }>;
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
        if ((row.status as string | undefined) === "Fehlsignal") row.status = "Fehlschlag";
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
    // Answers clicked in the Daily Review win over the system status of that day.
    const answers: { day: string; status: string; reason: string | null }[] = [];
    const daily = days.map(({ tickers, coverage }, i) => {
      if (!tickers.includes(ticker)) return null;
      const snapshot = snapshots[i];
      const check: TickerCheck | undefined = snapshot.checks.get(ticker);
      for (const entry of check?.entries ?? []) entries.push({ ...entry, day: weekdays[i] });
      if (snapshot.events.some((event) => event.symbol === ticker)) return "G";
      const answer = coverage?.[ticker];
      const code = codeFor(answer?.status);
      if (answer?.status && code) answers.push({ day: weekdays[i], status: labels[code], reason: answer.reason?.trim() || null });
      return code ?? check?.status ?? "?";
    });
    const status = traded.includes(ticker) ? "Gehandelt" : coverageStatuses.find((choice) =>
      choice !== "Gehandelt" && choice !== "Offen" && !(choice === "Schwach" && daily.includes("?")) && daily.some((state) => state && labels[state] === choice)) ?? "Offen";
    const dailyReason = answers.filter((answer) => answer.status === status && answer.reason).at(-1)?.reason ?? null;
    return { ticker, week_pct, rs_vs_qqq: benchmark !== null && week_pct !== null ? week_pct - benchmark : null, daily, status, entries, answers, dailyReason };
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
    ...data.leadership.map((row) => `- ${row.ticker}: ${row.status} · ${row.daily.map((day) => day ?? "·").join(" ")}${row.answers.some((answer) => answer.reason)
      ? " · Daily: " + row.answers.filter((answer) => answer.reason).map((answer) => `${answer.day} ${answer.status} (${answer.reason})`).join(", ") : ""}${row.entries.length ? " · " + row.entries.map((entry) => `${entry.model} (${entry.day} ${entry.time} ET bei ${entry.level.toFixed(2)} USD${entry.stopped === true ? ", gestoppt" : entry.stopped === null ? ", Stop offen" : ""})`).join(", ") : ""}`),
  ].join("\n");
}
