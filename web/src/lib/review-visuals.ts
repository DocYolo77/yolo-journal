export const visualDailyStart = "2026-12-18";
/** How the exports name the closing answers: by what the page asked that day.
 * Under "Gut" a coach read a lesson as praise (22.12.2026). */
export const closingLabels = (day: string) => day >= visualDailyStart
  ? { learned: "Gelernt", change: "Ab heute ändern", repeat: "Wiederholen" } : { learned: "Gut", change: "Besser", repeat: "Wiederholen" };
export const visualWeeklyStart = "2026-12-14";
export const decimal = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const signed = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero" });
export const inUsd = (value: number | null | undefined) => value == null ? "—" : `${signed.format(value)} USD`;
export const inPercent = (value: number | null | undefined) => value == null ? "—" : `${signed.format(value)} %`;
export const tone = (value: number | null | undefined) => value == null || value === 0 ? "" : value > 0 ? "text-positive" : "text-negative";
