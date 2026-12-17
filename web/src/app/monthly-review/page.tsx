import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";
import { getCurrentTradeDateET, isValidTradeDate, shiftTradeDate } from "@/lib/trade-date";

const monthFormat = new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric", timeZone: "UTC" });

export default async function MonthlyReviewPage({ searchParams }: {
  searchParams: Promise<{ month?: string; week?: string }>;
}) {
  const { month, week } = await searchParams;
  const selected = typeof month === "string" && /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month)
    ? month : getCurrentTradeDateET().slice(0, 7);
  const [year, monthNumber] = selected.split("-");
  const params = new URLSearchParams({ year, month: monthNumber });
  if (typeof week === "string" && isValidTradeDate(week) && shiftTradeDate(week, 0) === week) {
    params.set("week", week);
  }
  return (
    <div>
      <PageHeader
        title="Monthly Review"
        description={monthFormat.format(new Date(`${selected}-01`))}
      />
      <Link href={`/daily-review?${params}`} className="mb-4 inline-block text-sm font-medium text-accent hover:underline">
        ← Zur Wochenübersicht
      </Link>
      <div className="rounded-lg border border-dashed border-border p-6 text-sm text-muted-foreground">
        Hier kommt der Textbaustein für den Monatsrückblick hin.
      </div>
    </div>
  );
}
