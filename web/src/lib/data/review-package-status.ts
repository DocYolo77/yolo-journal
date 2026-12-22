import { getSupabaseAuthServerClient } from "@/lib/supabase/auth-server";

/** Whether broker data was imported for the day. Decides if the Daily opens with the performance block or straight with the plan. */
export async function hasReviewPackage(day: string): Promise<boolean> {
  const db = await getSupabaseAuthServerClient();
  const { data } = await db.from("review_packages").select("day").eq("day", day).limit(1);
  return Boolean(data?.length);
}
