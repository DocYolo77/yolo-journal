import { getSupabaseAdmin } from "@/lib/supabase/server";
import { isValidTradeDate } from "@/lib/trade-date";

export type ReviewArea = "daily" | "weekly";
export const REVIEW_AREAS: ReviewArea[] = ["daily", "weekly"];
// One timer tick never adds more than this — protects against a stuck
// tab or a replayed request inflating the counter.
const MAX_INCREMENT = 120;

export async function addReviewTime(day: string, area: ReviewArea, seconds: number): Promise<{ error: string | null }> {
  if (!isValidTradeDate(day) || !REVIEW_AREAS.includes(area)) return { error: "Ungültige Review-Zeit." };
  const increment = Math.round(seconds);
  if (!Number.isFinite(increment) || increment < 1 || increment > MAX_INCREMENT) return { error: "Ungültige Review-Zeit." };
  const db = getSupabaseAdmin();
  const { data, error } = await db.from("review_time").select("seconds").eq("day", day).eq("area", area).maybeSingle();
  if (error) return { error: error.message };
  const next = (data?.seconds ?? 0) + increment;
  const { error: writeError } = await db.from("review_time")
    .upsert({ day, area, seconds: next, updated_at: new Date().toISOString() }, { onConflict: "day,area" });
  return { error: writeError?.message ?? null };
}

export async function getReviewSeconds(day: string, area: ReviewArea): Promise<number> {
  const { data, error } = await getSupabaseAdmin().from("review_time").select("seconds").eq("day", day).eq("area", area).maybeSingle();
  return error ? 0 : data?.seconds ?? 0;
}

/** All recorded review time since `since` (inclusive), summed per day. Empty if the table is missing. */
export async function getReviewTimeByDay(since: string): Promise<Map<string, number>> {
  const { data, error } = await getSupabaseAdmin().from("review_time").select("day,seconds").gte("day", since);
  const byDay = new Map<string, number>();
  if (error) return byDay;
  for (const row of data ?? []) byDay.set(row.day, (byDay.get(row.day) ?? 0) + row.seconds);
  return byDay;
}

export function formatDuration(seconds: number) {
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}
