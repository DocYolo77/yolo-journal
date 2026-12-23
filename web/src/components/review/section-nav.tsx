"use client";

import { useEffect, useState, type ReactNode } from "react";
import { openChapter } from "./chapter";

export type NavChapter = { id: string; label: string; done?: boolean; auto?: boolean; optional?: boolean };
/** `short` replaces the label on the phone, where all phases share one line. */
export type NavTab = { label: string; short?: string; done: number; total: number };

// Sticky bar that rides along while scrolling: phase tabs (with their own
// progress), the chapters of the active phase as jump chips with a status
// dot, and one overall progress bar. Gives a long review page an outline
// you can always see, instead of a wall of identical boxes.
export function SectionNav({
  label,
  tabs,
  activeTab,
  onTab,
  chapters,
  right,
  plain = false,
}: {
  label: string;
  tabs?: NavTab[];
  activeTab?: number;
  onTab?: (index: number) => void;
  chapters: NavChapter[];
  right?: ReactNode;
  /** Reading view: the chips only jump, there is nothing left to fill in. */
  plain?: boolean;
}) {
  const [current, setCurrent] = useState<string | null>(null);
  const ids = chapters.map((chapter) => chapter.id).join("|");

  useEffect(() => {
    const targets = ids.split("|").map((id) => document.getElementById(id)).filter((node): node is HTMLElement => Boolean(node));
    if (!targets.length || typeof IntersectionObserver === "undefined") return;
    const visible = new Map<string, number>();
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) visible.set(entry.target.id, entry.boundingClientRect.top);
        else visible.delete(entry.target.id);
      }
      const first = [...visible.entries()].sort((a, b) => a[1] - b[1])[0];
      if (first) setCurrent(first[0]);
    }, { rootMargin: "-130px 0px -55% 0px" });
    targets.forEach((target) => observer.observe(target));
    return () => observer.disconnect();
  }, [ids, activeTab]);

  const counted = chapters.filter((chapter) => !chapter.auto && !chapter.optional);
  const done = counted.filter((chapter) => chapter.done).length;
  const total = counted.length;

  function jump(id: string) {
    openChapter(id);
    const fold = document.getElementById(id)?.querySelector("details.sheet-fold");
    if (fold instanceof HTMLDetailsElement) fold.open = true;
    requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  const outline = chapters.length > 0 && <>
    {!plain && <div className="review-progress" role="img" aria-label={`${done} von ${total} Abschnitten ausgefüllt`}>
      <i style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
    </div>}
    <div className="review-chips">
      {chapters.map((chapter) => (
        <button key={chapter.id} type="button" className="review-chip" aria-current={current === chapter.id ? "true" : undefined}
          data-done={chapter.done ? "true" : undefined} data-auto={chapter.auto || (chapter.optional && !chapter.done) ? "true" : undefined} onClick={() => jump(chapter.id)}>
          {!plain && <span className="review-dot" aria-hidden="true" />}
          {chapter.label}
        </button>
      ))}
    </div>
  </>;

  // Without phase tabs one line is enough: the chapters sit next to the buttons.
  if (!tabs) return (
    <nav className="review-nav" aria-label={label}>
      <div className="review-nav-row review-nav-chapters">
        {outline}
        <div className="review-nav-right">{right}</div>
      </div>
    </nav>
  );
  return (
    <nav className="review-nav" aria-label={label}>
      <div className="review-nav-row">
        <div className="review-tabs" role="tablist" aria-label="Phasen">
          {tabs.map((tab, index) => (
            <button key={tab.label} type="button" role="tab" aria-selected={activeTab === index} onClick={() => onTab?.(index)}>
              <span data-long={tab.short ? "" : undefined}>{tab.label}</span>
              {tab.short && <span data-short="">{tab.short}</span>}
              {tab.total > 0 && (
                <small data-complete={tab.done === tab.total ? "true" : undefined}>{tab.done}/{tab.total}</small>
              )}
            </button>
          ))}
        </div>
        <div className="review-nav-right">{right}</div>
      </div>
      {outline && <div className="review-nav-row review-nav-chapters">{outline}</div>}
    </nav>
  );
}
