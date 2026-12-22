import { ReviewHeader } from "@/components/review/review-header";
import { MonthlyReviewForm } from "@/components/monthly-review/monthly-review-form";
import { getMonthlyReviewData } from "@/lib/data/monthly-review";
import { getCurrentTradeDateET } from "@/lib/trade-date";
import "@/components/daily-review/sand.css";

const monthFormat = new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric", timeZone: "UTC" });
const shiftMonth = (month: string, delta: number) => {
  const [year, number] = month.split("-").map(Number);
  return new Date(Date.UTC(year, number - 1 + delta, 1)).toISOString().slice(0, 7);
};

export default async function MonthlyReviewPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { month } = await searchParams;
  const current = getCurrentTradeDateET().slice(0, 7);
  const selected = typeof month === "string" && /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month) ? month : current;
  const monthLabel = monthFormat.format(new Date(`${selected}-01T12:00:00Z`));
  const { data, error } = await getMonthlyReviewData(selected);
  const [year, number] = selected.split("-");
  return (
    <div>
      <ReviewHeader title={monthLabel} kind="Monthly Review" note="Beta"
        back={{ href: `/daily-review?year=${year}&month=${number}`, label: "Kalender" }}
        previous={{ href: `/monthly-review?month=${shiftMonth(selected, -1)}`, label: "Vorheriger Monat" }}
        next={selected < current ? { href: `/monthly-review?month=${shiftMonth(selected, 1)}`, label: "Nächster Monat" } : undefined} />
      {error || !data ? <p className="text-sm text-negative">{error ?? "Monthly Review konnte nicht geladen werden."}</p>
        : <MonthlyReviewForm key={selected} data={data} monthLabel={monthLabel} />}
    </div>
  );
}
