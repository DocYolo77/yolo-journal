import { useEffect, useState } from "react";
import type { Pack } from "@/lib/review-package";
import { eastern, type Snapshot } from "@/lib/review-engine";
import type { MassiveAggBar as Bar } from "@/lib/market-data/massive-client";

export function Replay({
  day,
  symbol,
  events,
  chart,
  initialDaily = false,
  fixedTimeframe = initialDaily,
  entryStamp,
}: {
  initialDaily?: boolean;
  fixedTimeframe?: boolean;
  entryStamp?: string;
  chart?: Pack["charts"][string];
  day: string;
  symbol: string;
  events: Snapshot["events"];
}) {
  const [daily, setDaily] = useState(initialDaily);
  const rows = daily ? chart?.daily : chart?.m5;
  const [cursor, seek] = useState(() => {
    if (initialDaily) return chart?.daily.length ?? 0;
    const time = entryStamp ? Date.parse(entryStamp) : NaN;
    const index = chart?.m5.findIndex((bar) => time >= bar.t && time < bar.t + 300000) ?? -1;
    return index < 0 || events.length > 1 ? chart?.m5.length ?? 0 : Math.min(chart!.m5.length, index + 13);
  }),
    [zoom, setZoom] = useState(entryStamp ? events.length === 1 ? 35 : chart?.m5.length || 120 : 80),
    [play, run] = useState(false);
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
      seek((v ? chart?.daily : chart?.m5)?.length ?? 0);
      run(false);
      setDaily(v);
    }
  };
  const data = indicators(rows || [], cursor, daily, zoom);
  const marks = events.flatMap((e) => {
    const t = Date.parse(e.stamp);
    const i = data.findIndex((b) =>
      daily ? b.label === eastern(e.stamp).slice(0, 10) : t >= b.t && t < b.t + 300000,
    );
    return i < 0 ? [] : [{ ...e, i }];
  });
  const entryStops = daily ? [] : marks.filter((mark) =>
    mark.initial_stop !== undefined && /^(Entry|Add) /.test(mark.action),
  );
  const stop = marks.length && !events.some((event) => event.initial_stop !== undefined) ? chart?.stop : undefined;
  const slots = new Map<number, number>();
  const placedMarks = marks.map((mark) => {
    const slot = slots.get(mark.i) ?? 0;
    slots.set(mark.i, slot + 1);
    return { ...mark, slot };
  });
  const markerRows = Math.max(0, ...slots.values());
  const prices = [
    ...(stop ? [stop] : []),
    ...entryStops.map((mark) => mark.initial_stop!),
    ...data.flatMap((b) => [b.l, b.h, ...b.lines.filter((v) => v !== null)]),
  ];
  const low = Math.min(...prices),
    high = Math.max(...prices),
    top = 30 + marks.length * 21;
  const dx = 1050 / data.length,
    x = (i: number) => 30 + (i + 0.5) * dx,
    y = (p: number) => top + (315 * (high - p)) / (high - low || 1);
  const max = Math.max(1, ...data.map((b) => b.v)),
    w = Math.min(dx * 0.62, 14);
  const colors = daily ? ["var(--review-ema10)", "var(--review-ema20)", "var(--review-equity)"] : ["var(--review-equity)"];
  return (
    <section>
      <div className="controls">
        <b>{symbol}</b>
        {entryStamp || fixedTimeframe ? <span>{daily ? "Daily" : "m5"}</span> : <>
        <button aria-pressed={daily} onClick={() => frame(true)}>
          Daily
        </button>
        <button aria-pressed={!daily} onClick={() => frame(false)}>
          m5
        </button>
        </>}
        <button onClick={() => setZoom(Math.max(10, zoom - 20))}>+ Zoom</button>
        <button onClick={() => setZoom(zoom + 20)}>− Zoom</button>
        <button onClick={() => setZoom(rows?.length || 80)}>Gesamt</button>
      </div>
      {!rows?.length ? (
        "Keine Kursdaten für diesen Zeitraum im Import."
      ) : (
        <>
          <div className="controls">
            <button
              onClick={() => {
                seek(1);
                run(false);
              }}
            >
              Anfang
            </button>
            <button onClick={() => seek(Math.max(1, cursor - 1))}>←</button>
            <button
              onClick={() => {
                if (cursor === rows.length) seek(1);
                run(!play);
              }}
            >
              {play ? "Pause" : "Replay"}
            </button>
            <button onClick={() => seek(Math.min(rows.length, cursor + 1))}>
              →
            </button>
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
            <button
              onClick={() => {
                run(false);
                seek(rows.length);
              }}
            >
              Rückblick
            </button>
            {cursor} / {rows.length} · {data.at(-1)?.label} ET
          </div>
          <div style={{ overflowX: "auto" }}>
            <svg
              style={{ minWidth: 740, background: "var(--review-chart)" }}
              viewBox={"0 0 1160 " + (top + 425 + markerRows * 15)}
              role="img"
              aria-label={symbol + " Candlesticks"}
            >
              {[0, 1, 2, 3, 4].map((i) => (
                <g key={i}>
                  <path
                    stroke="var(--review-chart-grid)"
                    d={"M25 " + (top + i * 78.75) + "h1055"}
                  />
                  <text x={1085} y={top + i * 78.75 + 4}>
                    {(high - ((high - low) * i) / 4).toFixed(2)}
                  </text>
                </g>
              ))}
              {data.map((b, i) => (
                <g key={b.t}>
                  <title>
                    {b.label} · O {b.o} H {b.h} L {b.l} C {b.c} · Vol {b.v} ·{" "}
                    {b.lines.map((v) => v?.toFixed(2)).join(" / ")}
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
                    y={top + 390 - (b.v / max) * 60}
                    width={w}
                    height={(b.v / max) * 60}
                    fill={b.c >= b.o ? "var(--review-volume-up)" : "var(--review-volume-down)"}
                  />
                  {i % Math.ceil(data.length / 8) === 0 && (
                    <text x={x(i)} y={top + 410} textAnchor="middle">
                      {daily ? b.label.slice(5) : b.label}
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
              {entryStops.map((mark) => {
                const price = mark.initial_stop!;
                const exit = marks.find((candidate) =>
                  candidate.stamp > mark.stamp && candidate.closedEntries.includes(mark.id) &&
                  candidate.action.startsWith("Exit"),
                );
                return (
                  <g key={mark.id}>
                    <line x1={x(mark.i)} x2={exit ? Math.max(x(mark.i) + dx / 2, x(exit.i)) : 1080}
                      y1={y(price)} y2={y(price)} stroke="var(--negative)" strokeDasharray="5 5" />
                    <text x={x(mark.i)} y={y(price) - 5}>Initialstop {price.toFixed(2)} USD</text>
                  </g>
                );
              })}
              {stop && (
                <g>
                  <line
                    x1={30}
                    x2={1080}
                    y1={y(stop)}
                    y2={y(stop)}
                    stroke="var(--negative)"
                    strokeDasharray="5 5"
                  />
                  <text x={35} y={y(stop) - 4}>
                    Initialstop {stop} USD
                  </text>
                </g>
              )}
              {placedMarks.map((e) => {
                const stopOut = e.action === "Stop-Out";
                const c = stopOut || e.qty < 0 ? "var(--negative)" : "var(--positive)";
                const a = x(e.i);
                const b = top + 423 + e.slot * 15;
                const description = `${eastern(e.stamp)} ET · ${e.action} · ${e.price.toFixed(3)} USD`;
                return (
                  <g key={e.id} tabIndex={0} role="img" aria-label={description}>
                    <title>{description}</title>
                    <rect x={a - 7} y={b - 7} width="14" height="14" fill="transparent" />
                    {stopOut ? (
                      <path d={`M${a - 4} ${b - 4}l8 8m0 -8l-8 8`} stroke={c} strokeWidth={2} />
                    ) : (
                      <path d={e.qty > 0
                        ? `M${a} ${b - 5}l-4 8h8z`
                        : `M${a - 4} ${b - 3}h8l-4 8z`} fill={c} />
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
          <div className="controls">
            {(daily
              ? ["EMA10", "EMA20", "SMA50"]
              : ["Session VWAP · 09:30–16:00 ET"]
            ).map((l, i) => (
              <span key={l} style={{ color: colors[i] }}>
                {l}
              </span>
            ))}{" "}
            · Volumen · Kauf grün / Verkauf rot · Stop-Out ×
          </div>
          {placedMarks.length > 0 && (
            <details className="mt-2 text-sm">
              <summary className="cursor-pointer">Ausführungen im sichtbaren Ausschnitt ({placedMarks.length})</summary>
              <ul className="mt-2 flex flex-wrap gap-2">
                {placedMarks.map((e) => (
                  <li key={e.id} className="rounded border border-border px-2 py-1 font-mono text-xs">
                    {eastern(e.stamp).slice(11)} ET · {e.action} · {e.price.toFixed(3)} USD
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}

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
      return { ...b, lines, label: daily ? time.slice(0, 10) : hm };
    })
    .slice(-zoom);
  return data;
}
