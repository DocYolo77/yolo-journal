// Easiest Money rows are [ticker, note] pairs. A day without one is an answer
// too: it is stored as a single row with a dash as ticker ("Heute keins"), so
// nobody has to invent a ticker to finish the review.
export const NO_PLAY = "–";
export const NO_PLAY_NOTE = "Heute keins";

export function readPlays(value: string | null | undefined): string[][] {
  try {
    const parsed: unknown = value ? JSON.parse(value) : null;
    return Array.isArray(parsed) ? parsed.filter(Array.isArray) : [];
  } catch {
    return [];
  }
}

export const isNoPlay = (row: string[] | undefined) => row?.[0]?.trim() === NO_PLAY;
/** The reason typed next to "Heute keins", without the default text. */
export const noPlayReason = (row: string[]) => (row[1] ?? "").trim() === NO_PLAY_NOTE ? "" : row[1] ?? "";
