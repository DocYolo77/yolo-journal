import { intradayMarkdown } from "@/lib/daily-report-card";
export type Fill = {
  id: string;
  order_key: string;
  symbol: string;
  stamp: string;
  qty: number;
  price: number;
  fee: number;
  realized?: number;
  ignored?: boolean;
  closing?: boolean;
  order_type?: string;
  initial_stop?: number;
};
export const fields = {
  market_context: "Marktkontext",
  reminders: "Reminders",
  primary_goal: "Primary Goal",
  intraday_note: "Intraday Report Card",
  plays: "Easiest Money Study",
  doing: "Doing",
  being: "Being",
  coach: "AI-Coaching-Fazit",
};
export function extras(
  row: Partial<Record<keyof typeof fields, string | null>>,
) {
  return Object.entries(fields).flatMap(([key, label]) => {
    const text = row[key as keyof typeof fields];
    if (!text) return [];
    if (key === "intraday_note") return intradayMarkdown(text) ? [[label, intradayMarkdown(text)]] : [];
    if (key === "plays")
      try {
        return (JSON.parse(text) as string[][]).map(([ticker, note]) => [
          label + " · " + ticker,
          note,
        ]);
      } catch {}
    return [[label, text]];
  });
}
const clock = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/New_York",
  dateStyle: "short",
  timeStyle: "medium",
});
export const eastern = (stamp: string | number) =>
  clock.format(new Date(stamp));
export function compute(input: Fill[], day: string, pulseLimit = 12) {
  const grouped = new Map<string, Fill>();
  for (const f of [...new Map(input.map((f) => [f.id, f])).values()].sort(
    (a, b) => a.stamp.localeCompare(b.stamp),
  )) {
    if (eastern(f.stamp).slice(0, 10) > day) continue;
    const key = [
      eastern(f.stamp).slice(0, 10),
      f.symbol,
      f.order_key,
      Math.sign(f.qty),
    ].join("/");
    const g = grouped.get(key);
    if (!g) grouped.set(key, { ...f });
    else {
      g.price = (g.qty * g.price + f.qty * f.price) / (g.qty + f.qty);
      g.realized =
        g.realized !== undefined && f.realized !== undefined
          ? g.realized + f.realized
          : undefined;
      g.qty += f.qty;
      g.fee += f.fee;
      g.stamp = f.stamp;
    }
  }
  const lots: Array<
    Fill & { left: number; net: number; gross: number; partial: boolean }
  > = [];
  const events = [];
  let incomplete = false;
  for (const f of [...grouped.values()].sort((a, b) =>
    a.stamp.localeCompare(b.stamp),
  )) {
    const open = lots.filter((l) => l.symbol === f.symbol && l.left > 1e-8);
    const total = open.reduce((s, l) => s + l.left, 0);
    const size = Math.abs(f.qty);
    const close =
      open.length && open[0].qty * f.qty < 0 ? Math.min(size, total) : 0;
    const partial = close > 0 && total - close > 1e-8;
    const closedEntries = close ? open.map((lot) => lot.id) : [];
    if (close)
      for (const l of open) {
        const q = (l.left * close) / total;
        const gain = (f.price - l.price) * Math.sign(l.qty) * q;
        const net = gain - q * (l.fee / Math.abs(l.qty) + f.fee / size);
        l.left -= q;
        l.net += net;
        l.gross += gain;
        if (partial && net > 1e-8) l.partial = true;
      }
    // A closing execution without its opening lot must never become a new entry.
    const orphan = f.closing && size - close > 1e-8;
    if (orphan) incomplete = true;
    const left = orphan ? 0 : size - close;
    const side = f.qty > 0 ? "Long" : "Short";
    const action = close
      ? partial
        ? "Partial"
        : left > 1e-8
          ? "Exit → " + side
          : "Exit"
      : (total ? "Add " : "Entry ") + side;
    if (left > 1e-8)
      lots.push({
        ...f,
        qty: Math.sign(f.qty) * left,
        fee: (f.fee * left) / size,
        left,
        net: 0,
        gross: 0,
        partial: false,
      });
    if (eastern(f.stamp).startsWith(day))
      events.push({ ...f, closedEntries, action: orphan ? "Abbau · Einstieg fehlt" : action });
  }
  const pulse = lots
    .filter((l) => !l.ignored)
    .slice(-pulseLimit)
    .map((l) => ({
      ...l,
      status: l.partial
        ? "Teilgewinn"
        : l.left > 1e-8
          ? "Offen"
          : Math.abs(l.gross) <= 0.01 * Math.abs(l.qty) + 1e-8 ||
              Math.abs(l.net) < 1e-8
            ? "BE"
            : l.net > 0
              ? "Gewinn"
              : "Verlust",
    }));
  return { events, pulse, incomplete };
}
export type Snapshot = ReturnType<typeof compute> & {
  notice: string;
  local?: import("./review-package").Pack;
  equity?: import("./review-package").EquitySeries;
};

export function summaries(s: Snapshot) {
  return [
    s.notice,
    ...s.events.map((e) =>
      [
        eastern(e.stamp),
        "ET",
        e.symbol,
        e.action,
        e.qty,
        "@",
        e.price.toFixed(3),
      ].join(" "),
    ),
    ...s.pulse.map((l) =>
      [
        "Traktion",
        eastern(l.stamp),
        l.symbol,
        l.qty > 0 ? "Long" : "Short",
        l.status,
      ].join(" "),
    ),
  ];
}
