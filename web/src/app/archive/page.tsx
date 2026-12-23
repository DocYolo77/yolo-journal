import { redirect } from "next/navigation";

// The archive listed the same days and weeks as the review overview and is gone
// since 2026-12-23. Old links land on the overview.
export default function ArchivePage() {
  redirect("/daily-review");
}
