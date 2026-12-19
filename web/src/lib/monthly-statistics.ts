import { compute, eastern, initialRiskUsd, type Fill } from "@/lib/review-engine";
import { DAILY_TICKER_LIMIT, slotTickers } from "@/lib/slots";

// Numbers for the Monthly Review, kept deliberately few: the four parts of an
// edge (strike rate, payoff, frequency, execution), the month's result and
// the highlight reel. Everything comes from the imported fills; nothing is
// typed by hand.
export type MonthlyTrade = { id: string; ticker: string; direction: string; opened: string; closed: string; r: number; net: number };

export function buildMonthlyStatistics(fills: Fill[], month: string, sessionDays: string[], nlv: { day: string; value: number }[]) {
  const start = `${month}-01`;
  const end = sessionDays.at(-1) ?? start;
  const dayOf = (stamp: string) => eastern(stamp).slice(0, 10);
  const inMonth = (day: string) => day >= start && day <= `${month}-31`;
  const { closedEntries, pulse } = compute(fills, end, Infinity);
  const closed: MonthlyTrade[] = closedEntries.filter((lot) => inMonth(dayOf(lot.closedAt!))).flatMap((lot) => {
    const risk = initialRiskUsd(lot);
    return risk ? [{ id: lot.id, ticker: lot.symbol, direction: lot.qty > 0 ? "Long" : "Short",
      opened: dayOf(lot.stamp), closed: dayOf(lot.closedAt!), r: lot.net / risk, net: lot.net }] : [];
  });
  const closedTotal = closedEntries.filter((lot) => inMonth(dayOf(lot.closedAt!))).length;
  const entries = pulse.filter((lot) => inMonth(dayOf(lot.stamp))).length;
  const wins = closed.filter((trade) => trade.r > 0);
  const losses = closed.filter((trade) => trade.r < 0);
  const mean = (values: number[]) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  const avgWin = mean(wins.map((trade) => trade.r));
  const avgLoss = mean(losses.map((trade) => trade.r));
  const traded = sessionDays.filter((day) => fills.some((fill) => dayOf(fill.stamp) === day));
  const slots = traded.map((day) => ({ day, tickers: slotTickers(compute(fills, day).events) }));
  const before = nlv.filter((point) => point.day < start).at(-1);
  const last = nlv.filter((point) => inMonth(point.day)).at(-1);
  const sorted = [...closed].sort((a, b) => b.r - a.r);
  return {
    monthPct: before && last ? (last.value / before.value - 1) * 100 : null,
    monthAsOf: before && last ? last.day : null as string | null,
    nlvEnd: last?.value ?? null,
    totalR: closed.length ? closed.reduce((sum, trade) => sum + trade.r, 0) : null,
    expectancy: mean(closed.map((trade) => trade.r)),
    trades: closed.length,
    closedTotal,
    entries,
    strikeRate: wins.length + losses.length ? wins.length / (wins.length + losses.length) : null,
    payoff: avgWin != null && avgLoss != null ? avgWin / Math.abs(avgLoss) : null,
    avgWin, avgLoss,
    perSession: sessionDays.length ? entries / sessionDays.length : null,
    tradedDays: traded.length,
    sessions: sessionDays.length,
    beyondStop: losses.filter((trade) => trade.r <= -1.25).length,
    losses: losses.length,
    overLimit: slots.filter((row) => row.tickers.length > DAILY_TICKER_LIMIT),
    slotsAvg: mean(slots.filter((row) => row.tickers.length).map((row) => row.tickers.length)),
    best: sorted.filter((trade) => trade.r > 0).slice(0, 3),
    worst: sorted.filter((trade) => trade.r < 0).slice(-3).reverse(),
  };
}

export type MonthlyStatistics = ReturnType<typeof buildMonthlyStatistics>;
