import { Fragment, type ReactNode } from "react";
import { parseInline, parseRichText, type Block } from "@/lib/rich-text";

const numeric = /^(?:[+−–-]?\s?[\d.,]+\s?(?:%|R|USD|\$|€|x|×)?|n\. ?v\.|—|–|)$/;

function Line({ text }: { text: string }): ReactNode {
  return parseInline(text).map((part, i) => {
    const content = part.code ? <code>{part.text}</code> : part.text;
    const styled = part.bold && part.italic ? <strong><em>{content}</em></strong> : part.bold ? <strong>{content}</strong> : part.italic ? <em>{content}</em> : content;
    return part.href
      ? <a key={i} className="review-link" href={part.href} {...(part.href.startsWith("/") ? {} : { target: "_blank", rel: "noreferrer noopener" })}>{styled}</a>
      : <Fragment key={i}>{styled}</Fragment>;
  });
}

function BlockView({ block }: { block: Block }) {
  switch (block.kind) {
    case "heading": return block.level === 1 ? <h3><Line text={block.text} /></h3> : <h4><Line text={block.text} /></h4>;
    case "rule": return <hr />;
    case "code": return <pre>{block.text}</pre>;
    case "quote": return <blockquote>{block.blocks.map((inner, i) => <BlockView key={i} block={inner} />)}</blockquote>;
    case "list": {
      const items = block.items.map((entry, i) => <li key={i}><Line text={entry.text} />{entry.children.map((inner, j) => <BlockView key={j} block={inner} />)}</li>);
      return block.ordered ? <ol start={block.start}>{items}</ol> : <ul>{items}</ul>;
    }
    case "table": {
      // A column of figures reads right-aligned, everything else left.
      const right = block.head.map((_, i) => block.rows.some((row) => row[i]) && block.rows.every((row) => numeric.test(row[i].replace(/\*\*/g, ""))));
      return <div className="rich-table"><table>
        <thead><tr>{block.head.map((cell, i) => <th key={i} scope="col" data-right={right[i] || undefined}><Line text={cell} /></th>)}</tr></thead>
        <tbody>{block.rows.map((row, i) => <tr key={i}>{row.map((cell, j) => <td key={j} data-right={right[j] || undefined}><Line text={cell} /></td>)}</tr>)}</tbody>
      </table></div>;
    }
    // A ticker standing alone on its line heads the lines below it.
    case "text": return <p>{block.lines.map((line, i) => <Fragment key={i}>{i > 0 && <br />}
      {block.lines.length > 1 && /^[A-Z]{1,5}$/.test(line) ? <strong>{line}</strong> : <Line text={line} />}</Fragment>)}</p>;
  }
}

/** Pasted or typed text, set as text: headings, lists, tables. Never raw markup. */
export function RichText({ text, className }: { text: string; className?: string }) {
  return <div className={className ? `rich ${className}` : "rich"}>{parseRichText(text).map((block, i) => <BlockView key={i} block={block} />)}</div>;
}
