import { useEffect, useMemo, useState } from "react";
import { useWidth } from "@/components/review/use-width";
import type { Pack } from "@/lib/review-package";
import { berlinTime, dailySessionDate, eastern, type Snapshot } from "@/lib/review-engine";
import type { MassiveAggBar as Bar } from "@/lib/market-data/massive-client";
import { weeklyExitLabel } from "@/lib/weekly-execution";
import { RVOL_HIGH, rvolSeries, rvolText } from "@/lib/rvol";

function isRegular(stamp: string | number) {
  const time = eastern(stamp).slice(11, 16);
  return time >= "09:30" && time < "16:00";
}

export function Replay({
  day,
  symbol,
  events,
  chart,
  initialDaily = false,
  fixedTimeframe = initialDaily,
  entryStamp,
  cleanMarks = false,
  compact = false,
  through,
}: {
  initialDaily?: boolean;
  fixedTimeframe?: boolean;
  entryStamp?: string;
  cleanMarks?: boolean;
  /** Inside a card that already names the ticker and lists the fills. */
  compact?: boolean;
  /** Set later, the chart moves on to this moment (the last exit) by itself. */
  through?: string;
  chart?: Pack["charts"][string];
  day: string;
  symbol: string;
  events: Snapshot["events"];
}) {
  const [daily, setDaily] = useState(initialDaily);
  // The chart is drawn in real pixels of its container (one unit = one pixel),
  // so labels keep their size on every screen and nothing scrolls sideways.
  const [measure, size] = useWidth(1160, 300);
  const [extended, setExtended] = useState(() =>
    events.some((event) => !isRegular(event.stamp)) || (entryStamp !== undefined && !isRegular(entryStamp)),
  );
  const regular = useMemo(() => chart?.m5.filter((bar) => isRegular(bar.t)), [chart]);
  const intraday = extended || !regular?.length ? chart?.m5 : regular;
  const rows = daily ? chart?.daily : intraday;
  // With an entry, both timeframes open "at the time of the entry": the daily
  // chart up to the entry session, m5 a little past the entry bar.
  const startAt = (isDaily: boolean) => {
    if (isDaily) {
      const entryDay = entryStamp ? eastern(entryStamp).slice(0, 10) : null;
      const index = entryDay ? chart?.daily.findIndex((bar) => dailySessionDate(bar.t) === entryDay) ?? -1 : -1;
      return index < 0 ? chart?.daily.length ?? 0 : index + 1;
    }
    const time = entryStamp ? Date.parse(entryStamp) : NaN;
    const index = intraday?.findIndex((bar) => time >= bar.t && time < bar.t + 300000) ?? -1;
    return index < 0 || events.length > 1 ? intraday?.length ?? 0 : Math.min(intraday!.length, index + 13);
  };
  const [position, seek] = useState<number | undefined>(() => chart ? startAt(initialDaily) : undefined),
    [zoom, setZoom] = useState(initialDaily && entryStamp ? 60 : entryStamp ? events.length === 1 ? 35 : chart?.m5.length || 120 : 80),
    [play, run] = useState(false);
  // Exits uncovered: walk both timeframes on to the exit, keep the chosen one.
  const [seenThrough, setSeenThrough] = useState(through);
  if (through !== seenThrough) {
    setSeenThrough(through);
    if (through && rows) {
      const time = Date.parse(through);
      const index = daily ? rows.findIndex((bar) => dailySessionDate(bar.t) === eastern(through).slice(0, 10))
        : rows.findIndex((bar) => time >= bar.t && time < bar.t + 300000);
      seek(index < 0 ? rows.length : Math.min(rows.length, index + 1));
      if (!daily) setZoom(rows.length);
    }
  }
  const cursor = Math.min(position ?? rows?.length ?? 0, rows?.length ?? 0);
  useEffect(() => {
    if (!play || !rows) return;
    const timer = setInterval(() => {
      if (cursor >= rows.length) run(false);
      else seek(cursor + 1);
    }, 380);
    return () => clearInterval(timer);
  }, [cursor, play, rows]);
  const frame = (v: boolean) => {
    if (v !== daily) {
      seek(entryStamp ? startAt(v) : (v ? chart?.daily : intraday)?.length ?? 0);
      if (entryStamp) setZoom(v ? 60 : events.length === 1 ? 35 : chart?.m5.length || 120);
      run(false);
      setDaily(v);
    }
  };
  const data = indicators(rows || [], cursor, daily, zoom);
  // Daily RVOL per bar (50-session lookback); elevated volume gets colour.
  const rvolByTime = useMemo(() => {
    const bars = chart?.daily ?? [];
    const series = rvolSeries(bars);
    return new Map(bars.map((bar, i) => [bar.t, series[i]]));
  }, [chart]);
  const marks = events.flatMap((e, index) => {
    const t = Date.parse(e.stamp);
    const i = data.findIndex((b) =>
      daily ? b.label === eastern(e.stamp).slice(0, 10) : t >= b.t && t < b.t + 300000,
    );
    return i < 0 ? [] : [{ ...e, i, number: index + 1, label: weeklyExitLabel(e) }];
  });
  // Initial stops: the clean layout shows them as a short labelled stub next
  // to the entry (design rule: no lines across the whole chart).
  const entryStops = daily && !cleanMarks ? [] : marks.filter((mark) =>
    mark.initial_stop !== undefined && /^(Entry|Add) /.test(mark.action),
  );
  const stop = !cleanMarks && marks.length && !events.some((event) => event.initial_stop !== undefined) ? chart?.stop : undefined;
  const slots = new Map<number, number>();
  const placedMarks = marks.map((mark) => {
    const slot = slots.get(mark.i) ?? 0;
    slots.set(mark.i, slot + 1);
    return { ...mark, slot };
  });
  const prices = [
    ...(stop ? [stop] : []),
    ...entryStops.map((mark) => mark.initial_stop!),
    ...data.flatMap((b) => [b.l, b.h, ...b.lines.filter((v) => v !== null)]),
  ];
  const low = Math.min(...prices),
    high = Math.max(...prices),
    top = 44 + Math.max(0, ...slots.values()) * 14;
  const narrow = size < 620;
  const left = 10, right = size - (narrow ? 52 : 66), plot = narrow ? 210 : 315, volume = narrow ? 42 : 60;
  const volumeBase = top + plot + 15 + volume;
  const dx = (right - left) / data.length,
    x = (i: number) => left + (i + 0.5) * dx,
    y = (p: number) => top + (plot * (high - p)) / (high - low || 1);
  const max = Math.max(1, ...data.map((b) => b.v)),
    w = Math.min(dx * 0.62, 14);
  const colors = daily ? ["var(--review-ema10)", "var(--review-ema20)", "var(--review-equity)"] : ["var(--review-equity)"];
  return (
    <section>
      <div className="replay-bar">
        {!compact && <b>{symbol}</b>}
        {fixedTimeframe ? <span>{daily ? "Daily" : "m5"}</span> : (
          <div className="review-segmented" role="group" aria-label="Zeiteinheit">
            <button type="button" aria-pressed={daily} onClick={() => frame(true)}>Daily</button>
            <button type="button" aria-pressed={!daily} onClick={() => frame(false)}>m5</button>
          </div>
        )}
        <div className="review-segmented" role="group" aria-label="Zoom">
          <button type="button" aria-label="Weiter hinein" title="Weiter hinein" onClick={() => setZoom(Math.max(10, zoom - 20))}>+</button>
          <button type="button" aria-label="Weiter heraus" title="Weiter heraus" onClick={() => setZoom(zoom + 20)}>−</button>
          <button type="button" onClick={() => setZoom(rows?.length || 80)}>Alles</button>
        </div>
        {!daily && !!regular?.length && regular.length !== chart?.m5.length && (
          <button aria-pressed={extended} onClick={() => {
            run(false);
            seek((extended ? regular : chart?.m5)?.length ?? 0);
            setExtended(!extended);
          }}>
            Vor-/Nachbörse
          </button>
        )}
      </div>
      {!rows?.length ? (
        "Keine Kursdaten für diesen Zeitraum im Import."
      ) : (
        <>
          <div className="replay-bar">
            <div className="review-segmented" role="group" aria-label="Abspielen">
              <button type="button" aria-label="Eine Kerze zurück" title="Eine Kerze zurück" onClick={() => seek(Math.max(1, cursor - 1))}>‹</button>
              <button type="button" onClick={() => {
                if (cursor === rows.length) seek(1);
                run(!play);
              }}>{play ? "Pause" : "Replay"}</button>
              <button type="button" aria-label="Eine Kerze vor" title="Eine Kerze vor" onClick={() => seek(Math.min(rows.length, cursor + 1))}>›</button>
            </div>
            <input
              aria-label="Replay"
              type="range"
              min={1}
              max={rows.length}
              value={cursor}
              onChange={(e) => {
                run(false);
                seek(+e.target.value);
              }}
            />
            <span className="replay-date">{daily ? shortDate(data.at(-1)?.label) : `${data.at(-1)?.label} ET`}</span>
            <button type="button" disabled={cursor === rows.length} onClick={() => {
              run(false);
              seek(rows.length);
            }}>Bis zum Ende</button>
          </div>
          <div ref={measure} className="replay-canvas">
            <svg
              viewBox={`0 0 ${size} ${volumeBase + 28}`}
              role="img"
              aria-label={symbol + " Candlesticks"}
            >
              {[0, 1, 2, 3, 4].map((i) => (
                <g key={i}>
                  <path
                    stroke="var(--review-chart-grid)"
                    d={`M${left} ${top + i * plot / 4}H${right}`}
                  />
                  <text x={right + 7} y={top + i * plot / 4 + 4}>
                    {(high - ((high - low) * i) / 4).toFixed(2)}
                  </text>
                </g>
              ))}
              {stop && (
                <line x1={left} x2={right} y1={y(stop)} y2={y(stop)}
                  stroke="var(--negative)" strokeOpacity={0.65} strokeDasharray="5 5">
                  <title>{`Initialstop ${stop} USD`}</title>
                </line>
              )}
              {data.map((b, i) => (
                <g key={b.t}>
                  <title>
                    {`${b.label} · O ${b.o} H ${b.h} L ${b.l} C ${b.c} · Vol ${b.v}${daily && rvolByTime.get(b.t) != null ? ` · RVOL ${rvolText(rvolByTime.get(b.t)!)}` : ""} · ${b.lines.map((v) => v?.toFixed(2)).join(" / ")}`}
                  </title>
                  <path
                    stroke="var(--review-wick)"
                    d={"M" + x(i) + " " + y(b.h) + "V" + y(b.l)}
                  />
                  <rect
                    x={x(i) - w / 2}
                    y={y(Math.max(b.c, b.o))}
                    width={w}
                    height={Math.max(1, Math.abs(y(b.c) - y(b.o)))}
                    stroke="var(--review-wick)"
                    fill={b.c >= b.o ? "var(--review-candle-up)" : "var(--review-candle-down)"}
                  />
                  <rect
                    x={x(i) - w / 2}
                    y={volumeBase - (b.v / max) * volume}
                    width={w}
                    height={(b.v / max) * volume}
                    fill={daily && (rvolByTime.get(b.t) ?? 0) >= RVOL_HIGH ? b.c >= b.o ? "var(--positive)" : "var(--negative)"
                      : b.c >= b.o ? "var(--review-volume-up)" : "var(--review-volume-down)"}
                    fillOpacity={daily && (rvolByTime.get(b.t) ?? 0) >= RVOL_HIGH ? 0.8 : undefined}
                  />
                  {i % Math.ceil(data.length / (narrow ? 4 : 8)) === 0 && (
                    <text x={x(i)} y={volumeBase + 20} textAnchor={i ? "middle" : "start"}>
                      {daily ? shortDate(b.label) : b.label}
                    </text>
                  )}
                </g>
              ))}
              {colors.map((c, j) => (
                <path
                  key={c}
                  stroke={c}
                  strokeWidth={1.6}
                  fill="none"
                  d={data
                    .map((b, i) =>
                      b.lines[j] == null
                        ? ""
                        : (data[i - 1]?.lines[j] == null ? "M" : "L") +
                          x(i) +
                          " " +
                          y(b.lines[j]),
                    )
                    .join(" ")}
                />
              ))}
              {/* After candles and averages, so the label stays readable. */}
              {entryStops.map((mark) => {
                const price = mark.initial_stop!;
                const exit = marks.find((candidate) =>
                  candidate.stamp > mark.stamp && candidate.closedEntries.includes(mark.id) &&
                  candidate.action.startsWith("Exit"),
                );
                const limit = exit && exit.i > mark.i ? x(exit.i) - w / 2 - 2 : right;
                // Daily: the entry bar sits at the right edge, so the stub reaches back
                // over the last sessions; m5: a short stub forward from the entry.
                const start = cleanMarks && daily ? Math.max(left, x(mark.i) - Math.max(70, 5 * dx)) : x(mark.i) + w / 2 + 2;
                const end = cleanMarks ? daily ? x(mark.i) + w / 2 + 4 : Math.min(limit, start + Math.max(70, 8 * dx)) : limit;
                const text = `Stop ${price.toFixed(2).replace(".", ",")}`;
                return end > start && (
                  <g key={mark.id}>
                    <line x1={start} x2={end}
                      y1={y(price)} y2={y(price)} stroke="var(--negative)"
                      strokeOpacity={cleanMarks ? 0.85 : 0.65} strokeDasharray="5 5" strokeWidth={cleanMarks ? 1.5 : 1}>
                      <title>{`Initialstop ${price.toFixed(2)} USD`}</title>
                    </line>
                    {cleanMarks && <text x={daily ? start - 5 : start} y={y(price) + (daily ? 4 : 15)} textAnchor={daily ? "end" : "start"} style={{ fill: "var(--negative)" }} fontSize="12" fontWeight={600}
                      stroke="var(--review-chart)" strokeWidth={4} paintOrder="stroke">{text}</text>}
                  </g>
                );
              })}
              {placedMarks.map((e) => {
                const stopOut = e.label === "Stop-Out";
                const c = stopOut || e.qty < 0 ? "var(--negative)" : "var(--positive)";
                const candle = data[e.i];
                const a = x(e.i);
                const below = stopOut ? e.qty < 0 : e.qty > 0;
                const b = below ? y(candle.l) + 12 + e.slot * 14 : y(candle.h) - 12 - e.slot * 14;
                const description = `${eastern(e.stamp)} ET · ${e.label} · ${e.price.toFixed(3)} USD${cleanMarks ? ` · ${berlinTime(e.stamp)} DE` : ""}`;
                return (
                  <g key={e.id} tabIndex={0} role="img" aria-label={description}>
                    <title>{description}</title>
                    <rect x={a - 7} y={b - 7} width="14" height="14" fill="transparent" />
                    <circle cx={a} cy={b} r="7" fill="var(--review-chart)" stroke={c} />
                    {stopOut ? (
                      <path d={`M${a - 4} ${b - 4}l8 8m0 -8l-8 8`} stroke={c} strokeWidth={2} />
                    ) : (
                      <text x={a} y={b + 3.5} textAnchor="middle" style={{ fill: c, fontSize: 9, fontWeight: 700 }}>
                        {e.number}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
          <div className="replay-legend">
            {(daily ? ["EMA10", "EMA20", "SMA50"] : ["Session VWAP"]).map((l, i) => (
              <span key={l} style={{ color: colors[i] }}>{l}</span>
            ))}
            {marks.some((mark) => mark.label === "Stop-Out") && <span>× Stop-Out</span>}
            {stop ? <span>Initialstop {stop.toFixed(2)} USD</span> : null}
          </div>
          {!compact && placedMarks.length > 0 && (
            <div className="mt-2 text-sm" aria-label="Ausführungen im sichtbaren Ausschnitt">
              <ul className="mt-2 flex flex-wrap gap-2">
                {placedMarks.map((e) => (
                  <li key={e.id} className={`rounded border border-border px-2 py-1 text-xs ${cleanMarks ? "font-sans tabular-nums" : "font-mono"}`}>
                    <strong className={e.qty > 0 ? "text-positive" : "text-negative"}>
                      {e.label === "Stop-Out" ? "×" : e.number} · {e.label}
                    </strong>
                    {" · "}{eastern(e.stamp).slice(11)} ET · {e.price.toFixed(3)} USD
                    {cleanMarks && <small className="ml-2 text-muted-foreground">{berlinTime(e.stamp)} DE</small>}
                    {e.initial_stop !== undefined ? ` · Initialstop ${e.initial_stop.toFixed(2)} USD` : ""}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}

const shortDate = (label?: string) => label ? `${label.slice(8, 10)}.${label.slice(5, 7)}.` : "";

function indicators(rows: Bar[], cursor: number, daily: boolean, zoom: number) {
  let volume = 0,
    sum = 0;
  const ema = [0, 0];
  const data = (rows || [])
    .slice(0, cursor)
    .map((b, i, a) => {
      const time = eastern(b.t),
        hm = time.slice(11, 16);
      const regular = hm >= "09:30" && hm < "16:00";
      if (regular) {
        sum += b.v * (b.vw ?? (b.h + b.l + b.c) / 3);
        volume += b.v;
      }
      const lines = daily
        ? [
            ...[10, 20].map((n, j) => {
              ema[j] = i ? ema[j] + (2 / (n + 1)) * (b.c - ema[j]) : b.c;
              return i >= n - 1 ? ema[j] : null;
            }),
            i >= 49
              ? a.slice(i - 49, i + 1).reduce((s, r) => s + r.c, 0) / 50
              : null,
          ]
        : [regular && volume ? sum / volume : null];
      return { ...b, lines, label: daily ? dailySessionDate(b.t) : hm };
    })
    .slice(-zoom);
  return data;
}
