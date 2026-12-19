import { DECEMBER_BROKER_SNAPSHOT, DECEMBER_PERFORMANCE_HEADERS, DECEMBER_PERFORMANCE_NOTE, DECEMBER_THIRD_WEEK, JUNE_FIRST_WEEK } from "@/lib/weekly-performance";
import type { WeeklyStatistics } from "@/lib/weekly-statistics";
import type { WeeklyReviewData } from "@/lib/data/weekly-review";
import { RiskBars } from "@/components/daily-review/risk-bars";
import { inPercent, inUsd, tone, visualWeeklyStart } from "@/lib/review-visuals";
import { weeklyPerformanceMetrics } from "@/lib/weekly-statistics";

const amount = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const signed = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero" });
const percent = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 1, style: "percent" });

export function WeeklyPerformance({ week, days, statistics }: {
  week: string;
  days: WeeklyReviewData["dailyPerformance"];
  statistics: WeeklyStatistics | null;
}) {
  if (week >= visualWeeklyStart) return <NewWeeklyPerformance week={week} days={days} statistics={statistics} />;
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

function NewWeeklyPerformance({ week, days, statistics }: {
  week: string; days: WeeklyReviewData["dailyPerformance"]; statistics: WeeklyStatistics | null;
}) {
  const m = weeklyPerformanceMetrics(week, statistics, days);
  const range = Math.max(1, ...m.breakdown.map((row) => Math.abs(row.fresh ?? 0) + Math.abs(row.carried ?? 0)));
  return <div className="space-y-4">
    <dl className="review-kpi-grid weekly-headlines">
      {[
        ["Woche · Anfangs-Equity", inPercent(m.weekPct), m.weekPct, m.navHint],
        ["Geschlossene Trades · Setup-R", m.setupR == null ? "—" : `${signed.format(m.setupR)} R`, m.setupR, `${m.setupRCoverage}/${m.closedInWeek} mit Setup-R · inkl. Vorwochenbestand`],
        ["Profit Factor", m.profitFactor == null ? "—" : amount.format(m.profitFactor), null, "Realisierte Gewinne ÷ Verluste"],
        ["Winrate", m.winrate == null ? "—" : percent.format(m.winrate), null, `${m.won} Wins · ${m.lost} Losses · ${m.flat} Breakeven`],
      ].map(([label, value, valueTone, hint]) => <div key={String(label)} className="review-kpi">
        <dt className="review-eyebrow">{label}</dt>
        <dd className={`review-kpi-number ${tone(typeof valueTone === "number" ? valueTone : null)}`}>{value}</dd>
        <dd className="text-xs text-muted-foreground">{hint}</dd>
      </div>)}
    </dl>
    <p className="review-performance-foot">
      Realisiert <strong className={tone(m.realized)}>{inUsd(m.realized)}</strong> · Gewinne {inUsd(m.gains)} · Verluste {inUsd(m.losses)}
      {" · "}Offen seit Entry {inUsd(m.floating)} · {statistics?.entries.length ?? "—"} Einstiege · {statistics?.counts.open ?? "—"} offen
      {" · "}Schluss-NLV {m.curve.at(-1)?.value && m.dollars ? amount.format(m.curve.at(-1)!.value) + " USD" : "—"}
    </p>
    {m.curve.length >= 2 && <WeeklyEquity points={m.curve} dollars={m.dollars} percentageAxis />}
    {m.closedRisk.length > 0 && <details className="review-kpi">
      <summary>Initialstops und Setup-R · {m.setupRCoverage}/{m.closedInWeek} belegt</summary>
      <p className="text-sm text-muted-foreground">Setup-R je geschlossenem Einstieg, inklusive Gebühren und aller zugehörigen Teilverkäufe.</p>
      <PerformanceTable heads={["Ticker", "Entry (ET)", "Close (ET)", "Initialstop", "Initialrisiko", "Netto", "Setup-R"]}
        rows={m.closedRisk.map((row) => [row.ticker, row.opened, row.closed, row.stop == null ? "offen" : amount.format(row.stop) + " USD",
          row.risk == null ? "—" : amount.format(row.risk) + " USD", inUsd(row.net), row.r == null ? "—" : signed.format(row.r) + " R"])}
        rowKeys={m.closedRisk.map((row) => row.id)} />
    </details>}
    {statistics?.entries.length ? <div className="review-kpi">
      <h3>Traktion der Woche</h3>
      <RiskBars entries={statistics.entries.map((entry) => ({
        key: entry.id, label: entry.ticker, day: entry.time.slice(0, 10),
        sublabel: `${entry.direction} · ${entry.time.slice(5, 10)}`, value: entry.r, open: entry.open,
      }))} />
    </div> : null}
    <div className="review-kpi">
      <h3>Realisierungen pro Handelstag</h3>
      <p className="text-xs text-muted-foreground">Diese Woche eröffnet · <strong>Vorwochenbestand</strong></p>
      <div className="review-week-breakdown">
        {m.breakdown.map((row) => <div key={row.day}>
          <strong>{row.day.slice(8)}.{row.day.slice(5, 7)}.</strong>
          <div className="review-zero-bar" aria-hidden="true">
            {([row.fresh, row.carried] as const).map((value, i) => value != null && value !== 0 &&
              <i key={i} data-negative={value < 0} style={{
                width: `${Math.abs(value) / range * 48}%`, opacity: i === 1 ? 0.60 : 1,
                transform: i === 1 && row.fresh != null && Math.sign(row.fresh) === Math.sign(value)
                  ? `translateX(${row.fresh / Math.abs(value) * 100}%)` : undefined,
              }} />)}
          </div>
          <span className={tone(row.net)}>{inUsd(row.net)}</span>
          <small>{row.drivers.join(" · ") || "—"}</small>
        </div>)}
      </div>
      <details><summary>Tagestabelle anzeigen</summary>
        <PerformanceTable heads={["Tag", "Realisiert", "Diese Woche eröffnet", "Vorwochenbestand", "Treiber"]}
          rows={m.breakdown.map((row) => [row.day, inUsd(row.net), inUsd(row.fresh), inUsd(row.carried), row.drivers.join(" · ")])} />
      </details>
    </div>
    {m.importedDays < 5 && <p className="review-performance-foot">IBKR-Import für {m.importedDays}/5 Handelstage. Fehlende Daten bleiben offen.</p>}
  </div>;
}

function WeeklyEquity({ points, dollars, percentageAxis = false }: { points: { day: string; value: number }[]; dollars: boolean; percentageAxis?: boolean }) {
  const first = points[0].value;
  const last = points.at(-1)!.value;
  const low = Math.min(...points.map(({ value }) => value));
  const high = Math.max(...points.map(({ value }) => value));
  const spread = high - low || 1;
  const end = percentageAxis ? 688 : 724;
  const coords = points.map(({ value }, i) => [64 + i * (end - 64) / (points.length - 1), 134 - (value - low) * 96 / spread]);
  return (
    <section className="rounded-lg border-2 border-foreground/20 bg-background p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-bold">Equity der Woche · {dollars ? "NLV in USD" : "IBKR-TWR-Index"}</h3>
        <span className="text-sm tabular-nums">{dollars ? `${signed.format(last - first)} USD` : percent.format(last / first - 1)}</span>
      </div>
      <svg viewBox="0 0 760 170" role="img" aria-label="Equity der Woche nach Datum" className="mt-2 block w-full text-foreground">
        {[38, 86, 134].map((y) => <line key={y} x1={64} x2={end} y1={y} y2={y} stroke="var(--border)" />)}
        {[high, (high + low) / 2, low].map((v, i) => <text key={i} x={59} y={42 + i * 48} textAnchor="end" fill="currentColor" fontSize="11">{amount.format(v)}</text>)}
        {percentageAxis && [high, (high + low) / 2, low].map((v, i) => <text key={i} x={end + 8} y={42 + i * 48} fill="currentColor" fontSize="11">{inPercent((v / first - 1) * 100)}</text>)}
        <polyline points={coords.map(([x, y]) => `${x},${y}`).join(" ")} fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinejoin="round" />
        {points.map(({ day, value }, i) => <g key={day}>
          <circle cx={coords[i][0]} cy={coords[i][1]} r="4" fill="var(--accent)"><title>{`${day} · ${amount.format(value)}`}</title></circle>
          <text x={coords[i][0]} y="157" fill="currentColor" fontSize="11" textAnchor="middle">{day.slice(8)}.{day.slice(5, 7)}.</text>
        </g>)}
      </svg>
    </section>
  );
}

function PerformanceTable({ heads, rows, rowKeys }: { heads: string[]; rows: string[][]; rowKeys?: string[] }) {
  return <div className="overflow-x-auto rounded-md border-2 border-foreground/30">
    <table className="w-full border-collapse text-left text-sm">
      <thead className="bg-surface-hover"><tr>{heads.map((head) => <th key={head} scope="col" className="px-3 py-2 font-bold">{head}</th>)}</tr></thead>
      <tbody>{rows.map(([label, ...cells], rowIndex) => (
        <tr key={rowKeys?.[rowIndex] ?? label} className={`border-t border-border ${label === "Woche" ? "bg-surface-hover font-bold" : ""}`}>
          <th scope="row" className="px-3 py-2 font-semibold">{label}</th>
          {cells.map((cell, index) => <td key={index} className="px-3 py-2">{cell}</td>)}
        </tr>
      ))}</tbody>
    </table>
  </div>;
}
