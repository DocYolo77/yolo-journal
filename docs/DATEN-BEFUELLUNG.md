# Datenbefüllung für das Yolo Journal

Anleitung für das Modell (zum Beispiel ChatGPT, Claude Sonnet oder Haiku), das täglich die Review-Daten für das Yolo Journal erstellt und die Exporte ausliest. Lies sie einmal ganz, bevor du ein Paket baust. Die Regeln gelten wörtlich.

Technische Quelle der Wahrheit für das Format ist `web/src/lib/review-package.ts` (Funktion `parsePack`). Wenn diese Anleitung und der Code sich widersprechen, gilt der Code.

---

## 1. Die sieben Grundregeln

1. **Nichts erfinden.** Jeder Wert stammt aus IBKR oder einer Kursdatenquelle. Fehlt ein Wert, lass das Feld weg. Schreibe nie `0`, `null` oder eine Schätzung als Ersatz (Ausnahme: `positions: null`, siehe unten).
2. **Ein Paket ist ein vollständiger Tagesstand.** Jedes neue Paket enthält wieder alle Fills, Positionen und Charts, nicht nur das, was seit dem letzten Paket neu ist. Die App zeigt immer nur das zuletzt importierte Paket.
3. **Der Handelstag ist New York.** `day` ist das Datum der US-Session (America/New_York), nicht das deutsche Datum.
4. **Zeitstempel von Fills in UTC**, ISO-Format mit `Z` oder Offset, zum Beispiel `2026-12-18T15:26:49.000Z`. Kerzen haben ihren Startzeitpunkt in Unix-Millisekunden.
5. **Konto in USD, BASE-Zeile.** Der IBKR-Wert in der BASE-Zeile ist das echte USD-Konto. Die separat gezeigte, höhere "USD"-Zeile ist eine doppelte Umrechnung und wird nie verwendet.
6. **Keine Journaltexte schreiben.** Das Paket enthält nur Broker- und Kursdaten. Watchlist, Pläne, Notizen, Noten, Shadowlist-Entscheidungen und Fokus trägt Phil selbst ein. Diese Felder rührst du nicht an und erfindest sie nicht.
7. **Maximal 800 KB pro Datei.** Wird die Datei größer, kürze zuerst die Tageskerzen auf 100 Sessions und lass Vor- und Nachbörsen-Kerzen bei m5 weg.

Was die App selbst berechnet und du deshalb **nicht** lieferst: R-Multiples, Prozent vom Konto, Heat, Traktion, Entry-Check (`entryChecks`), Signal-Ergebnisse, RVOL, Wochenstatistik.

---

## 2. Täglicher Ablauf

| Zeitpunkt | Was du lieferst | Besonderheit |
|---|---|---|
| Während der Session (optional) | Paket mit aktuellem Stand | `asOf` liegt vor 16:00 Uhr New York. Kein `closingNlvUsd`. |
| Nach Handelsschluss (Pflicht) | Paket mit Schlussstand | `asOf` liegt um oder nach 16:00 Uhr New York, mit `closingNlvUsd`. Erst damit rechnet die App den Entry-Check der Watchlist und lädt fehlende Kurse nach. |

Phil importiert die Datei im Daily Review des passenden Tages über "Review-Daten importieren" oder fügt das JSON mit Strg+V ein. Ein Paket mit älterem `asOf` als das schon gespeicherte wird abgelehnt. Ein identisches Paket wird übersprungen.

Wochenenden und NYSE-Feiertage haben kein Daily Review. Für diese Tage baust du kein Paket. Die Feiertagsliste steht in `web/src/lib/trade-date.ts` (`MARKET_HOLIDAYS`).

---

## 3. Das Paketformat (Version 1)

Eine JSON-Datei, ein Objekt. Pflichtfelder sind fett.

| Feld | Typ | Bedeutung und Regeln |
|---|---|---|
| **`version`** | Zahl | Immer `1`. |
| **`day`** | Text | Handelstag `YYYY-MM-DD` (New York). Muss dem geöffneten Daily Review entsprechen. |
| **`asOf`** | Text | Zeitpunkt des Datenstands als ISO-Zeitstempel, zum Beispiel `2026-12-18T21:44:22+00:00`. Umgerechnet nach New York muss das Datum gleich `day` sein. |
| **`fills`** | Liste | Alle Ausführungen, siehe 3.1. |
| **`charts`** | Objekt | Kerzen je Ticker, siehe 3.3. Darf leer sein (`{}`), ist dann aber fast nutzlos. |
| `positions` | Liste oder `null` | Offene Positionen beim Abruf, siehe 3.2. `null`, wenn du den Bestand nicht abrufen konntest. Eine leere Liste `[]` heißt: keine offenen Positionen. |
| `openingNlvUsd` | Zahl | NLV zum Schluss der vorherigen Session (USD, BASE-Zeile). Fehlt es, nimmt die App den Schlusswert des Vortagspakets. |
| `closingNlvUsd` | Zahl | NLV zum Schluss dieser Session (USD, BASE-Zeile). Nur erlaubt, wenn `asOf` um oder nach 16:00 Uhr New York liegt. |
| `equity` | Objekt | Equity-Index des Jahres, siehe 3.4. Optional. |
| `entryChecks` | — | **Nie liefern.** Die App berechnet ihn selbst. |

### 3.1 `fills`: jede einzelne Ausführung

Liefere alle Ausführungen ab dem ersten Einstieg der ältesten noch offenen Position, mindestens aber die letzten 20 Handelstage. Sonst fehlen der App die Einstiege für R, Traktion und das Weekly.

| Feld | Typ | Regeln |
|---|---|---|
| **`id`** | Text | IBKR-Execution-ID, eindeutig im Paket. Erlaubt: Buchstaben, Ziffern, `_ . : -`, maximal 100 Zeichen. |
| **`order_key`** | Text | IBKR-Order-ID der zugehörigen Order. Gleiche Zeichenregeln. |
| **`symbol`** | Text | Ticker in Großbuchstaben, zum Beispiel `MU`, `BRK.B`. |
| **`stamp`** | Text | Ausführungszeit in UTC (ISO). Darf nicht nach `asOf` liegen. |
| **`qty`** | Zahl | Stückzahl mit Vorzeichen: Kauf positiv, Verkauf negativ, nie `0`. Bruchstücke sind erlaubt. |
| **`price`** | Zahl | Ausführungspreis in USD, größer 0. |
| **`fee`** | Zahl | Provision und Gebühren dieser Ausführung als positiver Kostenbetrag in USD, zum Beispiel `0.35`. |
| `realized` | Zahl | Von IBKR gemeldeter realisierter Gewinn oder Verlust dieser Ausführung in USD. |
| `closing` | `true`/`false` | `true`, wenn die Ausführung eine bestehende Position schließt oder reduziert. |
| `ignored` | `true`/`false` | `true` nur für Ausführungen, die nicht zählen sollen (Korrekturen, Fehlbuchungen). Im Zweifel weglassen. |
| `order_type` | Text | IBKR-Ordertyp in Großbuchstaben: `LIMIT`, `MARKET`, `MIDPRICE`, `STOP` und so weiter. |
| `initial_stop` | Zahl | Initialstop beim Einstieg, nur bei eröffnenden Ausführungen. Muss zur Richtung passen (Long: unter dem Preis). Ein einmal gesetzter Initialstop wird nie geändert. Kennst du ihn nicht, lass das Feld weg. Phil trägt ihn dann im Journal nach. |
| `plannedRiskPct` | Zahl | Geplanter Risk State des Einstiegs: `0.25`, `0.5` oder `1` (Prozent vom Konto). Nur wenn Phil ihn genannt hat. |

### 3.2 `positions`: offene Positionen beim Abruf

| Feld | Typ | Regeln |
|---|---|---|
| **`symbol`** | Text | Ticker. |
| **`qty`** | Zahl | Stückzahl mit Vorzeichen (Short negativ). |
| `markPrice` | Zahl | Aktueller Kurs laut IBKR. |
| `unrealizedUsd` | Zahl | Unrealisierter Gewinn oder Verlust in USD. |
| `stopPrice` | Zahl | Preis der aktiven Stop-Order (Status Submitted oder PreSubmitted). |
| `stopReference` | Zahl | Stop-Preis aus einer angehängten IBKR-Stop-Order mit Status **REPLACED**. Diese Orders sind bei IBKR die angehängten Stops und zählen als aktiver Stop. |
| `stopQty` | Zahl | Stückzahl, die der Stop abdeckt, wenn sie kleiner als die Position ist. |
| `stopAtEntry` | `true`/`false` | `true`, wenn der Stop auf Einstand (Breakeven) liegt. |

Stop-Felder nur füllen, wenn pro Symbol genau ein Stop eindeutig zuzuordnen ist. Bei mehreren widersprüchlichen Stops: weglassen.

### 3.3 `charts`: Kerzen je Ticker

Aufbau: `"charts": { "MU": { "daily": [ ... ], "m5": [ ... ] }, "QQQ": { ... } }`

Jede Kerze ist ein Objekt:

| Feld | Regeln |
|---|---|
| **`t`** | Startzeit der Kerze in Unix-Millisekunden (ganze Zahl). |
| **`o`**, **`h`**, **`l`**, **`c`** | Open, High, Low, Close, alle größer 0. `h` ≥ max(o, c), `l` ≤ min(o, c). |
| **`v`** | Volumen, mindestens 0. |
| `vw` | VWAP der Kerze, optional, größer 0. |

Regeln für die Listen:

- Aufsteigend nach `t` sortiert, keine doppelten Zeitpunkte, keine Kerze nach `asOf`.
- **Ungeadjustierte** Kurse, sowohl daily als auch m5.
- `daily`: mindestens 60 Sessions vor `day`, besser 100, plus die Kerze des Tages nach Handelsschluss. Die App braucht 50 vorherige Sessions für RVOL und genug Historie für EMA10, EMA20 und SMA50.
- `m5`: nur Kerzen dieses Handelstages (New York), Startzeit auf volle 5 Minuten (`t` durch 300000 teilbar). Die reguläre Session 09:30–16:00 Uhr sind 78 Kerzen. Vor- und Nachbörse sind erlaubt, aber optional.

Für diese Ticker lieferst du Charts:

1. `QQQ` und `SPY`
2. alle Ticker der Tages-Watchlist im Journal
3. alle Ticker mit Ausführungen an diesem Tag
4. alle offenen Positionen
5. alle Ticker, die in den letzten 5 Sessions gehandelt wurden
6. die Easiest-Money-Ticker des Tages, falls Phil sie genannt hat

Nach Handelsschluss lädt die App fehlende Watchlist-, Positions- und zuletzt gehandelte Ticker selbst nach, wenn ihr Kursdaten-Zugang aktiv ist. Verlass dich nicht darauf.

### 3.4 `equity`: Jahres-Index (optional)

```json
"equity": { "points": [ { "day": "2026-01-01", "value": 100 }, { "day": "2026-01-02", "value": 102.58 } ] }
```

- Index der Kontoentwicklung (IBKR Time-Weighted Return), Jahresstart = 100.
- 2 bis 366 Punkte, Tage streng aufsteigend, alle **vor** `day`, frühestens aus dem Vorjahr.
- Lieber weglassen als einen falschen Index liefern.

---

## 4. Beispiel (gekürzt)

```json
{
  "version": 1,
  "day": "2026-12-18",
  "asOf": "2026-12-18T21:44:22+00:00",
  "openingNlvUsd": 3331.41,
  "closingNlvUsd": 3371.13,
  "fills": [
    { "id": "0002e92a.6b25590e.01.01", "order_key": "517703762", "symbol": "MU",
      "stamp": "2026-12-18T15:26:49.000Z", "qty": 1, "price": 776.375, "fee": 0.35,
      "realized": 0, "closing": false, "order_type": "MIDPRICE", "initial_stop": 767.6 },
    { "id": "00030e5e.703eb048.01.01", "order_key": "517703778", "symbol": "MU",
      "stamp": "2026-12-18T15:32:28.000Z", "qty": -1, "price": 767.58, "fee": 0.37,
      "realized": -9.51, "closing": true, "order_type": "STOP" }
  ],
  "positions": [
    { "symbol": "ZS", "qty": 1, "markPrice": 284.32, "unrealizedUsd": 13.64, "stopReference": 262 }
  ],
  "charts": {
    "MU": {
      "daily": [ { "t": 1797559200000, "o": 797.88, "h": 812.74, "l": 764.38, "c": 806.37, "v": 69774415 } ],
      "m5": [ { "t": 1797604200000, "o": 776.1, "h": 777.0, "l": 775.2, "c": 776.4, "v": 51234 } ]
    }
  }
}
```

---

## 5. Prüfliste vor dem Import

- [ ] `version` ist 1, `day` ist der New-York-Handelstag und kein Wochenende oder Feiertag.
- [ ] `asOf` liegt am selben New-York-Tag. `closingNlvUsd` nur bei `asOf` ab 16:00 Uhr New York.
- [ ] Jede Fill-`id` kommt nur einmal vor. Verkäufe haben negative `qty`. `fee` ist positiv.
- [ ] Kein Fill und keine Kerze liegt nach `asOf`.
- [ ] Kerzen sind aufsteigend, ungeadjustiert, m5 nur vom Handelstag.
- [ ] NLV stammt aus der BASE-Zeile in USD.
- [ ] Keine erfundenen Werte, keine Journaltexte, kein `entryChecks`.
- [ ] Datei kleiner als 800 KB.

### Prüfung beim Import (seit 19.12.2026)

Die App prüft jedes Paket vollständig, bevor etwas gespeichert wird. Gespeichert wird erst mit "Import bestätigen".

- **Fehler (rot, Paket abgelehnt):** Die App listet alle Fehler auf einmal, jeweils mit der Stelle im JSON, zum Beispiel `fills[0] (MU): qty fehlt oder ist 0` oder `charts.S.m5[3]: nicht auf dem 5-Minuten-Raster (insgesamt 2 fehlerhafte Kerzen)`. Korrigiere genau diese Stellen und baue das Paket neu. Rate keine Werte.
- **Hinweise (gelb, Paket gültig):** Lücken, die das Review stillschweigend schwächen. Das Paket kann trotzdem importiert werden. Schließe die Lücke, wenn die Daten vorhanden sind.

| Hinweis | Bedeutung |
|---|---|
| Einstiege ohne `initial_stop` | Für diese Trades gibt es kein R, bis der Stop nachgetragen ist. Stop aus der IBKR-Order übernehmen, wenn vorhanden. |
| Schluss ohne Einstieg in der Historie | Die Fills-Historie reicht nicht weit genug zurück. Ältere Fills des Tickers mitliefern. |
| Kein Chartsatz / keine m5-Kerzen für gehandelte Ticker | Das Replay fällt auf den Massive-Fallback zurück. Kerzen mitliefern. |
| Weniger als 51 Tageskerzen | RVOL lässt sich nicht berechnen. Bei jungen Aktien (IPO) normal. |
| Datenstand vor Börsenschluss | Der Tag ist noch nicht vollständig; später ein neueres Paket importieren. |
| `closingNlvUsd` / `openingNlvUsd` fehlt | Tages-% und Monatsrendite bleiben unvollständig. |
| `equity` fehlt | Equity-Chart und Monatsrendite ohne Verlauf. |
| `positions` ist null / offene Position ohne Stop | Heat nicht oder nur teilweise berechenbar. |

### Weitere Meldungen der App

| Meldung | Ursache und Lösung |
|---|---|
| "Falscher Handelstag: day ist …, geöffnet ist …" | `day` passt nicht zum geöffneten Daily Review. |
| "Keine gültige JSON-Datei (…)" | JSON-Syntaxfehler, zum Beispiel ein Komma zu viel. Die Klammer nennt die Stelle. |
| "Datei zu groß (max. 800 KB)." | Kerzen kürzen, siehe Grundregel 7. |
| "Ein neuerer Datenstand ist bereits vorhanden." | Es gibt schon ein Paket mit späterem `asOf`. Nur neuere Stände importieren. |
| "Bereits importiert." | Dasselbe Paket wurde schon gespeichert. Nichts zu tun. |

---

## 6. Exporte auslesen

Im Daily und im Weekly gibt es "Für Claude kopieren" (Markdown) und im Daily zusätzlich einen JSON-Export. Leere Felder fehlen im Export. Interpretiere nichts hinein, was nicht dasteht.

### Daily-Markdown, Reihenfolge der Abschnitte

1. Risk Assessment, Plan, Persönliche Lage, Trades, Portfolio Management, Fazit, Guardrails und weitere Textfelder: Phils eigene Einträge.
2. `## Performance`: von der App berechnete Kennzahlen.
3. `## Shadowlist`: eine Zeile je Watchlist-Ticker, Aufbau `- TICKER: Entscheidung (Grund; Notiz) · Signal · RVOL x,y`.
4. `## IBKR`: Zusammenfassung der Ausführungen und Bestände.

### Begriffe, die du exakt so verwenden sollst

- **Trade-R** = Ergebnis des Trades ÷ Initialrisiko beim Einstieg. Das Initialrisiko ist fix und ändert sich nie mehr.
- **% vom Konto** = Ergebnis ÷ Tagesbasis. Die Tagesbasis ist der NLV-Schluss der vorherigen Session.
- **Heat** = Abstand vom aktuellen Kurs zum aktiven Stop. IBKR-Stops mit Status REPLACED zählen als aktive Stops.
- **RVOL** = Volumen der Session ÷ durchschnittliches Volumen der 50 vorherigen Sessions (Swing-Data-Methode, Tageschart). Ab 1,5 gilt es als erhöht und ist im Chart grün (Tag schloss höher) oder rot (Tag schloss tiefer) markiert. "laufend" heißt: Paket vor Handelsschluss, Volumen noch unvollständig.
- **Shadowlist-Entscheidung** (klickt nur Phil): `Gehandelt` (aus den Fills), `Verpasst` (unbewusst ausgelassen), `Skip` (bewusst ausgelassen).
- **Signal** (berechnet die App): `Signal hielt` (ein Entry-Modell triggerte und der Stop hielt), `Signal gescheitert` (alle Trigger wurden ausgestoppt), `Kein Signal`, `Kein Check` (Daten unvollständig).
- **Ticker-Slots** = Anzahl neuer Ticker am Tag (Re-Entries und Adds zählen nicht). Richtzahl 3. Phil legt vor der Session optional einen eigenen Plan fest (`Ticker-Plan heute: max. N` im Daily-Export). Über dem eigenen Plan = Bruch einer in Ruhe getroffenen Entscheidung, über 3 ohne Planbruch = Hinweis.
- **Trade-Noten** (vergibt nur Phil, A–D): Selektion (der richtige Name), Timing (der richtige Tag im Daily-Chart, einschließlich Form der EMAs: geclustert oder auseinanderlaufend), Entry (der richtige Moment am Tag, m5), Management (alles nach dem Fill).
- **Plan gegen Tat** (berechnet die App, steht im Weekly-Export oben in `## 4 · Trade-Karten`) = der Execution Gap der Woche am Verhalten gemessen: Einstiege in Ticker der Tages-Watchlist gegen Einstiege in Ticker, die am selben Tag nicht darauf standen, jeweils mit Trefferquote der geschlossenen Einstiege und realisiertem USD-Ergebnis. Tage ohne Watchlist zählen nicht. Eine Woche ist eine kleine Stichprobe, daraus keine Regeländerung ableiten.
- **Weekly-Tageszellen**: Buchstabe der Entscheidung plus Signalsymbol, zum Beispiel `S×` = Skip und das Signal scheiterte (Skip bestätigt), `V+` = verpasst und das Signal hielt (echte verpasste Chance). Legende: G gehandelt, V verpasst, S Skip, + Signal hielt, × gescheitert, – kein Signal, ? kein Check, · nicht auf der Tages-Watchlist.

Rechne R und Prozentwerte nicht selbst neu, wenn sie im Export stehen. Übernimm die Werte der App. Fehlt ein Wert, sag, dass er fehlt.

---

## 7. Was du nie tust

- Keine Pakete oder Kontodaten ins Git-Repository legen.
- Keinen IBKR-Flex-Abruf einbauen oder anstoßen. Er war unzuverlässig und ist abgeschaltet.
- Keine Journalfelder, Noten, Shadowlist-Entscheidungen oder Gründe erfinden.
- Keinen gesetzten `initial_stop` ändern.
- Keine Werte aus der doppelt umgerechneten "USD"-Zeile von IBKR verwenden.
