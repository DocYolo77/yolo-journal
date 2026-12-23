import type { ReactNode } from "react";
import { heatText, type Portfolio } from "@/lib/portfolio";
import { decimal, inPercent, inUsd, signed, tone } from "@/lib/review-visuals";
import { sideLabel } from "@/lib/watchlist-side";

const plain = (text: string) => text.replace(/^\+/, "");
const dayMonth = (day: string) => `${day.slice(8, 10)}.${day.slice(5, 7)}.`;
const amount = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 3 });

/** "zum Schluss" or "Stand 11:37 ET" on its own day, "Schluss Di., 22.12." on a later one. */
export function portfolioDate({ day, at }: Portfolio, on: string): string {
  if (day === on) return at === "Schluss" ? "zum Schluss" : `Stand ${at}`;
  const date = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
  return at === "Schluss" ? `Schluss ${date}` : `${date}, ${at}`;
}

// Open positions as lines. Wide enough, they line up under column heads; on the
// phone each position takes three short lines and nothing scrolls sideways.
export function PortfolioList({ portfolio, pick }: { portfolio: Portfolio; pick?: (symbol: string) => void }) {
  if (!portfolio.rows.length) return <p className="text-sm text-muted-foreground">Keine offenen Positionen.</p>;
  return <div className="portfolio"><ul>
    <li className="portfolio-head" aria-hidden="true"><div>
      <span>Ticker</span><span>Seit</span><span>Einstand → Kurs</span><span>Stop</span>
      <span data-col="risk">Initialrisiko</span><span data-col="heat">Heat</span><b><span>R</span></b><span data-col="usd">Seit Einstieg</span>
    </div></li>
    {portfolio.rows.map((row) => <li key={row.symbol}><Row pick={pick && (() => pick(row.symbol))} label={`${row.symbol} im Chart zeigen`}>
      <strong>{row.symbol} <small data-side={row.side}>{amount.format(row.qty)} {sideLabel[row.side]}</small></strong>
      <span data-col="since">{row.since && <><i>seit </i>{dayMonth(row.since)}</>}</span>
      <span data-col="price">{row.entry == null ? "—" : decimal.format(row.entry)}{row.mark != null && ` → ${decimal.format(row.mark)}`}</span>
      <span data-col="stop">{row.stop != null && <><i>Stop </i>{decimal.format(row.stop)} </>}{row.note && <em data-tone={row.note.tone ?? undefined}>{row.note.text}</em>}</span>
      <span data-col="risk"><i>Initialrisiko </i>{row.riskPct == null ? "—" : plain(inPercent(row.riskPct))}{row.offPlan && <> <em data-tone="amber">über Limit</em></>}</span>
      <span data-col="heat"><i>Heat </i>{row.heatPct == null ? "—" : plain(inPercent(row.heatPct))}</span>
      <b className={tone(row.r)} title={row.r == null && row.riskPct == null ? "Initialstop fehlt" : undefined}>{row.r == null ? "—" : `${signed.format(row.r)} R`}</b>
      <span data-col="usd" className={tone(row.usd)}>{inUsd(row.usd)}{row.usdPct != null && <small>{inPercent(row.usdPct)}</small>}</span>
    </Row></li>)}
    <li className="portfolio-sum"><div>
      <strong>{portfolio.rows.length === 1 ? "1 Position" : `${portfolio.rows.length} Positionen`}</strong>
      <span data-col="note">{portfolio.secured} von {portfolio.rows.length} gesichert, {heatText(portfolio)}</span>
      <b className={tone(portfolio.r)}>{portfolio.r == null ? "—" : `${signed.format(portfolio.r)} R`}</b>
      <span data-col="usd" className={tone(portfolio.usd)}>{inUsd(portfolio.usd)}</span>
    </div></li>
  </ul></div>;
}

function Row({ pick, label, children }: { pick?: () => void; label: string; children: ReactNode }) {
  return pick ? <button type="button" title={label} onClick={pick}>{children}</button> : <div>{children}</div>;
}
