import { useState } from "react";
import type { EquitySeries } from "@/lib/review-package";

const colors = ["#24201c", "#995817", "#296767"];
const labels = ["Equity", "EMA10", "EMA20"];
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

export function EquityCurve({ series }: { series: EquitySeries }) {
  const { points } = series;
  const [selected, setSelected] = useState<number | null>(null);
  const values = points.map((point) => point.value);
  const lines = [values, ema(values, 10), ema(values, 20)];
  const active = Math.min(selected ?? points.length - 1, points.length - 1);
  const min = Math.min(100, ...values);
  const max = Math.max(100, ...values);
  const pad = (max - min) * 0.06 || 1;
  const x = (i: number) => 56 + (i * 522) / (points.length - 1);
  const y = (value: number) =>
    180 - ((value - min + pad) * 168) / (max - min + 2 * pad);
  const ticks = Array.from(
    { length: 5 },
    (_, i) => min + ((max - min || 1) * i) / 4,
  );
  return (
    <figure className="my-4 rounded-md border border-border bg-surface p-3">
      <figcaption className="font-bold">
        Equity Curve {points[0].day.slice(0, 4)}
      </figcaption>
      <small>
        IBKR TWR · Jahresstart = 100 · bis{" "}
        {date.format(new Date(points.at(-1)!.day))}
      </small>
      <svg
        viewBox="0 0 600 205"
        role="img"
        aria-label="Equity Curve mit EMA10 und EMA20"
      >
        {ticks.map((tick) => (
          <g key={tick}>
            <path d={`M56 ${y(tick)}H578`} stroke="#ded2bf" />
            <text x="49" y={y(tick) + 4} textAnchor="end" fill="#665747">
              {number.format(tick)}
            </text>
          </g>
        ))}
        {lines.map((line, i) => (
          <polyline
            key={labels[i]}
            fill="none"
            stroke={colors[i]}
            strokeWidth={i === 0 ? 2 : 1.4}
            points={line.map((value, j) => `${x(j)},${y(value)}`).join(" ")}
          />
        ))}
        <path
          d={`M${x(active)} 12V180`}
          stroke="#9e8c75"
          strokeDasharray="3 4"
        />
        {lines.map((line, i) => (
          <circle
            key={labels[i]}
            cx={x(active)}
            cy={y(line[active])}
            r="3"
            fill={colors[i]}
          />
        ))}
        <text x="56" y="199" fill="#665747">
          {date.format(new Date(points[0].day))}
        </text>
        <text x="578" y="199" textAnchor="end" fill="#665747">
          {date.format(new Date(points.at(-1)!.day))}
        </text>
      </svg>
      <input
        className="w-full"
        type="range"
        min="0"
        max={points.length - 1}
        value={active}
        aria-label="Datum der Equity Curve"
        aria-valuetext={date.format(new Date(points[active].day))}
        onChange={(event) => setSelected(Number(event.target.value))}
      />
      <div className="flex flex-wrap gap-x-4 text-sm">
        <span>{date.format(new Date(points[active].day))}</span>
        {lines.map((line, i) => (
          <span key={labels[i]} style={{ color: colors[i] }}>
            {labels[i]} {number.format(line[active])}
          </span>
        ))}
      </div>
    </figure>
  );
}
