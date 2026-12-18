export type DailyHabit = { behavior: string; grade: string; comment: string };
export type IntradayRow = { time: string; grade: string; comment: string };
const focusTag = "\n\n--- Daily Focus v1 ---\n";
const intradayTag = "\n\n--- Intraday Segments v1 ---\n";

function readRows<T>(value: string | null | undefined, tag: string) {
  const text = value ?? "";
  const position = text.indexOf(tag);
  if (position >= 0) {
    try {
      const rows: unknown = JSON.parse(text.slice(position + tag.length));
      if (Array.isArray(rows)) return { note: text.slice(0, position), rows: rows as T[] };
    } catch {}
  }
  return { note: text, rows: null };
}

export const readDailyFocus = (value: string | null | undefined) => readRows<DailyHabit>(value, focusTag);
export const readIntraday = (value: string | null | undefined) => readRows<IntradayRow>(value, intradayTag);
export const writeDailyFocus = (note: string, rows: DailyHabit[]) => note + focusTag + JSON.stringify(rows);
export const writeIntraday = (note: string, rows: IntradayRow[]) => note + intradayTag + JSON.stringify(rows);

export function defaultIntraday(): IntradayRow[] {
  return ["09:30–11:00", "11:00–12:00", "12:00–14:00", "14:00–16:00"].map((time) => ({ time, grade: "", comment: "" }));
}

export function intradayMarkdown(value: string | null | undefined) {
  const { note, rows } = readIntraday(value);
  return [note, ...(rows ?? []).filter(({ grade, comment }) => grade || comment.trim())
    .map(({ time, grade, comment }) => [time ? time + " ET" : "", grade, comment.trim()].filter(Boolean).join(" · "))].filter(Boolean).join("\n");
}

export function dailyFocusMarkdown(value: string | null | undefined) {
  return (readDailyFocus(value).rows ?? []).filter(({ grade, comment }) => grade || comment.trim())
    .map(({ behavior, grade, comment }) => [behavior, grade, comment.trim()].filter(Boolean).join(" · ")).join("\n");
}
