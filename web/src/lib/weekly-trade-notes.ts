export const WEEKLY_ASSESSMENT_SEPARATOR = "\n\n--- Beurteilung mit Abstand ---\n";

export function splitWeeklyTradeNotes(value: string | null) {
  const [recap = "", ...assessment] = (value ?? "").split(WEEKLY_ASSESSMENT_SEPARATOR);
  return { recap, assessment: assessment.join(WEEKLY_ASSESSMENT_SEPARATOR) };
}

export function joinWeeklyTradeNotes(recap: string, assessment: string) {
  return assessment ? recap + WEEKLY_ASSESSMENT_SEPARATOR + assessment : recap;
}

export function dailyTradeBlock(text: string | null, ticker: string, tickers: Iterable<string>) {
  const known = new Set(tickers);
  const blocks: string[][] = [];
  let active: string[] | undefined;
  for (const raw of (text ?? "").split(/\r?\n/)) {
    const line = raw.trim();
    const start = line.match(/^(?:#{1,6}\s+|[-*]\s+)?\*{0,2}\$?([A-Z][A-Z0-9.\-]{0,9})(?:\s*\*{0,2})(?=\s|[:|–—-]|$)/);
    if (start && known.has(start[1])) {
      active = start[1] === ticker ? [line] : undefined;
      if (active) blocks.push(active);
    } else if (active) {
      active.push(raw);
    }
  }
  return blocks.map((block) => block.join("\n").trim()).join("\n\n");
}
