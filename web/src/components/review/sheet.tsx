import type { ReactNode } from "react";
import { RichText } from "./rich-text";
import { richPreview } from "@/lib/rich-text";

// The reading view of a finished review: one sheet with a text column and a
// column of facts, separated by hairlines. Empty parts simply do not appear.
export function Sheet({ main, side, wide }: { main: ReactNode; side: ReactNode; wide?: ReactNode }) {
  return <div className="sheet-frame"><article className="sheet">
    <div className="sheet-main">{main}</div>
    <aside className="sheet-side">{side}</aside>
    {wide && <div className="sheet-wide">{wide}</div>}
  </article></div>;
}

export function SheetPart({ id, title, aside, children }: { id?: string; title: string; aside?: ReactNode; children: ReactNode }) {
  return <div id={id} className="sheet-part">
    <h2>{title}{aside && <small>{aside}</small>}</h2>
    {children}
  </div>;
}

/** Label and text; nothing at all when the text is empty. */
export function SheetNote({ label, text, className }: { label?: string; text: string | null | undefined; className?: string }) {
  if (!text?.trim()) return null;
  return <div className={className ? `sheet-note ${className}` : "sheet-note"}>
    {label && <h3>{label}</h3>}
    <RichText text={text} />
  </div>;
}

/** Long text (coaching, a detailed plan), folded behind its first sentences. */
export function SheetFold({ id, title, text }: { id?: string; title: string; text: string | null | undefined }) {
  if (!text?.trim()) return null;
  return <div id={id} className="sheet-part">
    <details className="sheet-fold">
      <summary><h2>{title}</h2><p>{richPreview(text)}</p><span aria-hidden="true" /></summary>
      <RichText text={text} />
    </details>
  </div>;
}
