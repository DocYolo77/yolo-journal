import { dailyFocusMarkdown, readDailyFocus } from "@/lib/daily-report-card";
import {extras} from "@/lib/review-engine";
import { closingLabels } from "@/lib/review-visuals";
import { watchlistLines } from "@/lib/watchlist-side";
/* eslint-disable jsx-a11y/alt-text -- @react-pdf/renderer's Image is a
   PDF-native primitive, not an HTML <img>; it has no `alt` prop and
   eslint-plugin-jsx-a11y can't tell the two apart. */
import { Document, Page, View, Text, Image, StyleSheet } from "@react-pdf/renderer";
import type { DailyReviewData } from "@/lib/data/daily-review";
import type { ShadowlistEntry } from "@/lib/data/shadowlist";
import { GUARDRAIL_STATUS_LABELS, TRADES_FREITEXT_CUTOVER_DATE, guardrailRest, guardrailTitle } from "@/lib/validation/daily-review";

// §5.1 — "Archivformat, unverändert im Charakter zu bisher." Same
// @react-pdf/renderer approach as the Weekly Report PDF
// (lib/reports/weekly-pdf-document.tsx): deterministic rendering, no
// LLM, no headless browser. Unlike the pre-v2 Daily Report this has no
// separate finalized-snapshot table behind it — the Daily Review is
// always editable, and "Das PDF ist der Snapshot" (§1.4): every export
// reflects the live data at export time.

const styles = StyleSheet.create({
  page: { padding: 28, fontSize: 9, fontFamily: "Helvetica", backgroundColor: "#0a0a0c", color: "#f4f4f5" },
  h1: { fontSize: 16, marginBottom: 2 },
  meta: { fontSize: 8, color: "#9a9aa4", marginBottom: 14 },
  section: { marginBottom: 10, padding: 8, borderWidth: 1, borderColor: "#232328", borderRadius: 4 },
  sectionTitle: { fontSize: 10, marginBottom: 6 },
  row: { flexDirection: "row", justifyContent: "space-between", marginBottom: 2 },
  label: { color: "#9a9aa4" },
  value: { color: "#f4f4f5" },
  paragraph: { color: "#f4f4f5", marginTop: 2, marginBottom: 4, lineHeight: 1.4 },
  chartImage: { width: "100%", marginTop: 6, marginBottom: 6 },
  tableHeader: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: "#232328", paddingBottom: 3, marginBottom: 3 },
  tableRow: { flexDirection: "row", paddingVertical: 2 },
  cell: { flex: 1, color: "#f4f4f5" },
  cellLabel: { flex: 1, color: "#9a9aa4" },
  tradeCard: { marginBottom: 8, padding: 6, borderWidth: 1, borderColor: "#232328", borderRadius: 3 },
  tradeTicker: { fontSize: 10, marginBottom: 3 },
});

const NA = "n/v";

function fmt(value: number | null, digits = 2): string {
  return value == null ? "–" : value.toLocaleString("de-DE", { maximumFractionDigits: digits });
}

function pct(value: number | null): string {
  return value == null ? NA : `${fmt(value, 1)}%`;
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{value}</Text>
    </View>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

function formatGermanDate(isoDate: string): string {
  const [year, month, day] = isoDate.split("-");
  return `${day}.${month}.${year}`;
}

export function DailyReviewPdfDocument({
  data,
  shadowlist,
  chartImages,activity=[],
}: {
  data: DailyReviewData;
  shadowlist: ShadowlistEntry[];
  activity?:string[];chartImages: { ticker: string; dataUri: string }[];
}) {
  const { review, watchlist, trades, guardrails } = data;
  const overview = readDailyFocus(review.post_session_review).note;
  const focus = dailyFocusMarkdown(review.post_session_review);
  const closing = closingLabels(review.trade_date);
  const rest = guardrailRest(review.trade_date, guardrails.map((g) => g.status), Boolean(review.self_grade));

  return (
    <Document>
      <Page size="A4" style={styles.page}>
        <Text style={styles.h1}>Daily Review — {formatGermanDate(review.trade_date)}</Text>
        <Text style={styles.meta}>Erzeugt am {new Date().toLocaleString("de-DE")}</Text>

        <Section title="Risk Assessment">
          {review.risk_pct != null ? <DetailRow label="Max. Risiko je Trade (%)" value={fmt(review.risk_pct)} /> : null}
          {review.r_value_usd != null ? <DetailRow label="1% in USD" value={fmt(review.r_value_usd)} /> : null}
          {review.nlv_close != null ? <DetailRow label="NLV Close" value={fmt(review.nlv_close)} /> : null}
          {review.traction_recent_trades ? <Text style={styles.paragraph}>Traktion (3/6/12 Trades): {review.traction_recent_trades}</Text> : null}
          {watchlistLines(watchlist).map(([label, text]) => <DetailRow key={label} label={label} value={text} />)}
        </Section>

        {review.session_plan || review.opportunity_spike ? (
          <Section title="Plan, Gedankengänge & Marktumgebung">
            {review.session_plan ? <Text style={styles.paragraph}>{review.session_plan}</Text> : null}
            {review.opportunity_spike ? <DetailRow label="Opportunity Spike" value={review.opportunity_spike} /> : null}
          </Section>
        ) : null}

        {review.personal_state || review.focus_level != null ? (
          <Section title="Persönliche Lage / Mentales">
            {review.personal_state ? <Text style={styles.paragraph}>{review.personal_state}</Text> : null}
            {review.focus_level != null ? <DetailRow label="Fokus" value={`${fmt(review.focus_level, 1)}/5`} /> : null}
          </Section>
        ) : null}

        {review.trade_date >= TRADES_FREITEXT_CUTOVER_DATE ? (
          review.trades_notes ? (
            <Section title="Trades">
              <Text style={styles.paragraph}>{review.trades_notes}</Text>
            </Section>
          ) : null
        ) : trades.filter((t) => t.ticker.trim() !== "").length > 0 ? (
          <Section title="Trades">
            {trades
              .filter((t) => t.ticker.trim() !== "")
              .map((t) => (
                <View key={t.id} style={styles.tradeCard}>
                  <Text style={styles.tradeTicker}>{t.ticker}</Text>
                  {t.setup_taktik_stop ? (
                    <Text style={styles.paragraph}>Setup / Taktik / Stop Placement: {t.setup_taktik_stop}</Text>
                  ) : (
                    <>
                      {t.setup ? <Text style={styles.paragraph}>Setup: {t.setup}</Text> : null}
                      {t.trigger_tactic ? <Text style={styles.paragraph}>Taktik: {t.trigger_tactic}</Text> : null}
                      {t.stop_logic ? <Text style={styles.paragraph}>Stop Placement: {t.stop_logic}</Text> : null}
                    </>
                  )}
                  {t.weitere_these ? <Text style={styles.paragraph}>Weitere These: {t.weitere_these}</Text> : null}
                  {t.what_happened ? <Text style={styles.paragraph}>D0 - Verlauf: {t.what_happened}</Text> : null}
                </View>
              ))}
          </Section>
        ) : null}

        {review.portfolio_management ? (
          <Section title="Portfolio Management">
            <Text style={styles.paragraph}>{review.portfolio_management}</Text>
          </Section>
        ) : null}

        {shadowlist.length > 0 ? (
          <Section title="Shadowlist">
            <View style={styles.tableHeader}>
              <Text style={styles.cellLabel}>Ticker</Text>
              <Text style={styles.cellLabel}>Close</Text>
              <Text style={styles.cellLabel}>Tag</Text>
              <Text style={styles.cellLabel}>5 Tage</Text>
              <Text style={styles.cellLabel}>Genommen</Text>
            </View>
            {shadowlist.map((entry) => (
              <View key={entry.id} style={styles.tableRow}>
                <Text style={styles.cell}>{entry.ticker}</Text>
                <Text style={styles.cell}>{fmt(entry.close)}</Text>
                <Text style={styles.cell}>{pct(entry.dayMovePct)}</Text>
                <Text style={styles.cell}>{pct(entry.fiveDayMovePct)}</Text>
                <Text style={styles.cell}>{entry.taken ? "Ja" : "Nein"}</Text>
              </View>
            ))}
          </Section>
        ) : null}
      </Page>

      {chartImages.length > 0 ? (
        <Page size="A4" style={styles.page}>
          <Section title="Charts">
            {chartImages.map((c) => (
              <View key={c.ticker}>
                <Text style={styles.label}>{c.ticker}</Text>
                <Image src={c.dataUri} style={styles.chartImage} />
              </View>
            ))}
          </Section>
        </Page>
      ) : null}

      <Page size="A4" style={styles.page}>
        <Section title="IBKR">{activity.map((line,i)=><Text key={i} style={styles.paragraph}>{line}</Text>)}</Section>
        {extras(review).map(([label,value],i)=><Section key={i} title={label}><Text style={styles.paragraph}>{value}</Text></Section>)}
        {focus ? <Section title="Fokus"><Text style={styles.paragraph}>{focus}</Text></Section> : null}
        {overview || review.what_went_well || review.what_went_wrong || review.what_to_improve || review.what_to_repeat || review.self_grade ? (
          <Section title="Fazit">
            {overview ? <Text style={styles.paragraph}>{overview}</Text> : null}
            {review.what_went_well ? <Text style={styles.paragraph}>{closing.learned}: {review.what_went_well}</Text> : null}
            {review.what_went_wrong ? <Text style={styles.paragraph}>Nicht gut: {review.what_went_wrong}</Text> : null}
            {review.what_to_improve ? <Text style={styles.paragraph}>{closing.change}: {review.what_to_improve}</Text> : null}
            {review.what_to_repeat ? <Text style={styles.paragraph}>{closing.repeat}: {review.what_to_repeat}</Text> : null}
            {review.self_grade ? <DetailRow label="Self Grade" value={review.self_grade} /> : null}
          </Section>
        ) : null}

        {guardrails.length > 0 || review.guardrails_note || rest ? (
          <Section title="Guardrails">
            {guardrails.map((g) => {
              const label = guardrailTitle(g.guardrail_key, review.trade_date);
              return (
                <DetailRow
                  key={g.id}
                  label={label}
                  value={`${GUARDRAIL_STATUS_LABELS[g.status]}${g.note ? ` — ${g.note}` : ""}`}
                />
              );
            })}
            {rest ? <Text style={styles.paragraph}>{rest}</Text> : null}
            {review.guardrails_note ? <Text style={styles.paragraph}>{review.guardrails_note}</Text> : null}
          </Section>
        ) : null}
      </Page>
    </Document>
  );
}
