import { redirect } from "next/navigation";
import { getCurrentTradeDateET, isValidTradeDate } from "@/lib/trade-date";

// The standalone shadowlist page was removed on 2026-12-19: it duplicated the
// Daily chapter "Entry-Check & Shadowlist", which now also holds the story PNG
// export. Old links land on that chapter.
export default async function ShadowlistPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const { date } = await searchParams;
  const tradeDate = date && isValidTradeDate(date) ? date : getCurrentTradeDateET();
  redirect(`/daily-review?date=${tradeDate}#d-entry`);
}
