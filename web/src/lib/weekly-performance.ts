export const JUNE_FIRST_WEEK = {
  days: [
    ["01.06.", "+163,44", "Loser −1,08R · Partials +4,71R", "Partials bei TWLO, STX, NBIS, ARM und CRDO"],
    ["02.06.", "+3,54", "BE −0,30R · NVDA +0,41R", "Peak-Tag, nahezu ausgeglichen"],
    ["03.06.", "−81,92", "−1,64R", "MXL, VRT und BE-Reste am Korrekturtag"],
    ["04.06.", "+281,38", "+5,67R", "CRWD-Close (+318 USD) war der größte Treiber"],
    ["05.06.", "−23,80", "−2,42R", "PS, NBIS und CRDO am Defensivtag"],
    ["Woche", "+342,64", "Stark positiv realisiert", "Getragen vom CRWD-Close"],
  ],
  metrics: [
    ["Realisiert gesamt", "+342,64 USD", "CRWD-Close +318 USD"],
    ["Frische Trades isoliert", "Klar negativ", "BE, INTC, MXL, VRT, PS und GLW"],
    ["YTD-Peak (02.06.)", "+87 % · NLV ca. 7.079 USD", "Allzeithoch des Kontos"],
    ["NLV-Verlauf", "ca. 7.079 → 6.527 USD, danach fallend", "Beginn des Drawdowns bis 13.06."],
    ["QQQ ATR-Extension zum SMA50 (03.06.)", "+9,76×", "Extrem, Override-Schwelle überschritten"],
    ["Self-Grade-Verlauf", "1 · 2− · 2− · 3 · 4", "Verschlechterung im Drawdown"],
    ["CRWD-Gesamttrade", "+9,18R bei 26R MFE", "Rund 35 % der MFE realisiert"],
  ],
};
export const DECEMBER_THIRD_WEEK = {
  asOf: "18.12.2026 · letzter Fill 11:11 ET",
  days: [
    ["14.12.", "−9,88", "−9,88", "0,00", "SNOW und PLTR; ALAB teilweise gegengewichtet"],
    ["15.12.", "−16,24", "−16,24", "0,00", "NET, PANW, NTSK und PLTR; CRWD und SKHY federten ab"],
    ["16.12.", "−44,51", "−44,51", "0,00", "NTSK, PANW und ANT; dazu Rückkäufe bei ALAB und SKHY"],
    ["17.12.", "−18,02", "−5,68", "−12,34", "ANT aus der laufenden Woche; MRNA aus dem Vorwochenbestand"],
    ["18.12.", "−9,51", "−9,51", "0,00", "Realisierter MU-Stop; der anschließende MU-Entry war noch offen"],
    ["Woche", "−98,17", "−85,83", "−12,34", "Stand des Brokerabrufs, Freitag vorläufig"],
  ],
};
export const DECEMBER_PERFORMANCE_HEADERS = ["Tag", "IBKR realisiert (USD)", "Diese Woche eröffnet (USD)", "Vorwochenbestand (USD)", "Kern-Treiber"];
export const DECEMBER_PERFORMANCE_NOTE = "Frisch zählt nach Einstiegswoche. Teilverkäufe und Exits aus dieser Woche eröffneten Positionen bleiben dieser Gruppe zugeordnet. Zuordnung nach chronologischen Einstiegslosen. Provisionen werden nicht erneut vom gemeldeten IBKR-Ergebnis abgezogen. Offene Gewinne oder Verluste sind nicht enthalten.";
export const DECEMBER_BROKER_SNAPSHOT = {
  cashBalance: -98.168667,
  gains: 17.641119,
  losses: -115.809786,
  unrealized: 37.15213832,
  fills: 56,
  orders: 43,
  portfolioR: 35,
  equity: [
    { day: "2026-12-11", value: 3423.054595 },
    { day: "2026-12-14", value: 3455.217432 },
    { day: "2026-12-15", value: 3424.375171 },
    { day: "2026-12-16", value: 3356.286957 },
    { day: "2026-12-17", value: 3331.407618 },
  ],
};
