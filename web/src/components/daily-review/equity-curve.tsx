import { useWidth } from "@/components/review/use-width";
import { useState, type PointerEvent } from "react";
import type { EquitySeries } from "@/lib/review-package";
import { inPercent, visualDailyStart } from "@/lib/review-visuals";

const colors = ["var(--review-equity)", "var(--review-ema10)", "var(--review-ema20)"];
const labels = ["Equity", "EMA10", "EMA20"];
const windows = [
  { key: "week", label: "1 Woche", days: 7 },
  { key: "month", label: "1 Monat", months: 1 },
  { key: "quarter", label: "3 Monate", months: 3 },
] as const;
const percent = new Intl.NumberFormat("de-DE", {
  style: "percent",
  signDisplay: "exceptZero",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const number = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 2 });
const date = new Intl.DateTimeFormat("de-DE", {
  dateStyle: "medium",
  timeZone: "UTC",
});

function ema(values: number[], period: number) {
  let average = values[0];
  return values.map((value) => {
    average += (value - average) * (2 / (period + 1));
    return average;
  });
}

function startDate(end: string, window: (typeof windows)[number]) {
  const start = new Date(end);
  if ("days" in window) {
    start.setUTCDate(start.getUTCDate() - window.days);
  } else {
    const day = start.getUTCDate();
    start.setUTCDate(1);
    start.setUTCMonth(start.getUTCMonth() - window.months);
    const lastDay = new Date(
      Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0),
    );
    start.setUTCDate(Math.min(day, lastDay.getUTCDate()));
  }
  return start.toISOString().slice(0, 10);
}

export function EquityCurve({
  series,
  tradeDate,
}: {
  series: EquitySeries;
  tradeDate: string;
}) {
  const { points } = series;
  const [measure, width] = useWidth(1080);
  const [selected, setSelected] = useState<number | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const [range, setRange] = useState<
    (typeof windows)[number]["key"] | "year" | number
  >("year");
  const values = points.map((point) => point.value);
  const upgraded = tradeDate >= visualDailyStart;
  const peaks = values.reduce<number[]>((acc, value) => [...acc, Math.max(value, acc.at(-1) ?? -Infinity)], []);
  const lines = [values, ema(values, 10), ema(values, 20)];
  const last = points.length - 1;
  const year = tradeDate.slice(0, 4);
  const firstInYear = points.findIndex((point) =>
    point.day.startsWith(year + "-"),
  );
  const yearStart =
    firstInYear < 0 ? Math.max(0, last - 1) : Math.min(firstInYear, last - 1);
  const periods = windows.map((window) => {
    const cutoff = startDate(points[last].day, window);
    const baseline = points.findLastIndex((point) => point.day <= cutoff);
    return {
      ...window,
      baseline,
      change: baseline >= 0 ? values[last] / values[baseline] - 1 : null,
    };
  });
  const periodStart =
    periods.find((period) => period.key === range)?.baseline ?? yearStart;
  const start =
    typeof range === "number"
      ? Math.max(0, points.length - range)
      : Math.max(0, periodStart);
  const active = Math.max(start, Math.min(hovered ?? selected ?? last, last));
  const visible = lines.map((line) => line.slice(start));
  // Equity scale: only what is visible. The year high used to be part of the
  // range, which flattened short windows into a line under a red block.
  const min = Math.min(...visible.flat());
  const max = Math.max(...visible.flat());
  const pad = (max - min) * 0.08 || 1;
  const narrow = width < 560;
  const left = narrow ? 54 : 66;
  const right = width - 14;
  const mainTop = 14;
  const mainBottom = narrow ? 190 : 246;
  const ddTop = mainBottom + 24;
  const ddBottom = ddTop + (narrow ? 44 : 56);
  const height = (upgraded ? ddBottom : mainBottom) + 28;
  const x = (i: number) => left + ((i - start) * (right - left)) / Math.max(1, last - start);
  const y = (value: number) =>
    mainBottom - ((value - min + pad) * (mainBottom - mainTop)) / (max - min + 2 * pad);
  const ticks =
    min === max
      ? [min]
      : Array.from({ length: 4 }, (_, i) => min + ((max - min) * i) / 3);
  // Underwater panel: distance to the running high, 0 at the top.
  const drawdowns = values.map((value, i) => value / peaks[i] - 1);
  const ddLow = Math.min(-0.0005, ...drawdowns.slice(start));
  const yDd = (value: number) => ddTop + (value / ddLow) * (ddBottom - ddTop);
  const changeRange = (next: typeof range) => {
    setRange(next);
    setSelected(null);
    setHovered(null);
  };
  const count = last - start + 1;
  const pointAt = (event: PointerEvent<SVGRectElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientX - bounds.left) / bounds.width;
    return Math.max(
      start,
      Math.min(last, start + Math.round(ratio * (last - start))),
    );
  };
  return (
    <figure
      className="my-4 rounded-md border border-border p-3"
      style={{ background: "var(--review-panel)" }}
    >
      <figcaption className="flex flex-wrap justify-between gap-2 font-bold">Equity Curve {year}
        {upgraded && <span className="text-sm text-muted-foreground">{inPercent((values[last] / peaks[last] - 1) * 100)} vom Hoch</span>}
      </figcaption>
      <small>
        IBKR TWR · Jahresstart = 100 · bis{" "}
        {date.format(new Date(points.at(-1)!.day))}
      </small>
      <div
        className="controls"
        role="group"
        aria-label="Zeitraum der Equity Curve"
      >
        <button
          type="button"
          aria-pressed={range === "year"}
          onClick={() => changeRange("year")}
        >
          Jahr bis heute
        </button>
        {periods.map((period) => (
          <button
            type="button"
            key={period.key}
            aria-pressed={range === period.key}
            onClick={() => changeRange(period.key)}
          >
            {period.label} ·{" "}
            {period.change === null ? "—" : percent.format(period.change)}
          </button>
        ))}
        <button
          type="button"
          disabled={count <= 3}
          aria-label="Equity-Kurve vergrößern"
          onClick={() => changeRange(Math.max(3, Math.floor(count / 1.5)))}
        >
          +
        </button>
        <button
          type="button"
          disabled={start === 0}
          aria-label="Equity-Kurve verkleinern"
          onClick={() =>
            changeRange(Math.min(points.length, Math.ceil(count * 1.5)))
          }
        >
          −
        </button>
      </div>
      <div ref={measure}><svg
        viewBox={`0 0 ${width} ${height}`}
        fontSize="12"
        role="img"
        aria-label={upgraded ? "Equity Curve mit EMA10, EMA20 und Drawdown vom Hoch" : "Equity Curve mit EMA10 und EMA20"}
      >
        {ticks.map((tick) => (
          <g key={tick}>
            <path d={`M${left} ${y(tick)}H${right}`} stroke="var(--review-chart-grid)" />
            <text x={left - 8} y={y(tick) + 4} textAnchor="end" fill="var(--muted-foreground)">
              {number.format(tick)}
            </text>
          </g>
        ))}
        {visible.map((line, i) => (
          <polyline
            key={labels[i]}
            fill="none"
            stroke={colors[i]}
            strokeWidth={i === 0 ? 2.4 : 1.2}
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
            points={line
              .map((value, j) => `${x(start + j)},${y(value)}`)
              .join(" ")}
          />
        ))}
        {upgraded && <g>
          <path d={`M${left} ${ddTop}H${right}`} stroke="var(--review-chart-grid)" />
          <path d={`M${left} ${ddBottom}H${right}`} stroke="var(--review-chart-grid)" strokeDasharray="2 4" />
          <polygon fill="var(--review-fall)" fillOpacity=".16" points={[
            `${x(start)},${ddTop}`,
            ...drawdowns.slice(start).map((value, i) => `${x(start + i)},${yDd(value)}`),
            `${x(last)},${ddTop}`,
          ].join(" ")} />
          <polyline fill="none" stroke="var(--review-fall)" strokeWidth="1.4" strokeLinejoin="round"
            points={drawdowns.slice(start).map((value, i) => `${x(start + i)},${yDd(value)}`).join(" ")} />
          <text x={left - 8} y={ddTop + 4} textAnchor="end" fill="var(--muted-foreground)">0 %</text>
          <text x={left - 8} y={ddBottom + 4} textAnchor="end" fill="var(--review-fall)">{inPercent(ddLow * 100)}</text>
          <text x={left + 6} y={ddTop - 5} fill="var(--muted-foreground)" >Drawdown vom Hoch</text>
          <circle cx={x(active)} cy={yDd(drawdowns[active])} r="3" fill="var(--review-fall)" />
        </g>}
        <path
          d={`M${x(active)} ${mainTop}V${upgraded ? ddBottom : mainBottom}`}
          stroke="var(--muted-foreground)"
          strokeOpacity=".7"
          strokeDasharray="3 4"
        />
        {lines.map((line, i) => (
          <circle
            key={labels[i]}
            cx={x(active)}
            cy={y(line[active])}
            r={i === 0 ? 3.5 : 2.5}
            fill={colors[i]}
          />
        ))}
        <text x={left} y={height - 6} fill="var(--muted-foreground)">
          {date.format(new Date(points[start].day))}
        </text>
        <text x={right} y={height - 6} textAnchor="end" fill="var(--muted-foreground)">
          {date.format(new Date(points.at(-1)!.day))}
        </text>
        <rect
          x={left}
          y={mainTop}
          width={right - left}
          height={(upgraded ? ddBottom : mainBottom) - mainTop}
          fill="transparent"
          className="cursor-crosshair"
          onPointerMove={(event) => {
            if (event.pointerType === "mouse" || event.pointerType === "pen") {
              setHovered(pointAt(event));
            }
          }}
          onPointerLeave={() => setHovered(null)}
          onPointerCancel={() => setHovered(null)}
          onPointerDown={(event) => setSelected(pointAt(event))}
        />
      </svg></div>
      <input
        className="w-full"
        type="range"
        min={start}
        max={points.length - 1}
        value={active}
        aria-label="Datum der Equity Curve"
        aria-valuetext={date.format(new Date(points[active].day))}
        onChange={(event) => {
          setHovered(null);
          setSelected(Number(event.target.value));
        }}
      />
      <div className="flex flex-wrap gap-x-4 text-sm">
        <span>{date.format(new Date(points[active].day))}</span>
        {lines.map((line, i) => (
          <span key={labels[i]} style={{ color: colors[i] }}>
            {labels[i]} {number.format(line[active])}
          </span>
        ))}
        {upgraded && <span style={{ color: "var(--review-fall)" }}>Drawdown {inPercent((values[active] / peaks[active] - 1) * 100)}</span>}
      </div>
    </figure>
  );
}
