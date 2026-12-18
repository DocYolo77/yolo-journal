import type { Snapshot } from "@/lib/review-engine";

// IBKR order types verified for packages imported before this field existed.
const archivedStops = new Set(["1060062066", "1060062067", "1060062313", "1060062314", "1060062321", "1060062350", "1060062632", "1060062633", "1060062636", "1060062637", "1458605723", "1458605724", "1458605753", "1458605754", "1458605770", "1458605774", "1458605775", "1465616487", "1609364094", "1609364106", "1751000123", "1751000124", "1751000202", "1751000203", "1996612230", "1996612231", "1996612511", "1996612512", "375269164", "375269165", "375269633", "375269634", "517703778", "586808368"]);

export function weeklyExitLabel(event: Snapshot["events"][number]) {
  const stop = event.order_type ? /^STOP|^STP/.test(event.order_type) : archivedStops.has(event.order_key);
  return stop && event.closedEntries.length ? "Stop-Out" : event.action;
}
