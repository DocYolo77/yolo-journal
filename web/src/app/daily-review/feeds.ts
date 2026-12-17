"use server";
import { getSupabaseAuthServerClient } from "@/lib/supabase/auth-server";
import { compute, eastern, type Snapshot } from "@/lib/review-engine";
import { parseEquity, parsePack, type Pack } from "@/lib/review-package";
import { createHash } from "node:crypto";
async function latest(day: string) {
  const db = await getSupabaseAuthServerClient();
  const { data, error } = await db
    .from("review_packages")
    .select("payload,digest")
    .eq("day", day)
    .order("imported_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw Error("Importarchiv nicht erreichbar");
  return data
    ? {
        pack: parsePack(JSON.stringify(data.payload), day),
        digest: data.digest,
      }
    : null;
}
export async function uploadPackage(day: string, raw: string) {
  let pack: Pack;
  try {
    pack = parsePack(raw, day);
  } catch {
    return "Ungültige Datei oder falscher Handelstag.";
  }
  const db = await getSupabaseAuthServerClient();
  const digest = createHash("sha256")
    .update(JSON.stringify(pack))
    .digest("hex");
  const current = await latest(day);
  if (current?.digest === digest) return "Bereits importiert.";
  if (current && Date.parse(current.pack.asOf) > Date.parse(pack.asOf))
    return "Ein neuerer Datenstand ist bereits vorhanden.";
  const { error } = await db
    .from("review_packages")
    .insert({ day, payload: pack, digest });
  return error
    ? error.code === "23505"
      ? "Bereits im Archiv."
      : "Import fehlgeschlagen. Anmeldung und Migration prüfen."
    : "Import gespeichert.";
}
export async function broker(day: string): Promise<Snapshot> {
  const current = await latest(day);
  let equity = current?.pack.equity;
  if (!equity) {
    const db = await getSupabaseAuthServerClient();
    const { data } = await db
      .from("review_packages")
      .select("equity:payload->equity")
      .gte("day", day.slice(0, 4) + "-01-01")
      .lte("day", day)
      .not("payload->equity", "is", "null")
      .order("day", { ascending: false })
      .order("imported_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    equity = parseEquity(data?.equity, day);
  }
  if (!current)
    return {
      ...compute([], day),
      equity,
      notice: "Noch kein lokaler Import für diesen Tag.",
    };
  const { pack } = current;
  const result = compute(pack.fills, day);
  const missing = [...new Set(result.events.map((f) => f.symbol))].filter(
    (s) => !pack.charts[s]?.daily.length || !pack.charts[s]?.m5.length,
  );
  return {
    ...result,
    equity,
    local: pack,
    notice:
      "IBKR · lokaler Import · Stand " +
      eastern(pack.asOf) +
      " ET" +
      (result.incomplete ? " · Historie unvollständig" : "") +
      (missing.length
        ? " · Charts unvollständig für " + missing.join(", ")
        : ""),
  };
}
