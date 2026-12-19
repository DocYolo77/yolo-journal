import { dailySessionDate } from "@/lib/review-engine";

type VolumeBar = { t: number; o: number; c: number; v: number };

// Swing-Data RVOL: a session's volume divided by the average volume of the
// previous 50 sessions (50-bar lookback on the daily chart). 1.5 and above
// counts as elevated and is marked green (closed up) or red (closed down).
export const RVOL_LOOKBACK = 50;
export const RVOL_HIGH = 1.5;

export function rvolSeries(bars: VolumeBar[], lookback = RVOL_LOOKBACK): (number | null)[] {
  let sum = 0;
  return bars.map((bar, i) => {
    const value = i >= lookback && sum > 0 ? bar.v / (sum / lookback) : null;
    sum += bar.v;
    if (i >= lookback) sum -= bars[i - lookback].v;
    return value;
  });
}

/** RVOL of one session (YYYY-MM-DD) from daily bars, or null without 50 prior sessions. */
export function rvolOn(bars: VolumeBar[] | undefined, day: string): { value: number; up: boolean } | null {
  if (!bars?.length) return null;
  const index = bars.findIndex((bar) => dailySessionDate(bar.t) === day);
  if (index < 0) return null;
  const value = rvolSeries(bars)[index];
  return value == null ? null : { value, up: bars[index].c >= bars[index].o };
}

export const rvolText = (value: number) => value.toFixed(1).replace(".", ",");
