// Small reader for pasted text: the Markdown a coaching chat produces (headings,
// bold, lists, tables, quotes) plus what plain notes bring along (tab-separated
// tables, line breaks that mean something, "1. Titel" as a heading). It only
// decides how text is shown; the stored text is never changed.
export type Block =
  | { kind: "heading"; level: 1 | 2; text: string }
  | { kind: "text"; lines: string[] }
  | { kind: "list"; ordered: boolean; start: number; items: { text: string; children: Block[] }[] }
  | { kind: "table"; head: string[]; rows: string[][] }
  | { kind: "quote"; blocks: Block[] }
  | { kind: "code"; text: string }
  | { kind: "rule" };
export type Inline = { text: string; bold?: boolean; italic?: boolean; code?: boolean; href?: string };

const heading = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/;
const rule = /^\s*([-*_])(\s*\1){2,}\s*$/;
const item = /^(\s*)([-*•–]|\d{1,3}[.)])\s+(\S.*)$/;
const divider = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const indentOf = (line: string) => line.match(/^\s*/)![0].replace(/\t/g, "    ").length;
const cells = (line: string) => line.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim());
const even = (rows: string[][]) => {
  const width = Math.max(...rows.map((row) => row.length));
  return rows.map((row) => [...row, ...Array<string>(width - row.length).fill("")]);
};

export function parseRichText(text: string): Block[] {
  return joinFigures(blocks(text.replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ").split("\n")));
}

// Chats like to set a score as "Execution" and, a paragraph further down, "6/10".
// Label and figure belong on one line; several of them form one short list.
const figure = /^\*\*[^*]{1,9}\*\*$|^[−+–-]?[$€]?\d[\d.,]*\s?(?:%|R|USD|\/\s?\d+)?$/;
function joinFigures(list: Block[]): Block[] {
  const out: Block[] = [];
  let open: string[] | null = null;
  for (let i = 0; i < list.length; i++) {
    const label = list[i], value = list[i + 1];
    if (label.kind === "text" && label.lines.length === 1 && /^[^*]{2,40}[\p{L}\p{N})]$/u.test(label.lines[0])
      && value?.kind === "text" && value.lines.length === 1 && figure.test(value.lines[0])) {
      const line = `${label.lines[0]} ${value.lines[0].startsWith("**") ? value.lines[0] : `**${value.lines[0]}**`}`;
      if (open) open.push(line);
      else out.push({ kind: "text", lines: open = [line] });
      i++;
    } else {
      out.push(label);
      open = null;
    }
  }
  return out;
}

function blocks(lines: string[]): Block[] {
  const out: Block[] = [];
  const next = (from: number) => { let i = from; while (i < lines.length && !lines[i].trim()) i++; return lines[i]; };
  const starts = (i: number) => {
    const line = lines[i];
    return heading.test(line) || rule.test(line) || item.test(line) || /^\s*>/.test(line) || /^\s*```/.test(line)
      || (line.includes("|") && divider.test(lines[i + 1] ?? "") && (lines[i + 1] ?? "").includes("-"))
      || (line.includes("\t") && (lines[i + 1] ?? "").includes("\t") && Boolean(line.trim()));
  };
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    if (/^\s*```/.test(line)) {
      const body: string[] = [];
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) body.push(lines[i]);
      i++;
      out.push({ kind: "code", text: body.join("\n") });
      continue;
    }
    const title = line.match(heading);
    if (title) {
      const text = title[2].replace(/\*\*|__/g, "").trim();
      // "# 12" or "# −1,40 %" is a figure in large type, not the title of a section.
      out.push(/\p{L}{3}/u.test(text) ? { kind: "heading", level: title[1].length <= 2 ? 1 : 2, text } : { kind: "text", lines: [`**${text}**`] });
      i++;
      continue;
    }
    if (rule.test(line)) { out.push({ kind: "rule" }); i++; continue; }
    if (line.includes("|") && divider.test(lines[i + 1] ?? "") && (lines[i + 1] ?? "").includes("-")) {
      const rows = [cells(line)];
      for (i += 2; i < lines.length && lines[i].includes("|") && lines[i].trim(); i++) rows.push(cells(lines[i]));
      const [head, ...rest] = even(rows);
      out.push({ kind: "table", head, rows: rest });
      continue;
    }
    if (line.includes("\t") && (lines[i + 1] ?? "").includes("\t")) {
      const rows: string[][] = [];
      for (; i < lines.length && lines[i].includes("\t") && lines[i].trim(); i++) rows.push(lines[i].split("\t").map((cell) => cell.trim()));
      const [head, ...rest] = even(rows);
      out.push({ kind: "table", head, rows: rest });
      continue;
    }
    if (/^\s*>/.test(line)) {
      const body: string[] = [];
      for (; i < lines.length && /^\s*>/.test(lines[i]); i++) body.push(lines[i].replace(/^\s*>\s?/, ""));
      out.push({ kind: "quote", blocks: blocks(body) });
      continue;
    }
    const first = line.match(item);
    if (first) {
      const ordered = /\d/.test(first[2]);
      // "1. Market Read" followed by its own content is a heading, not a list of one.
      const following = next(i + 1)?.match(item);
      const alone = ordered && !first[1] && !(following && /\d/.test(following[2])) && !(following && following[1].length >= 2);
      if (alone && first[3].length <= 80 && !/[.!?;,]$/.test(first[3]) && next(i + 1) !== undefined) {
        out.push({ kind: "heading", level: 2, text: `${first[2]} ${first[3].replace(/\*\*|__/g, "")}` });
        i++;
        continue;
      }
      const base = indentOf(line);
      const list: Extract<Block, { kind: "list" }> = { kind: "list", ordered, start: ordered ? parseInt(first[2], 10) : 1, items: [] };
      while (i < lines.length) {
        const current = lines[i];
        if (!current.trim()) {
          const upcoming = next(i);
          const again = upcoming?.match(item);
          if (!again || indentOf(upcoming) < base || (indentOf(upcoming) === base && /\d/.test(again[2]) !== ordered)) break;
          i++;
          continue;
        }
        const match = current.match(item);
        const indent = indentOf(current);
        if (match && indent <= base + 1 && indent >= base) {
          if (/\d/.test(match[2]) !== ordered) break;
          list.items.push({ text: match[3], children: [] });
          i++;
        } else if (indent > base + 1 && list.items.length) {
          const inner: string[] = [];
          for (; i < lines.length && (!lines[i].trim() ? next(i) !== undefined && indentOf(next(i)) > base + 1 : indentOf(lines[i]) > base + 1); i++) inner.push(lines[i].slice(Math.min(indentOf(lines[i]), base + 2)));
          list.items.at(-1)!.children.push(...blocks(inner));
        } else break;
      }
      out.push(list);
      continue;
    }
    const paragraph: string[] = [];
    for (; i < lines.length && lines[i].trim() && (!paragraph.length || !starts(i)); i++) paragraph.push(lines[i].trim());
    out.push({ kind: "text", lines: paragraph });
  }
  return out;
}

const token = /\*\*(?=\S)(.+?\*?)\*\*|(?<![\w*])\*(?=[^\s*])([^*]*[^\s*])\*(?![\w*])|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^\s)]+|\/[^\s)]*)\)|(https?:\/\/[^\s<>)]*[^\s<>).,;:!?])/g;
const unescape = (text: string) => text.replace(/\\([\\`*_{}[\]()#+\-.!|>~])/g, "$1");

export function parseInline(text: string, style: Omit<Inline, "text"> = {}): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const match of text.matchAll(token)) {
    if (match.index > last) out.push({ ...style, text: unescape(text.slice(last, match.index)) });
    last = match.index + match[0].length;
    if (match[1] !== undefined) out.push(...parseInline(match[1], { ...style, bold: true }));
    else if (match[2] !== undefined) out.push(...parseInline(match[2], { ...style, italic: true }));
    else if (match[3] !== undefined) out.push({ ...style, code: true, text: match[3] });
    else if (match[4] !== undefined) out.push({ ...style, text: match[4], href: match[5] });
    else out.push({ ...style, text: match[6].replace(/^https?:\/\/(www\.)?/, ""), href: match[6] });
  }
  if (last < text.length) out.push({ ...style, text: unescape(text.slice(last)) });
  return out;
}

const flat = (list: Block[]): string => list.map((block) => block.kind === "text" ? block.lines.join(" ")
  : block.kind === "heading" || block.kind === "code" ? block.text
  : block.kind === "list" ? block.items.map((entry) => `${entry.text} ${flat(entry.children)}`).join(" ")
  : block.kind === "quote" ? flat(block.blocks) : "").join(" ");
const bare = (text: string) => parseInline(text).map((part) => part.text).join("").replace(/\s+/g, " ").trim();

/** One line without markup, for folded chapters. Starts after the first heading if there is one. */
export function richPreview(text: string): string {
  const list = parseRichText(text);
  const start = list.findIndex((block) => block.kind === "heading");
  return bare(flat(list.slice(start + 1).filter((block) => block.kind !== "heading"))) || bare(flat(list));
}
