"use server";

import { addReviewTime, type ReviewArea } from "@/lib/data/review-time";

// Called every ~30 s by the review timer while a review page is visible
// and in use. Failures are swallowed by the caller — a missed tick must
// never disturb the review itself.
export async function addReviewTimeAction(day: string, area: ReviewArea, seconds: number) {
  return addReviewTime(day, area, seconds);
}
