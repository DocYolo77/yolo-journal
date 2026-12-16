"use client";
import { useState, useRef } from "react";
import { parsePack, maxBytes, type Pack } from "@/lib/review-package";
import { uploadPackage } from "@/app/daily-review/feeds";
import { eastern, type Snapshot } from "@/lib/review-engine";
export function PackageImport({
  day,
  snapshot,
  done,
}: {
  day: string;
  snapshot: Snapshot;
  done: () => void;
}) {
  const [candidate, set] = useState<Pack | null>(null),
    [msg, status] = useState(""),
    [busy, lock] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  async function read(file?: File) {
    if (!file || busy) return;
    lock(true);
    set(null);
    status("");
    try {
      if (file.size > maxBytes) throw Error("Maximal 800 KB.");
      set(parsePack(await file.text(), day));
    } catch (e) {
      status(e instanceof Error ? e.message : "Datei nicht lesbar.");
    } finally {
      lock(false);
    }
  }
  async function save() {
    if (!candidate || busy) return;
    lock(true);
    try {
      const message = await uploadPackage(day, JSON.stringify(candidate));
      status(message);
      if (["Import gespeichert.", "Bereits importiert."].includes(message)) {
        set(null);
        done();
      }
    } catch {
      status("Import nicht bestätigt. Bitte Verbindung und Anmeldung prüfen.");
    } finally {
      lock(false);
    }
  }
  const p = snapshot.local;
  const dayFills =
    candidate?.fills.filter((f) => eastern(f.stamp).startsWith(day)) ?? [];
  const booked =
    snapshot.events.length &&
    snapshot.events.every((e) => e.realized !== undefined)
      ? snapshot.events.reduce((sum, e) => sum + (e.realized ?? 0), 0)
      : null;
  return (
    <div
      className="my-3 rounded-lg border border-dashed border-stone-500 p-3"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        void read(e.dataTransfer.files[0]);
      }}
    >
      <div className="controls">
        <button
          type="button"
          disabled={busy}
          onClick={() => input.current?.click()}
        >
          Review-Daten importieren
        </button>
        <input
          aria-label="JSON einf�gen"
          placeholder="oder JSON mit Strg+V einf�gen"
          className="rounded border border-stone-400 p-2 w-72"
          disabled={busy}
          onPaste={(e)=>{
            e.preventDefault();
            void read(new File([e.clipboardData.getData("text/plain")],"review.json"));
          }}
        />
        <input
          hidden
          ref={input}
          type="file"
          accept=".json,application/json"
          onChange={(e) => {
            void read(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <small>JSON hier ablegen · Texte bleiben erhalten</small>
      </div>
      {candidate && (
        <div>
          <p>
            {eastern(candidate.asOf)} ET · {dayFills.length} Tagesfills ·{" "}
            {candidate.fills.length} Fills inkl. Historie ·{" "}
            {Object.keys(candidate.charts).length} Chartsätze
          </p>
          <p>{[...new Set(dayFills.map((f) => f.symbol))].join(" · ")}</p>
          {p && (
            <p>
              Der bisherige Import bleibt im Archiv. Die Anzeige wechselt zum
              neuen Stand.
            </p>
          )}
          <div className="controls">
            <button type="button" disabled={busy} onClick={save}>
              Import bestätigen
            </button>
            <button type="button" disabled={busy} onClick={() => set(null)}>
              Abbrechen
            </button>
          </div>
        </div>
      )}
      <div role="status">{busy ? "Bitte warten …" : msg}</div>
      {p && (
        <small>
          {booked !== null && <>IBKR realisiert · {booked.toFixed(2)} USD · </>}
          Offene Bestände beim Abruf ·{" "}
          {p.positions
            ?.map(
              (x) =>
                x.symbol +
                " " +
                (x.qty > 0 ? "Long " : "Short ") +
                Math.abs(x.qty),
            )
            .join(" · ") || (p.positions ? "keine" : "unbekannt")}
        </small>
      )}
    </div>
  );
}
