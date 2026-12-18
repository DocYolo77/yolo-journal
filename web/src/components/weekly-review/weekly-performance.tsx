import { DECEMBER_BROKER_SNAPSHOT, DECEMBER_PERFORMANCE_HEADERS, DECEMBER_PERFORMANCE_NOTE, DECEMBER_THIRD_WEEK, JUNE_FIRST_WEEK } from "@/lib/weekly-performance";
import type { WeeklyStatistics } from "@/lib/weekly-statistics";
import type { WeeklyReviewData } from "@/lib/data/weekly-review";

const amount = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const signed = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero" });
const percent = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 1, style: "percent" });

export function WeeklyPerformance({ week, days, statistics }: {
  week: string;
  days: WeeklyReviewData["dailyPerformance"];
  statistics: WeeklyStatistics | null;
}) {
  const snapshot = week === "2026-12-14" ? DECEMBER_BROKER_SNAPSHOT : undefined;
  const stats = statistics?.days ? statistics : null;
  const balance = snapshot?.cashBalance ?? stats?.realized ?? null;
  const winners = snapshot?.gains ?? stats?.winners ?? null;
  const losers = snapshot?.losses ?? stats?.losers ?? null;
  const unrealized = snapshot?.unrealized ?? null;
  const closeNav = snapshot?.equity.at(-1)?.value ?? days.findLast(({ nlv }) => nlv != null)?.nlv;
  const curve = snapshot?.equity ?? stats?.curve ?? days.flatMap(({ day, nlv }) => nlv == null ? [] : [{ day, value: nlv }]);
  const references = Array.from(new Set(days.flatMap(({ portfolioR }) => portfolioR && portfolioR > 0 ? [portfolioR] : [])));
  const portfolioR = snapshot?.portfolioR ?? (references.length === 1 ? references[0] : null);
  const cards: { label: string; value: string; hint?: string; tone?: number | null }[] = [
    { label: "Einstiege der Woche", value: stats ? String(stats.entries.length) : "—",
      hint: stats ? `${stats.closed} geschlossen · ${stats.counts.open} offen` : undefined },
    { label: "Winrate", value: stats?.closed ? percent.format(stats.counts.won / stats.closed) : "—",
      hint: stats ? `${stats.counts.won} Gewinner · ${stats.counts.lost} Verlierer · ${stats.counts.flat} BE` : undefined },
    { label: "Realisiert netto", value: balance == null ? "—" : `${signed.format(balance)} USD`, tone: balance,
      hint: portfolioR && balance !== null ? `${signed.format(balance / portfolioR)} Portfolio-R · Referenz ${amount.format(portfolioR)} USD je R` : undefined },
    { label: "Offenes Ergebnis", value: unrealized == null ? "—" : `${signed.format(unrealized)} USD`, tone: unrealized,
      hint: snapshot ? "IBKR-Positionssnapshot · vorläufig" : "Nur mit Positionsbewertung" },
    { label: "Realisierte Gewinne", value: winners == null ? "—" : `${signed.format(winners)} USD`, tone: winners,
      hint: "Summe positiver realisierter Ausführungen" },
    { label: "Realisierte Verluste", value: losers == null ? "—" : `${signed.format(losers)} USD`, tone: losers,
      hint: "Summe negativer realisierter Ausführungen" },
    { label: "Profit Factor", value: winners != null && losers != null && losers < 0 ? amount.format(winners / -losers) : "—",
      hint: "Positive durch absolute negative Realisierungen" },
    { label: "Kontowert zum Schluss", value: closeNav == null ? "—" : `${amount.format(closeNav)} USD`,
      hint: snapshot ? "Letzter bestätigter Schlussstand · 17.12." : undefined },
    { label: "Orders und Ausführungen", value: snapshot ? `${snapshot.orders} / ${snapshot.fills}` : stats ? `${stats.orders} / ${stats.fills}` : "—",
      hint: "Teilfills bleiben Ausführungen, keine neuen Einstiege" },
  ];
  const statsBlock = statistics || snapshot ? (
    <div className="space-y-4">
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map(({ label, value, hint, tone }) => (
          <div key={label} className="rounded-lg border border-border bg-background px-4 py-3">
            <dt className="text-xs font-semibold text-muted-foreground">{label}</dt>
            <dd className={`mt-1 text-xl font-bold tabular-nums ${tone && tone > 0 ? "text-positive" : tone && tone < 0 ? "text-negative" : ""}`}>{value}</dd>
            {hint && <dd className="mt-1 text-xs text-muted-foreground">{hint}</dd>}
          </div>
        ))}
      </dl>
      {curve.length >= 2 && <WeeklyEquity points={curve} dollars={Boolean(snapshot) || !stats?.curve.length} />}
      {stats?.entries.length ? (
        <section className="rounded-lg border-2 border-foreground/20 bg-background p-4">
          <h3 className="font-bold">Traktion der Woche</h3>
          <ul className="mt-3 flex flex-wrap gap-2">
            {stats.entries.map(({ id, ticker, time, direction, status }) => (
              <li key={id} title={`${time} ET`} className={`rounded-full border px-3 py-1 text-xs font-medium ${{
                Gewinn: "border-positive/40 bg-positive/10 text-positive",
                Teilgewinn: "border-positive/40 bg-positive/10 text-positive",
                Verlust: "border-negative/40 bg-negative/10 text-negative",
                BE: "border-accent/40 bg-accent/10 text-accent",
                Offen: "border-border bg-surface-hover text-muted-foreground",
              }[status] ?? ""}`}>{ticker} · {direction} · {status}</li>
            ))}
          </ul>
        </section>
      ) : <p className="text-sm text-muted-foreground">Für die Traktion sind noch keine auswertbaren Fills importiert.</p>}
      {stats && (stats.days < 5 || stats.incomplete) && <p className="text-xs text-muted-foreground">Die Traktion basiert auf {stats.days} importierten Tagesständen. Fehlende Handelstage oder Einstiege können die Abdeckung begrenzen.</p>}
      {stats?.closed ? <p className="text-xs text-muted-foreground">Die Winrate zählt profitable Einstiege unter allen vollständig geschlossenen Einstiegen dieser Woche, einschließlich Breakeven im Nenner. Teilgewinn bei offenem Rest zählt bei der Traktion, der Einstieg bleibt für die Winrate offen.</p> : null}
    </div>
  ) : null;
  if (week === "2026-12-14") {
    return <div className="space-y-4">
      {statsBlock}
      <PerformanceTable heads={DECEMBER_PERFORMANCE_HEADERS} rows={DECEMBER_THIRD_WEEK.days} />
      <p className="text-sm text-muted-foreground">IBKR · {DECEMBER_THIRD_WEEK.asOf}. {DECEMBER_PERFORMANCE_NOTE}</p>
    </div>;
  }
  const historical = week === "2026-06-01";
  const heads = historical ? ["Tag", "IBKR USD", "Deine Daily-Review-Angabe", "Kern-Treiber"] : ["Tag", "NLV zum Close (USD)", "Tagesnote"];
  const rows = historical ? JUNE_FIRST_WEEK.days : days.map(({ day, nlv, grade }) => [
    day, nlv == null ? "—" : new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2 }).format(nlv), grade ?? "—",
  ]);
  return (
    <div className="space-y-4">
      {statsBlock}
      {rows.length ? <PerformanceTable heads={heads} rows={rows} /> : <p className="text-sm text-muted-foreground">Für diese Woche sind noch keine Kennzahlen aus den Daily Reviews verfügbar.</p>}
      {historical && <>
        <PerformanceTable heads={["Metrik", "Wert", "Bemerkung"]} rows={JUNE_FIRST_WEEK.metrics} />
        <p className="text-sm text-muted-foreground">Am 05.06. weichen IBKR-Tageswert und Daily-Review-Angabe voneinander ab. Beide Werte sind wie geliefert aufgeführt.</p>
      </>}
    </div>
  );
}

function WeeklyEquity({ points, dollars }: { points: { day: string; value: number }[]; dollars: boolean }) {
  const first = points[0].value;
  const last = points.at(-1)!.value;
  const low = Math.min(...points.map(({ value }) => value));
  const high = Math.max(...points.map(({ value }) => value));
  const spread = high - low || 1;
  const coords = points.map(({ value }, i) => [64 + i * 660 / (points.length - 1), 134 - (value - low) * 96 / spread]);
  return (
    <section className="rounded-lg border-2 border-foreground/20 bg-background p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-bold">Equity der Woche · {dollars ? "NLV in USD" : "IBKR-TWR-Index"}</h3>
        <span className="text-sm tabular-nums">{dollars ? `${signed.format(last - first)} USD` : percent.format(last / first - 1)}</span>
      </div>
      <svg viewBox="0 0 760 170" role="img" aria-label="Equity der Woche nach Datum" className="mt-2 block w-full text-foreground">
        {[38, 86, 134].map((y) => <line key={y} x1={64} x2={724} y1={y} y2={y} stroke="var(--border)" />)}
        {[high, (high + low) / 2, low].map((v, i) => <text key={i} x={59} y={42 + i * 48} textAnchor="end" fill="currentColor" fontSize="11">{amount.format(v)}</text>)}
        <polyline points={coords.map(([x, y]) => `${x},${y}`).join(" ")} fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinejoin="round" />
        {points.map(({ day, value }, i) => <g key={day}>
          <circle cx={coords[i][0]} cy={coords[i][1]} r="4" fill="var(--accent)"><title>{day} · {amount.format(value)}</title></circle>
          <text x={coords[i][0]} y="157" fill="currentColor" fontSize="11" textAnchor="middle">{day.slice(8)}.{day.slice(5, 7)}.</text>
        </g>)}
      </svg>
    </section>
  );
}

function PerformanceTable({ heads, rows }: { heads: string[]; rows: string[][] }) {
  return <div className="overflow-x-auto rounded-md border-2 border-foreground/30">
    <table className="w-full border-collapse text-left text-sm">
      <thead className="bg-surface-hover"><tr>{heads.map((head) => <th key={head} scope="col" className="px-3 py-2 font-bold">{head}</th>)}</tr></thead>
      <tbody>{rows.map(([label, ...cells]) => (
        <tr key={label} className={`border-t border-border ${label === "Woche" ? "bg-surface-hover font-bold" : ""}`}>
          <th scope="row" className="px-3 py-2 font-semibold">{label}</th>
          {cells.map((cell, index) => <td key={index} className="px-3 py-2">{cell}</td>)}
        </tr>
      ))}</tbody>
    </table>
  </div>;
}
