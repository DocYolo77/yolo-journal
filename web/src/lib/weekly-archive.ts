export type ArchiveSection = "performance" | "market" | "mental" | "trades" | "shadow" | "missed" | "best" | "next" | "source";

const sectionRules: [ArchiveSection, RegExp][] = [
  ["performance", /^(Performance(?: und Risiko|[- ]Kennzahlen)?|Header\s*&\s*Performance.*|Gesamt PnL \/ R|Anzahl Trades|Stats Placeholder)(?:\s*[:.]|$)/i],
  ["market", /^(Markt der Woche|Marktlage in der Woche|Marktumgebung|Market Context|Regime)(?:\s*[:?]|$)/i],
  ["mental", /^(Mentaler Zustand|Mentale Lage|Doing und Being|Demon Finder|Wiederkehrende Muster?|The Bad|Patterns|Was (hat )?nicht (gut )?funktioniert(?: hat)?)(?:\s*[:?.]|$)/i],
  ["trades", /^(Trade[- ]Regrading(?: und verpasste Chancen)?|Trade[- ]Karten|Trade Review|Trades)(?:\s*[:?.]|$)/i],
  ["shadow", /^(Shadowlist(?:-Auswertung)?|Shadow Log)(?:\s*[:?.]|$)/i],
  ["missed", /^(Verpasste Chancen|Missed Opportunities|Was (habe ich|wurde) verpasst)(?:\s*[:?.]|$)/i],
  ["best", /^(Was (hat )?(gut )?funktioniert(?: hat)?|The Good|Positives verstärken|Bester Prozess der Woche)(?:\s*[:?.]|$)/i],
  ["next", /^(Moving Forward|Abschluss|Improvements|A New Hope|Eine Priorit.t f.r die Folgewoche|Eine Verhaltensänderung für nächste Woche|Fokus (für )?nächste Woche)(?:\s*[:?.–—-]|$)/i],
];

export function splitWeeklyArchive(value: string, defaultSection: ArchiveSection = "source") {
  const match = /^(?:Weekly Review aus Discord|PDF-Import) · \d{4}-\d{2}-\d{2}\s*$/m.exec(value);
  const fields: Partial<Record<ArchiveSection, string[]>> = {};
  if (!match) return { editable: value, archive: fields };
  let section = defaultSection;
  for (const raw of value.slice(match.index).split(/\r?\n/)) {
    const line = raw.trim().replace(/^#{1,6}\s+/, "").replace(/^\*\*(.*?)\*\*$/, "$1");
    const next = sectionRules.find(([, rule]) => rule.test(line));
    if (next) section = next[0];
    if (/^(?:PDF-Import|Weekly Review aus Discord) · /.test(line)) section = defaultSection;
    (fields[section] ??= []).push(raw);
  }
  return { editable: value.slice(0, match.index).trimEnd(), archive: fields };
}
