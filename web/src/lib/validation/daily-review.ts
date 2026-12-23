import type { DailyReviewGuardrailStatus } from "@/lib/supabase/types";

// v2 Daily Review — a pure capture tool. This file holds only the
// vocabulary that has to be a stable, shared constant (the fixed
// guardrail keys, the shadow-text prompts) and small field normalizers.
// There are deliberately no Setup/Trigger/Stop-Logic option lists here
// — those are free text with autocomplete-from-history (see
// lib/data/daily-review.ts's getFieldSuggestions), not enums. "Die
// Setup-Sprache ändert sich schneller als jedes Enum."

// §3.4 — the only block with fixed structure. Nine keys, exact order,
// exact German labels. The Action-Fenster/Entry-Zeitfenster guardrail
// from the old system is deliberately not here (spec: "ist kein
// Guardrail und taucht in dieser Liste nicht auf").
export const DAILY_REVIEW_GUARDRAILS: { key: string; label: string }[] = [
  { key: "source", label: "Nur Namen von der Vorab-Watchlist" },
  { key: "daily_limit", label: "Tageslimit 3 Ticker" },
  { key: "risk", label: "Risk-Limit eingehalten" },
  { key: "securing", label: "Sicherungs-Schranke (nicht 3 offen und keine gesichert)" },
  { key: "freq_stop", label: "Intraday-Frequenz-Stop (2× ≤ −0,5R)" },
  { key: "mtd", label: "MTD-Pausenregel" },
  { key: "no_impulse_adds", label: "Keine impulsiven Adds" },
  { key: "own_trigger", label: "Entry auf dem eigenen Trigger — nicht davor" },
  { key: "stop_sacred", label: "Stop unverletzlich, kein Aussitzen" },
];

export const GUARDRAIL_STATUS_LABELS: Record<DailyReviewGuardrailStatus, string> = {
  held: "Eingehalten",
  broken: "Verletzt",
  override: "Bewusster Override",
  na: "n. a.",
};

export const GUARDRAIL_STATUS_ORDER: DailyReviewGuardrailStatus[] = ["held", "broken", "override", "na"];
/** From this day on only breaches are clicked: three of four rules stood on
 *  "Eingehalten" every single day and said nothing. No row = kept. */
export const GUARDRAIL_BREACH_START = "2026-12-23";
export const GUARDRAIL_BREACHES: DailyReviewGuardrailStatus[] = ["broken", "override"];
/** "Risk-Limit eingehalten: Verletzt" contradicts itself, so breach days drop the word. */
export function guardrailTitle(key: string, day: string): string {
  const label = DAILY_REVIEW_GUARDRAILS.find((rule) => rule.key === key)?.label ?? key;
  return day >= GUARDRAIL_BREACH_START ? label.replace(/ eingehalten$/, "") : label;
}
/** The unclicked rest in one line, so the exports never leave it open. Only for finished days. */
export function guardrailRest(day: string, statuses: DailyReviewGuardrailStatus[], graded: boolean): string | null {
  if (day < GUARDRAIL_BREACH_START || !graded) return null;
  return statuses.some((status) => GUARDRAIL_BREACHES.includes(status)) ? "Alle anderen Guardrails eingehalten." : "Kein Guardrail verletzt.";
}

/**
 * Trade cards on this trade_date or earlier keep the "legacy" three-
 * field Setup/Taktik/Stop-Placement layout (bound to `setup`/
 * `trigger_tactic`/`stop_logic`) because real data already exists there.
 * 2026-09-22 onward, new cards get one merged field instead
 * (`setup_taktik_stop`). Not retroactive — see the 20260922000000
 * migration.
 */
export const SETUP_MERGE_CUTOVER_DATE = "2026-09-22";

/**
 * Trade_dates on or after this date drop the Ticker-Karten repeatable
 * cards entirely in favor of one freeform `trades_notes` field (same
 * shape as `portfolio_management`) — the user dumps ticker/thesis/
 * thoughts as they happen and lets the later LLM chat sort it out with
 * real prices. Earlier dates keep rendering `daily_review_trades` as
 * before. Not retroactive — see the 20261008000000 migration.
 */
export const TRADES_FREITEXT_CUTOVER_DATE = "2026-10-08";

// §4 — Shadowtexte. Placeholder-as-prompt text, styled as a guiding
// question, never persisted. Verbatim German wording from the spec —
// do not paraphrase, the exact phrasing is what makes them work as a
// recall cue.
export const SHADOW_TEXTS = {
  personalState:
    "Wie war der Zustand vor dem Open — und hat er sich während der Session verändert? Fester Screen oder unterwegs? Gab es einen Impuls, den du erkannt und nicht ausgeführt hast? Euphorie? Angst? Verzweiflung? Teilst du Screenshots?",
  tradeSetup:
    "Welche Struktur, in deinen Worten? Steht der Name über oder unter EMA10/EMA20? Tight and orderly — oder Barcode? Wie eng waren die letzten zwei bis drei Sessions?",
  tradeTriggerTactic:
    "Welcher Trigger, und hast du ihn abgewartet — oder warst du vorher drin? War das der optimale Einstieg der letzten 5–10 Tage? Falls nein: Wo lag der bessere Punkt, und warum hast du ihn nicht genommen?",
  tradeStopLogic: "Wo lag der Anker und wie weit war er entfernt? War der Stop erreichbar oder konstruiert?",
  // 2026-09-22: Setup/Taktik/Stop Placement merge into one field for
  // cards on or after SETUP_MERGE_CUTOVER_DATE — all three original
  // prompts kept verbatim, labeled inline so the merged question stays
  // scannable.
  tradeSetupTaktikStop:
    "Setup: Welche Struktur, in deinen Worten? Steht der Name über oder unter EMA10/EMA20? Tight and orderly — oder Barcode? Wie eng waren die letzten zwei bis drei Sessions? Taktik: Welcher Trigger, und hast du ihn abgewartet — oder warst du vorher drin? War das der optimale Einstieg der letzten 5–10 Tage? Falls nein: Wo lag der bessere Punkt, und warum hast du ihn nicht genommen? Stop Placement: Wo lag der Anker und wie weit war er entfernt? War der Stop erreichbar oder konstruiert?",
  tradeWeitereThese: "Nur falls nötig — zusätzlicher Kontext zum Setup, der oben nicht reinpasst.",
  tradeWhatHappened:
    "Verlauf ohne Bewertung. Traktion sofort, Rücksetzer, Stop, Re-Add? Wie sah die Schlusskerze aus?",
  whatWentWell: "Nicht nur Ergebnisse — auch Dinge, die du gelassen hast. Welche Regel hat gehalten, obwohl sie unbequem war?",
  whatWentWrong: "Wo bist du vom Plan abgewichen, und war die Abweichung bewusst? Welcher Fehler ist eine Wiederholung?",
  whatToImprove: "Eine Sache. Konkret genug, dass sie morgen prüfbar ist.",
  whatToRepeat: "Eine Sache, die heute getragen hat. Konkret genug, dass du sie morgen wieder tun kannst.",
  postSessionReview: "Allgemeine Gedankengänge zur Session — frei, unstrukturiert, bevor es in die drei festen Fazit-Felder geht.",
  guardrailsNote:
    "Limit, Risiko, Quelle, Stops — was hat gehalten, was nicht? Bewusster Override zählt als eingehalten, wenn er als solcher deklariert ist.",
  selfGrade: "Deutsche Schulnote, Prozess nicht PnL. Ein grüner Tag kann eine 4 sein, ein roter eine 1.",
  // v2.1: Ausblick moved from block 6 (tomorrow's session) to block 2
  // (today's session, filled in the morning) — wording updated from
  // "morgen"/"gestern" framing to "heute"/"gestern" accordingly.
  watchlist: "Welche Namen sind reif — und in welche Richtung? Was steht schon in Position und braucht heute eine Entscheidung?",
  // 2026-09-21: merged with the old standalone Marktumgebung block —
  // both original prompts kept verbatim, back to back, since the field
  // now covers both questions at once.
  sessionPlan:
    "Wo stehen QQQ/SPY zu EMA10, EMA20, SMA50? Wie weit sind die Indizes vom SMA50 entfernt — ist etwas überdehnt? Was hat die Breite gemacht, wer führt, wer bricht? Auflösung oder weiter in der Range? Stärke oder Rücksetzer? Wo willst du aggressiv sein, wo gar nicht? Welche Taktik pro Name, und was muss passieren, damit du NICHT klickst? Was ist gestern liegengeblieben, das heute zuerst drankommt? Wie fühlst du dich vor dem Open?",
  opportunitySpike:
    "Welche Gruppe, welches Setup, welche frische Traktion würden heute mehr Risk rechtfertigen? Eine Zeile genügt. Wenn nichts davon eintritt: Standard-Risk. Bedingung vorher aufschreiben, nicht hinterher begründen.",
  tractionRecentTrades: "Traktion in den letzten 3, 6, 12 Trades?",
  portfolioManagement: "Alle Aktionen in Bezug auf Bestandspositionen und deren Entwicklungen.",
  tradesNotes:
    "Ticker, These und Gedanken zu den Trades der Session — einfach nacheinander reinschreiben, wie sie passieren. Preise und die endgültige Sortierung kommen später im Gespräch.",
} as const;

/** Uppercase-trims a ticker input. Empty string means "not a valid ticker". */
export function normalizeTicker(raw: string): string {
  return raw.trim().toUpperCase();
}

/** Parses a free-text numeric field (risk %, 1R USD, NLV, focus level) — empty string means "leave null", not zero. */
export function parseOptionalNumber(raw: string): { value: number | null; error?: string } {
  const trimmed = raw.trim();
  if (trimmed === "") return { value: null };
  const parsed = Number(trimmed.replace(",", "."));
  if (!Number.isFinite(parsed)) return { value: null, error: "Muss eine Zahl sein." };
  return { value: parsed };
}

/** Focus level: 1..5, half-steps allowed (3.5 is a real recorded value), no default. */
export function parseFocusLevel(raw: string): { value: number | null; error?: string } {
  const result = parseOptionalNumber(raw);
  if (result.error || result.value === null) return result;
  if (result.value < 1 || result.value > 5) {
    return { value: null, error: "Fokus muss zwischen 1 und 5 liegen." };
  }
  return result;
}

/** Trims a free-text field to null-if-empty, so autosave never persists a lone empty string. */
export function normalizeText(raw: string): string | null {
  const trimmed = raw.trim();
  return trimmed === "" ? null : trimmed;
}
