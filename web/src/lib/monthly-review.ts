import type { MonthlyStatistics } from "@/lib/monthly-statistics";
import type { MonthlyClicks, MonthlyReviewRow } from "@/lib/supabase/types";
import { WEEKLY_DEMON_ITEMS } from "@/lib/validation/weekly-review";
import type { MonthlyWeek } from "@/lib/data/monthly-review";

// Monthly Review beta (2026-12-19), built on two ideas:
// Tom Dante: a review boils down to "What worked? What didn't? What's next?",
//   and an edge is strike rate, payoff, frequency and execution.
// Lance Breitstein: process over P&L; study the highlight reel (the biggest
//   winners, sized up when it was pocket aces) and the costliest mistakes.
// Numbers are computed; everything else is a click or one short sentence.

export const sizeChoices = [["klein", "zu klein"], ["passend", "passend"], ["gross", "zu groß"]] as const;
export const causeChoices = [
  ["regelbruch", "Regelbruch"], ["setup", "Kein A+-Setup"], ["size", "Size zu groß"],
  ["stop", "Stop zu spät / ausgesessen"], ["normal", "Normaler Verlust im System"],
] as const;
export const frequencyChoices = [["nie", "nie"], ["einmal", "einmal"], ["mehrfach", "mehrfach"], ["dominant", "dominant"]] as const;
export const habitChoices = [["immer", "immer"], ["meist", "meistens"], ["selten", "selten"]] as const;
export const monthlyDemons = WEEKLY_DEMON_ITEMS;

const label = (choices: readonly (readonly [string, string])[], value: string | undefined) => choices.find(([key]) => key === value)?.[1];
const r = (value: number | null) => value == null ? "—" : `${value > 0 ? "+" : ""}${value.toFixed(2).replace(".", ",")} R`;
const pct = (value: number | null) => value == null ? "—" : `${value > 0 ? "+" : ""}${value.toFixed(2).replace(".", ",")} %`;
const num = (value: number | null, digits = 2) => value == null ? "—" : value.toFixed(digits).replace(".", ",");

export function monthlyMarkdown({ monthLabel, review, clicks, stats, weeks, demonWeeks, dailyReviewed, dailySessions }: {
  monthLabel: string; review: MonthlyReviewRow; clicks: MonthlyClicks; stats: MonthlyStatistics; weeks: MonthlyWeek[];
  demonWeeks: Record<string, number>; dailyReviewed: number; dailySessions: number;
}) {
  const lines = [`# Monthly Review · ${monthLabel}`, "", "## Der Monat in Zahlen (automatisch)",
    `- Monat: ${pct(stats.monthPct)}${stats.monthAsOf ? ` (bis ${stats.monthAsOf})` : ""} · Setup-R gesamt ${r(stats.totalR)} aus ${stats.trades} Trades mit Initialstop (${stats.closedTotal} geschlossen)`,
    `- Edge: Trefferquote ${stats.strikeRate == null ? "—" : Math.round(stats.strikeRate * 100) + " %"} · Payoff ${num(stats.payoff)} (Ø ${r(stats.avgWin)} / ${r(stats.avgLoss)}) · Frequenz ${num(stats.perSession, 1)} Einstiege je Session · Erwartungswert ${r(stats.expectancy)}`,
    `- Ausführung: Stop-Disziplin ${stats.beyondStop} von ${stats.losses} Verlusten schlechter als −1,25 R · Tage über Ticker-Plan: ${stats.slots.overPlan.length}${stats.slots.overPlan.length ? ` (${stats.slots.overPlan.map((row) => `${row.day} ${row.tickers.length}/${row.plan}`).join(", ")})` : ""} · über Richtzahl 3: ${stats.slots.overGuideline.length}${stats.slots.overGuideline.length ? ` (${stats.slots.overGuideline.map((row) => row.day).join(", ")})` : ""}`,
    `- Review-Abdeckung: ${dailyReviewed}/${dailySessions} Dailys · Weeklys ${weeks.map((week) => `KW ${week.isoWeek} ${week.grade || "—"}`).join(", ")}`,
  ];
  if (stats.best.length) {
    lines.push("", "## Highlight Reel");
    for (const trade of stats.best) {
      const answers = [clicks.aces?.[trade.id] && `A+: ${clicks.aces[trade.id] === "ja" ? "ja" : "nein"}`,
        label(sizeChoices, clicks.size?.[trade.id]) && `Size ${label(sizeChoices, clicks.size?.[trade.id])}`].filter(Boolean);
      lines.push(`- ${trade.ticker} ${trade.direction} · ${r(trade.r)} · ${trade.opened}${answers.length ? ` · ${answers.join(" · ")}` : ""}`);
    }
    if (review.best_common?.trim()) lines.push(`- Gemeinsamer Nenner: ${review.best_common.trim()}`);
  }
  if (stats.worst.length) {
    lines.push("", "## Teuerste Trades");
    for (const trade of stats.worst) {
      const cause = label(causeChoices, clicks.cause?.[trade.id]);
      lines.push(`- ${trade.ticker} ${trade.direction} · ${r(trade.r)} · ${trade.opened}${cause ? ` · ${cause}` : ""}`);
    }
    if (review.worst_prevent?.trim()) lines.push(`- Hätte verhindert: ${review.worst_prevent.trim()}`);
  }
  const demonLines = monthlyDemons.flatMap((demon) => {
    const level = label(frequencyChoices, clicks.demons?.[demon.key]);
    return level && level !== "nie" ? [`- ${demon.label}: ${level}${demonWeeks[demon.key] ? ` (in ${demonWeeks[demon.key]} Weeklys markiert)` : ""}`] : [];
  });
  if (demonLines.length) lines.push("", "## Demons des Monats", ...demonLines);
  const sit = label(habitChoices, clicks.sit);
  const strike = label(habitChoices, clicks.strike);
  if (sit || strike) lines.push("", "## Sitzen und Zuschlagen",
    ...(sit ? [`- Bei schwachen Setups auf den Händen gesessen: ${sit}`] : []),
    ...(strike ? [`- Bei A+ ohne Zögern zugeschlagen: ${strike}`] : []));
  const questions = [["Was lief gut?", review.went_well], ["Was lief nicht?", review.went_wrong], ["Was kommt als Nächstes?", review.whats_next]]
    .filter(([, text]) => text?.trim());
  if (questions.length) lines.push("", "## Drei Fragen", ...questions.map(([title, text]) => `### ${title}\n${text!.trim()}`));
  if (review.one_thing?.trim()) lines.push("", "## Eine Sache für den nächsten Monat", review.one_thing.trim(),
    ...(clicks.drawdown ? [`- Im Drawdown oder emotional beschlossen: ${clicks.drawdown === "ja" ? "ja" : "nein"}`] : []));
  if (review.grade) lines.push("", "## Monatsnote", `- ${review.grade}${review.grade_note?.trim() ? ` · ${review.grade_note.trim()}` : ""}`);
  if (review.coach?.trim()) lines.push("", "## AI-Coaching-Fazit", review.coach.trim());
  return lines.join("\n");
}
