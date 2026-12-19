"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { updateMonthlyReviewFieldsAction } from "@/app/monthly-review/actions";
import { Chapter } from "@/components/review/chapter";
import { GradePicker } from "@/components/review/grade-picker";
import { GrowText } from "@/components/review/grow-text";
import { SectionNav } from "@/components/review/section-nav";
import type { MonthlyReviewData, MonthlyReviewFieldPatch } from "@/lib/data/monthly-review";
import { causeChoices, frequencyChoices, habitChoices, monthlyDemons, monthlyMarkdown, sizeChoices } from "@/lib/monthly-review";
import type { MonthlyTrade } from "@/lib/monthly-statistics";
import type { MonthlyClicks } from "@/lib/supabase/types";

type TextKey = "went_well" | "went_wrong" | "whats_next" | "best_common" | "worst_prevent" | "one_thing" | "grade_note" | "coach";
const r = (value: number | null) => value == null ? "—" : `${value > 0 ? "+" : ""}${value.toFixed(2).replace(".", ",")} R`;
const pct = (value: number | null) => value == null ? "—" : `${value > 0 ? "+" : ""}${value.toFixed(2).replace(".", ",")} %`;
const tone = (value: number | null) => value == null ? undefined : value >= 0 ? "text-positive" : "text-negative";
const dayText = (day: string) => `${day.slice(8)}.${day.slice(5, 7)}.`;

// Monthly Review beta. Numbers are automatic (edge components after Tom
// Dante, highlight reel after Lance Breitstein); Phil answers with clicks and
// at most a few short sentences. Autosave like the Daily and Weekly.
export function MonthlyReviewForm({ data, monthLabel }: { data: MonthlyReviewData; monthLabel: string }) {
  const { review, stats, weeks, demonWeeks } = data;
  const [clicks, setClicks] = useState<MonthlyClicks>(review.clicks ?? {});
  const [texts, setTexts] = useState<Record<TextKey, string>>(() => ({
    went_well: review.went_well ?? "", went_wrong: review.went_wrong ?? "", whats_next: review.whats_next ?? "",
    best_common: review.best_common ?? "", worst_prevent: review.worst_prevent ?? "", one_thing: review.one_thing ?? "",
    grade_note: review.grade_note ?? "", coach: review.coach ?? "",
  }));
  const [grade, setGrade] = useState(review.grade ?? "");
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [copied, setCopied] = useState(false);
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  useEffect(() => () => Object.values(timers.current).forEach(clearTimeout), []);

  const save = (patch: MonthlyReviewFieldPatch) => {
    setStatus("saving");
    void updateMonthlyReviewFieldsAction(review.id, patch).then((result) => setStatus(result.error ? "error" : "saved"));
  };
  const setText = (key: TextKey, value: string) => {
    setTexts((current) => ({ ...current, [key]: value }));
    clearTimeout(timers.current[key]);
    timers.current[key] = setTimeout(() => save({ [key]: value.trim() ? value : null }), 800);
  };
  const click = (group: "aces" | "size" | "cause" | "demons", key: string, value: string) => {
    const current = clicks[group] ?? {};
    const next = { ...clicks, [group]: { ...current, [key]: current[key] === value ? undefined : value } };
    setClicks(next);
    save({ clicks: next });
  };
  const clickOne = (key: "sit" | "strike" | "drawdown", value: string) => {
    const next = { ...clicks, [key]: clicks[key] === value ? undefined : value };
    setClicks(next);
    save({ clicks: next });
  };

  const demonsSet = monthlyDemons.filter((demon) => clicks.demons?.[demon.key]).length;
  const chapters = [
    { id: "m-numbers", label: "Zahlen", auto: true, done: true },
    { id: "m-reel", label: "Highlight Reel", done: stats.best.length === 0 || stats.best.every((trade) => clicks.aces?.[trade.id] && clicks.size?.[trade.id]) },
    { id: "m-costly", label: "Teuerste Trades", done: stats.worst.length === 0 || stats.worst.every((trade) => clicks.cause?.[trade.id]) },
    { id: "m-demons", label: "Demons", done: demonsSet === monthlyDemons.length },
    { id: "m-sit", label: "Sitzen & Zuschlagen", done: Boolean(clicks.sit && clicks.strike) },
    { id: "m-questions", label: "Drei Fragen", done: Boolean(texts.went_well.trim() && texts.went_wrong.trim() && texts.whats_next.trim()) },
    { id: "m-next", label: "Eine Sache", done: Boolean(texts.one_thing.trim()) },
    { id: "m-grade", label: "Monatsnote", done: Boolean(grade) },
    { id: "m-coach", label: "AI-Coaching-Fazit", optional: true, done: Boolean(texts.coach.trim()) },
  ];
  const chapter = (id: string, summary?: string) => {
    const index = chapters.findIndex((item) => item.id === id);
    const item = chapters[index];
    return { id, step: index + 1, done: item.done, auto: item.auto, optional: item.optional, summary,
      defaultOpen: item.optional ? false : item.auto || !item.done };
  };
  const markdown = () => monthlyMarkdown({
    monthLabel, clicks, stats, weeks, demonWeeks, dailyReviewed: data.dailyReviewed, dailySessions: data.dailySessions,
    review: { ...review, ...Object.fromEntries(Object.entries(texts).map(([key, value]) => [key, value || null])), grade: grade || null, clicks },
  });

  return (
    <div className="sand-review review-v2 monthly-review">
      <SectionNav label="Abschnitte im Monthly Review" chapters={chapters}
        right={<span className="review-save" data-state={status}>
          {status === "saving" ? "Speichert …" : status === "saved" ? "Gespeichert" : status === "error" ? "Speichern fehlgeschlagen" : "Automatische Speicherung"}
        </span>} />
      <p className="review-notice">Beta. Zahlen kommen automatisch aus den Importpaketen, du antwortest mit Klicks und höchstens ein paar Sätzen.
        {data.incomplete && " Einige Daten konnten nicht geladen werden, die Zahlen sind vorläufig."}</p>

      <Chapter title="Der Monat in Zahlen" {...chapter("m-numbers")}>
        <dl className="monthly-tiles">
          <div><dt>Monat</dt><dd className={tone(stats.monthPct)}>{pct(stats.monthPct)}</dd>
            <dd className="monthly-hint">{[stats.monthAsOf ? `bis ${stats.monthAsOf.slice(8, 10)}.${stats.monthAsOf.slice(5, 7)}.` : null,
              stats.nlvEnd ? `NLV ${stats.nlvEnd.toFixed(0)} USD` : "NLV-Schluss fehlt"].filter(Boolean).join(" · ")}</dd></div>
          <div><dt>Setup-R gesamt</dt><dd className={tone(stats.totalR)}>{r(stats.totalR)}</dd>
            <dd className="monthly-hint">{stats.trades} von {stats.closedTotal} geschlossenen Trades mit Initialstop</dd></div>
          <div><dt>Erwartungswert</dt><dd className={tone(stats.expectancy)}>{r(stats.expectancy)}</dd>
            <dd className="monthly-hint">Ø je Trade</dd></div>
        </dl>
        {stats.entries === 0 && stats.closedTotal === 0 ? <p className="monthly-hint">
          Für diesen Monat liegen keine Importpakete vor, deshalb fehlen die Edge-Zahlen. Die Klick-Kapitel funktionieren trotzdem.</p> : <>
          <h3 className="review-subhead">Die vier Teile der Edge</h3>
        <dl className="monthly-edge">
          <div><dt>Trefferquote</dt><dd>{stats.strikeRate == null ? "—" : `${Math.round(stats.strikeRate * 100)} %`}</dd></div>
          <div><dt>Payoff</dt><dd>{stats.payoff == null ? "—" : stats.payoff.toFixed(2).replace(".", ",")}</dd>
            <dd className="monthly-hint">Ø {r(stats.avgWin)} / {r(stats.avgLoss)}</dd></div>
          <div><dt>Frequenz</dt><dd>{stats.perSession == null ? "—" : stats.perSession.toFixed(1).replace(".", ",")}</dd>
            <dd className="monthly-hint">Einstiege je Session · {stats.tradedDays}/{stats.sessions} Tage aktiv</dd></div>
          <div><dt>Ausführung</dt><dd className={stats.beyondStop ? "text-negative" : undefined}>{stats.beyondStop} von {stats.losses}</dd>
            <dd className="monthly-hint">Verluste jenseits −1,25 R</dd>
            <dd className={`monthly-hint ${stats.slots.overPlan.length ? "text-negative" : ""}`}>{stats.slots.overPlan.length} Tag{stats.slots.overPlan.length === 1 ? "" : "e"} über Ticker-Plan · {stats.slots.overGuideline.length} über Richtzahl 3</dd></div>
        </dl>
        </>}
        <div className="monthly-weeks">
          {weeks.map((week) => <Link key={week.monday} href={`/weekly-review?week=${week.monday}`} className="review-pill" data-grade={week.grade || undefined}>
            KW {week.isoWeek} · {week.grade || "offen"}</Link>)}
          <span className="monthly-hint">Dailys {data.dailyReviewed}/{data.dailySessions} reviewt</span>
        </div>
      </Chapter>

      <Chapter title="Highlight Reel · die besten Trades" {...chapter("m-reel", stats.best.map((trade) => `${trade.ticker} ${r(trade.r)}`).join(" · "))}>
        <p className="text-sm text-muted-foreground">Die großen Gewinner machen den Monat. War es ein A+-Setup, und hattest du dann auch die Size dafür?</p>
        {stats.best.length ? stats.best.map((trade) => <TradeRow key={trade.id} trade={trade}>
          <ChipRow label="A+-Setup?" choices={[["ja", "Ja"], ["nein", "Nein"]]} value={clicks.aces?.[trade.id]} onPick={(value) => click("aces", trade.id, value)} />
          <ChipRow label="Size" choices={sizeChoices} value={clicks.size?.[trade.id]} onPick={(value) => click("size", trade.id, value)} />
        </TradeRow>) : <p className="text-sm text-muted-foreground">Keine Gewinner mit Initialstop in diesem Monat.</p>}
        {stats.best.length > 0 && <label className="monthly-field"><span className="review-field-label">Gemeinsamer Nenner (optional)</span>
          <GrowText value={texts.best_common} onChange={(event) => setText("best_common", event.target.value)} placeholder="Was hatten die besten Trades gemeinsam?" /></label>}
      </Chapter>

      <Chapter title="Teuerste Trades" {...chapter("m-costly", stats.worst.map((trade) => `${trade.ticker} ${r(trade.r)}`).join(" · "))}>
        <p className="text-sm text-muted-foreground">Ein Klick pro Trade: Was hat ihn so teuer gemacht?</p>
        {stats.worst.length ? stats.worst.map((trade) => <TradeRow key={trade.id} trade={trade}>
          <ChipRow label="Ursache" choices={causeChoices} value={clicks.cause?.[trade.id]} onPick={(value) => click("cause", trade.id, value)} />
        </TradeRow>) : <p className="text-sm text-muted-foreground">Keine Verlierer mit Initialstop in diesem Monat.</p>}
        {stats.worst.length > 0 && <label className="monthly-field"><span className="review-field-label">Was hätte den größten Verlust verhindert? (optional)</span>
          <GrowText value={texts.worst_prevent} onChange={(event) => setText("worst_prevent", event.target.value)} placeholder="Ein Satz" /></label>}
      </Chapter>

      <Chapter title="Demons des Monats" {...chapter("m-demons", `${demonsSet}/${monthlyDemons.length} eingeschätzt`)}>
        <p className="text-sm text-muted-foreground">Dieselben Demons wie im Weekly. Wie oft waren sie diesen Monat da?</p>
        <div className="monthly-demons">
          {monthlyDemons.map((demon) => <div key={demon.key} className="monthly-demon">
            <span>{demon.label}
              {(demonWeeks[demon.key] || (demon.key === "overtrading" && stats.slots.overPlan.length + stats.slots.overGuideline.length > 0)) && <small>
                {[demonWeeks[demon.key] ? `in ${demonWeeks[demon.key]} Weekly${demonWeeks[demon.key] > 1 ? "s" : ""} markiert` : "",
                  demon.key === "overtrading" && stats.slots.overPlan.length ? `${stats.slots.overPlan.length} Tag${stats.slots.overPlan.length > 1 ? "e" : ""} über Plan` : "",
                  demon.key === "overtrading" && stats.slots.overGuideline.length ? `${stats.slots.overGuideline.length} über Richtzahl 3` : ""].filter(Boolean).join(" · ")}
              </small>}</span>
            <Chips choices={frequencyChoices} value={clicks.demons?.[demon.key]} onPick={(value) => click("demons", demon.key, value)} label={demon.label} />
          </div>)}
        </div>
      </Chapter>

      <Chapter title="Sitzen und Zuschlagen" {...chapter("m-sit")}>
        <p className="text-sm text-muted-foreground">Auf den Händen sitzen, wenn es nicht hochwahrscheinlich ist. Zuschlagen ohne Zögern, wenn es das ist.</p>
        <ChipRow label="Bei schwachen Setups auf den Händen gesessen" choices={habitChoices} value={clicks.sit} onPick={(value) => clickOne("sit", value)} />
        <ChipRow label="Bei A+ ohne Zögern zugeschlagen" choices={habitChoices} value={clicks.strike} onPick={(value) => clickOne("strike", value)} />
      </Chapter>

      <Chapter title="Drei Fragen" {...chapter("m-questions")}>
        {weeks.some((week) => week.learned.trim()) && <details className="review-fold">
          <summary>Gelernt laut Weeklys</summary>
          <ul className="text-sm">{weeks.filter((week) => week.learned.trim()).map((week) =>
            <li key={week.monday}><strong>KW {week.isoWeek}:</strong> {week.learned}</li>)}</ul>
        </details>}
        {([["went_well", "Was lief gut?"], ["went_wrong", "Was lief nicht?"], ["whats_next", "Was kommt als Nächstes?"]] as const).map(([key, title]) =>
          <label key={key} className="monthly-field"><span className="review-field-label">{title}</span>
            <GrowText value={texts[key]} onChange={(event) => setText(key, event.target.value)} placeholder="Stichpunkte reichen" /></label>)}
      </Chapter>

      <Chapter title="Eine Sache für den nächsten Monat" {...chapter("m-next", texts.one_thing.slice(0, 100))}>
        <label className="monthly-field"><span className="review-field-label">Fokus oder Regel</span>
          <GrowText value={texts.one_thing} onChange={(event) => setText("one_thing", event.target.value)} placeholder="Genau eine Sache" /></label>
        <ChipRow label="Im Drawdown oder emotional beschlossen?" choices={[["nein", "Nein"], ["ja", "Ja"]]} value={clicks.drawdown} onPick={(value) => clickOne("drawdown", value)} />
        {clicks.drawdown === "ja" && <p className="review-notice">Laut Regelwerk keine Regeländerung im Drawdown: erst als Idee festhalten, dann mit Daten prüfen.</p>}
      </Chapter>

      <Chapter title="Monatsnote" {...chapter("m-grade", grade ? `Note ${grade}` : undefined)}>
        <div className="review-two-col">
          <div><span className="review-field-label">Note</span>
            <GradePicker label="Monatsnote" value={grade} onChange={(value) => { setGrade(value); save({ grade: value || null }); }} /></div>
          <label className="monthly-field"><span className="review-field-label">Begründung</span>
            <GrowText value={texts.grade_note} onChange={(event) => setText("grade_note", event.target.value)} placeholder="Ein Satz" /></label>
        </div>
      </Chapter>

      <Chapter title="AI-Coaching-Fazit" {...chapter("m-coach", texts.coach ? texts.coach.slice(0, 100) : "Optional · separates Coaching einfügen")}>
        <textarea value={texts.coach} onChange={(event) => setText("coach", event.target.value)} rows={5}
          placeholder="Coaching aus dem Chat einfügen (optional)" />
      </Chapter>

      <div className="review-export">
        {copied && <span className="text-xs text-positive">In Zwischenablage kopiert</span>}
        <button type="button" onClick={() => {
          const blob = new Blob([markdown()], { type: "text/markdown" });
          const url = URL.createObjectURL(blob);
          const link = document.createElement("a");
          link.href = url; link.download = `Monthly_Review_${data.month}.md`; link.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        }}>Markdown</button>
        <button type="button" onClick={() => void navigator.clipboard.writeText(markdown()).then(() => setCopied(true))}>Für Claude kopieren</button>
      </div>
    </div>
  );
}

function TradeRow({ trade, children }: { trade: MonthlyTrade; children: React.ReactNode }) {
  return (
    <div className="monthly-trade">
      <div className="monthly-trade-head">
        <strong>{trade.ticker}</strong>
        <span className={trade.r >= 0 ? "text-positive" : "text-negative"}>{r(trade.r)}</span>
        <small>{trade.direction} · {dayText(trade.opened)}–{dayText(trade.closed)}</small>
        <Link className="review-link" href={`/daily-review?date=${trade.opened}`}>Chart im Daily</Link>
      </div>
      <div className="monthly-trade-body">{children}</div>
    </div>
  );
}

function ChipRow({ label, choices, value, onPick }: {
  label: string; choices: readonly (readonly [string, string])[]; value?: string; onPick: (value: string) => void;
}) {
  return <div className="monthly-chiprow"><span>{label}</span><Chips label={label} choices={choices} value={value} onPick={onPick} /></div>;
}

function Chips({ label, choices, value, onPick }: {
  label: string; choices: readonly (readonly [string, string])[]; value?: string; onPick: (value: string) => void;
}) {
  return (
    <div className="review-why-chips" role="radiogroup" aria-label={label}>
      {choices.map(([key, text]) => <button key={key} type="button" role="radio" aria-checked={value === key} onClick={() => onPick(key)}>{text}</button>)}
    </div>
  );
}
