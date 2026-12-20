"use server";
import { updateMonthlyReviewFields, type MonthlyReviewFieldPatch } from "@/lib/data/monthly-review";

export async function updateMonthlyReviewFieldsAction(id: string, patch: MonthlyReviewFieldPatch) {
  return updateMonthlyReviewFields(id, patch);
}
