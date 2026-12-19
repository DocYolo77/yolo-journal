export const visualDailyStart = "2026-12-18";
export const visualWeeklyStart = "2026-12-14";
export const decimal = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const signed = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero" });
export const inUsd = (value: number | null | undefined) => value == null ? "—" : `${signed.format(value)} USD`;
export const inPercent = (value: number | null | undefined) => value == null ? "—" : `${signed.format(value)} %`;
export const tone = (value: number | null | undefined) => value == null || value === 0 ? "" : value > 0 ? "text-positive" : "text-negative";
