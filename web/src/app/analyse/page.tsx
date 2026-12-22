import Link from "next/link";
import { redirect } from "next/navigation";
import { CopyMarkdown } from "@/components/journal-analysis/copy-markdown";
import { PageHeader } from "@/components/layout/page-header";
import { buildAnalysisMarkdown, fillCells, fillHeaders, getJournalAnalysis } from "@/lib/data/journal-analysis";
import { getSupabaseAuthServerClient } from "@/lib/supabase/auth-server";
import { getCurrentTradeDateET, getTradingWeekBounds, isValidTradeDate, shiftTradeDate } from "@/lib/trade-date";

export const dynamic = "force-dynamic";
export const metadata = { title: "KI-Analysemodus · yolo-journal", robots: { index: false, follow: false } };

function validDate(date: unknown): date is string {
  return typeof date === "string" && isValidTradeDate(date) && shiftTradeDate(date, 0) === date;
}

export default async function AnalysisPage({ searchParams }: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const db = await getSupabaseAuthServerClient();
  const { data: { user }, error } = await db.auth.getUser();
  if (error || !user) redirect("/login");

  const today = getCurrentTradeDateET();
  const weekStart = getTradingWeekBounds(today).weekStart;
  const monthStart = today.slice(0, 7) + "-01";
  const query = await searchParams;
  const from = query.from ?? weekStart;
  const to = query.to ?? today;
  const issue = !validDate(from) || !validDate(to) || from > to || to > today
    ? "Wähle ein gültiges Start- und Enddatum bis heute."
    : to > shiftTradeDate(from, 365) ? "Wähle höchstens 366 Tage pro Ansicht." : null;
  const range = { from, to };
  const analysis = issue ? null : await getJournalAnalysis(db, range, today);
  const filterStyle = "mt-1 block w-full rounded-md border border-border bg-background px-3 py-2 text-sm";
  const buttonStyle = "rounded-md border border-border px-3 py-2 text-sm font-medium hover:bg-surface-hover";

  return (
    <div className="space-y-6">
      <PageHeader title="KI-Analysemodus" description="Daily Reviews und importierte IBKR-Fills im gewählten Zeitraum · Nur lesend" />
      <section aria-label="Zeitraum" className="space-y-4 rounded-lg border border-border bg-surface p-4">
        <div className="flex flex-wrap gap-2">
          <Link className={buttonStyle} href={`/analyse?from=${weekStart}&to=${today}`}>Aktuelle Woche</Link>
          <Link className={buttonStyle} href={`/analyse?from=${monthStart}&to=${today}`}>Aktueller Monat</Link>
        </div>
        <form action="/analyse" method="get" className="flex flex-wrap items-end gap-3" key={`${from}/${to}`}>
          <label className="text-sm font-medium">
            Von
            <input type="date" name="from" required max={today} defaultValue={validDate(from) ? from : weekStart} className={filterStyle} />
          </label>
          <label className="text-sm font-medium">
            Bis
            <input type="date" name="to" required max={today} defaultValue={validDate(to) ? to : today} className={filterStyle} />
          </label>
          <button type="submit" className="rounded-md bg-accent px-4 py-2 text-sm font-semibold text-accent-foreground">Zeitraum anzeigen</button>
        </form>
        {issue && <p role="alert" className="text-sm text-negative">{issue}</p>}
        {analysis && (
          <CopyMarkdown key={`copy-${from}/${to}`} markdown={buildAnalysisMarkdown(range, analysis)} />
        )}
      </section>

      {analysis && (
        <>
          <section aria-labelledby="analysis-fills" className="space-y-3 rounded-lg border border-border bg-surface p-4">
            <h2 id="analysis-fills" className="font-semibold">IBKR-Fills</h2>
            {analysis.error ? (
              <p className="text-sm text-negative">Das Importarchiv konnte nicht geladen werden.</p>
            ) : analysis.fills.length === 0 ? (
              <p className="text-sm text-muted-foreground">Keine importierten Fills im ausgewählten Zeitraum.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border text-muted-foreground">
                    <tr>{fillHeaders.map((label) => <th scope="col" key={label} className="whitespace-nowrap px-2 py-2 font-semibold">{label}</th>)}</tr>
                  </thead>
                  <tbody className="divide-y divide-border tabular-nums">
                    {analysis.fills.map((fill) => (
                      <tr key={fill.id}>{fillCells(fill).map((text, index) => <td key={fillHeaders[index]} className="whitespace-nowrap px-2 py-2">{text}</td>)}</tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <section aria-labelledby="analysis-journal" className="space-y-3">
            <h2 id="analysis-journal" className="font-semibold">Daily Reviews · {analysis.days.length}</h2>
            {analysis.incomplete && <p className="text-sm text-negative">Das Journal konnte für diesen Zeitraum nur teilweise geladen werden.</p>}
            {!analysis.incomplete && analysis.days.length === 0 && <p className="text-sm text-muted-foreground">Keine ausgefüllten Daily Reviews im Zeitraum.</p>}
            {analysis.days.map((day) => (
              <article key={day.date} className="space-y-3 rounded-lg border border-border bg-surface p-4">
                <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border pb-3">
                  <h3 className="font-semibold">{day.date}</h3>
                  <span className="text-sm text-muted-foreground">{day.status}</span>
                </header>
                {day.sections.map(([label, text], index) => (
                  <div key={index}>
                    <h4 className="mb-0.5 text-sm font-semibold">{label}</h4>
                    <p className="whitespace-pre-wrap break-words text-sm/6">{text}</p>
                  </div>
                ))}
              </article>
            ))}
          </section>
        </>
      )}
    </div>
  );
}
