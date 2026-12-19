import type { Pack } from "@/lib/review-package";

type Bar = Pack["charts"][string]["daily"][number];

// Small daily chart for hover previews: the last 45 sessions as candles with
// EMA10 and EMA20, same colours as the full replay, no axes.
export function MiniDailyChart({ bars, sessions = 45 }: { bars: Bar[]; sessions?: number }) {
  if (bars.length < 2) return null;
  const ema = (n: number) => {
    let value = bars[0].c;
    return bars.map((bar, i) => (value = i ? value + (2 / (n + 1)) * (bar.c - value) : bar.c));
  };
  const lines = [ema(10), ema(20)].map((line) => line.slice(-sessions));
  const data = bars.slice(-sessions);
  const low = Math.min(...data.map((bar) => bar.l), ...lines.flat());
  const high = Math.max(...data.map((bar) => bar.h), ...lines.flat());
  const width = 260, height = 120, pad = 6;
  const step = (width - 2 * pad) / data.length;
  const x = (i: number) => pad + step * (i + 0.5);
  const y = (value: number) => pad + ((high - value) * (height - 2 * pad)) / (high - low || 1);
  const body = Math.max(1.5, step * 0.62);
  const change = data.length > 1 ? (data.at(-1)!.c / data.at(-2)!.c - 1) * 100 : null;
  return (
    <figure className="review-mini-daily">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Tageschart der letzten ${data.length} Sessions`}>
        {lines.map((line, j) => (
          <polyline key={j} fill="none" stroke={j ? "var(--review-ema20)" : "var(--review-ema10)"} strokeWidth="1.2"
            points={line.map((value, i) => `${x(i)},${y(value)}`).join(" ")} />
        ))}
        {data.map((bar, i) => (
          <g key={bar.t}>
            <path d={`M${x(i)} ${y(bar.h)}V${y(bar.l)}`} stroke="var(--review-wick)" strokeWidth="0.8" />
            <rect x={x(i) - body / 2} y={y(Math.max(bar.o, bar.c))} width={body} height={Math.max(0.8, Math.abs(y(bar.o) - y(bar.c)))}
              fill={bar.c >= bar.o ? "var(--review-candle-up)" : "var(--review-candle-down)"} stroke="var(--review-wick)" strokeWidth="0.6" />
          </g>
        ))}
      </svg>
      <figcaption>
        <span>Daily · {data.length} Sessions · EMA10 / EMA20</span>
        {change !== null && <strong className={change >= 0 ? "text-positive" : "text-negative"}>
          {`${change >= 0 ? "+" : ""}${change.toFixed(2).replace(".", ",")} %`}</strong>}
      </figcaption>
    </figure>
  );
}
