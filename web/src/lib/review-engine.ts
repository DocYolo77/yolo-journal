import { intradayMarkdown } from "@/lib/daily-report-card";
import { NO_PLAY_NOTE, isNoPlay, noPlayReason } from "@/lib/plays";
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
  plannedRiskPct?: number;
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
        return (JSON.parse(text) as string[][]).filter((row) => row.some((cell) => cell?.trim())).map((row) => isNoPlay(row)
          ? [label, [NO_PLAY_NOTE, noPlayReason(row)].filter(Boolean).join(": ")]
          : [label + " · " + row[0], row[1]]);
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
export const dailySessionDate = (stamp: number) => new Date(stamp).toISOString().slice(0, 10);
const berlinClock = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", timeStyle: "medium" });
export const berlinTime = (stamp: string | number) => berlinClock.format(new Date(stamp));
export function intradayBerlin(day: string, value: string) {
  return value.replace(/\b(\d{1,2}):(\d{2})\b/g, (match, hour, minute) => {
    if (+hour > 23 || +minute > 59) return match;
    const utc = Date.parse(`${day}T${String(hour).padStart(2, "0")}:${minute}:00Z`);
    const etNoon = Number(eastern(`${day}T12:00:00Z`).slice(11, 13));
    return berlinTime(utc + (12 - etNoon) * 3600000).slice(0, 5);
  });
}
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
      g.initial_stop ??= f.initial_stop;
      g.plannedRiskPct ??= f.plannedRiskPct;
    }
  }
  const lots: Array<
    Fill & { left: number; net: number; gross: number; partial: boolean; reducedToday: boolean; closedAt?: string }
  > = [];
  const performance = {
    trades: 0, wins: 0, losses: 0, breakeven: 0, partials: 0, open: 0,
    gainsUsd: 0, lossesUsd: 0, gainsR: 0, lossesR: 0,
    missingUsd: 0, missingR: 0, measuredR: 0,
  };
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
    const reduction: Array<{ id: string; opened: string; share: number; r: number | null }> = [];
    const today = eastern(f.stamp).startsWith(day);
    if (today && partial && !f.ignored) performance.partials++;
    if (today && (close > 0 || f.closing)) {
      if (f.realized === undefined) performance.missingUsd++;
      else if (f.realized > 0) performance.gainsUsd += f.realized;
      else performance.lossesUsd += f.realized;
    }
    if (close)
      for (const l of open) {
        const q = (l.left * close) / total;
        const gain = (f.price - l.price) * Math.sign(l.qty) * q;
        const net = gain - q * (l.fee / Math.abs(l.qty) + f.fee / size);
        l.left -= q;
        if (l.left <= 1e-8) l.closedAt = f.stamp;
        l.net += net;
        l.gross += gain;
        if (partial && net > 1e-8) l.partial = true;
        const risk = initialRiskUsd(l);
        const result = risk ? net / risk : null;
        reduction.push({ id: l.id, opened: l.stamp, share: q / close, r: result });
        if (today && !l.ignored && !f.ignored) {
          l.reducedToday = true;
          if (result !== null) {
            performance.measuredR++;
            if (result > 0) performance.gainsR += result;
            else performance.lossesR += result;
          } else performance.missingR++;
        }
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
        reducedToday: false,
      });
    if (eastern(f.stamp).startsWith(day))
      events.push({ ...f, closedEntries, reduction, exitR: reduction.length && reduction.every((row) => row.r !== null)
        ? reduction.reduce((sum, row) => sum + row.r!, 0) : null, action: orphan ? "Abbau · Einstieg fehlt" : action });
  }
  for (const lot of lots) {
    if (lot.ignored) continue;
    const enteredToday = eastern(lot.stamp).startsWith(day);
    if (enteredToday) performance.trades++;
    if (lot.left > 1e-8) {
      performance.open++;
    } else if (lot.reducedToday) {
      if (Math.abs(lot.net) < 0.005) performance.breakeven++;
      else if (lot.net > 0) performance.wins++;
      else performance.losses++;
    }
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
  const openEntries = lots.filter((lot) => !lot.ignored && lot.left > 1e-8);
  const closedEntries = lots.filter((lot) => !lot.ignored && lot.closedAt != null);
  return { events, pulse, incomplete, performance, openEntries, closedEntries };
}
/** Tickers that were already in the book when the session opened. */
export function heldAtOpen(book: Pick<ReturnType<typeof compute>, "openEntries" | "closedEntries">, day: string): Set<string> {
  return new Set([...book.openEntries, ...book.closedEntries].filter((lot) => eastern(lot.stamp).slice(0, 10) < day
    && (!lot.closedAt || eastern(lot.closedAt).slice(0, 10) >= day)).map((lot) => lot.symbol));
}
export function initialRiskUsd(fill: Pick<Fill, "initial_stop" | "price" | "qty">) {
  if (fill.initial_stop === undefined) return null;
  const distance = (fill.price - fill.initial_stop) * Math.sign(fill.qty);
  return distance > 0 ? Number((distance * Math.abs(fill.qty)).toFixed(8)) : null;
}
export type Snapshot = ReturnType<typeof compute> & {
  openingNlvUsd?: number;
  openingNlvSource?: "IBKR" | "Journal";
  notice: string;
  local?: import("./review-package").Pack;
  equity?: import("./review-package").EquitySeries;
  /** Only without an import for the day: the open positions of the session before. */
  before?: import("./portfolio").Portfolio;
};

export function alternatePerformance(snapshot: Snapshot, recordedClose: number | null = null) {
  const base = snapshot.openingNlvUsd ?? null;
  const close = snapshot.local?.closingNlvUsd ?? recordedClose;
  const net = base != null && close != null ? close - base : null;
  const { gainsUsd, lossesUsd, missingUsd } = snapshot.performance;
  const realized = snapshot.local && !missingUsd && !snapshot.incomplete ? gainsUsd + lossesUsd : null;
  const percent = (value: number | null) => value == null || !base ? null : value / base * 100;
  return { base, close, net, realized, positionChange: net != null && realized != null ? net - realized : null, percent };
}

export function floatingPerformance(snapshot: Snapshot) {
  const positions = snapshot.local?.positions;
  const result = {
    usd: 0, usdCount: 0, r: 0, rCount: 0, riskUsd: 0, riskR: 0,
    unknownRiskUsd: 0, referenceRiskUsd: 0, positions: positions?.length,
  };
  if (!positions) return result;
  const positionsBySymbol = new Map(positions.map((position) => [position.symbol, position]));
  for (const position of positions) {
    if (position.unrealizedUsd !== undefined) {
      result.usd += position.unrealizedUsd;
      result.usdCount++;
    }
  }
  for (const entry of snapshot.openEntries) {
    const position = positionsBySymbol.get(entry.symbol);
    const direction = Math.sign(entry.qty);
    if (!position || Math.sign(position.qty) !== direction) continue;
    const riskPerShare = entry.initial_stop === undefined ? 0 : Math.abs(entry.price - entry.initial_stop);
    if (riskPerShare > 0 && (position.markPrice !== undefined || position.unrealizedUsd !== undefined)) {
      const wholePosition = Math.abs(Math.abs(position.qty) - entry.left) < 1e-8;
      const floating = wholePosition && position.unrealizedUsd !== undefined
        ? position.unrealizedUsd
        : position.markPrice === undefined ? undefined : (position.markPrice - entry.price) * direction * entry.left;
      if (floating !== undefined) {
        result.r += floating / (riskPerShare * Math.abs(entry.qty));
        result.rCount++;
      }
    }
    const stop = position.stopPrice;
    if (position.stopAtEntry === true || (stop !== undefined && (stop - entry.price) * direction >= -0.000001)) continue;
    result.riskR++;
    const level = stop ?? position.stopReference;
    if (level === undefined) result.unknownRiskUsd++;
    else {
      result.riskUsd += Math.max(0, (entry.price - level) * direction) * entry.left;
      if (stop === undefined) result.referenceRiskUsd++;
    }
  }
  result.riskUsd = Number(result.riskUsd.toFixed(8));
  return result;
}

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
