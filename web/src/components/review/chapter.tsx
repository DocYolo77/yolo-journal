"use client";

import { useEffect, useState, type ReactNode } from "react";

// One collapsible "chapter" of a review page. Replaces the old uniform
// box: a slim header (step, title, one-line summary while collapsed) and a
// body that can be folded away, so a finished block shrinks to one line
// instead of adding to the wall of boxes. Purely presentational — nothing
// here saves or validates anything.

export const OPEN_CHAPTER_EVENT = "review:open-chapter";

export function openChapter(id: string) {
  window.dispatchEvent(new CustomEvent(OPEN_CHAPTER_EVENT, { detail: id }));
}

export function Chapter({
  id,
  step,
  title,
  done,
  auto,
  optional,
  summary,
  defaultOpen = true,
  children,
}: {
  id?: string;
  step?: number | string;
  title: string;
  done?: boolean;
  auto?: boolean;
  /** Voluntary chapter: never counts as missing, shown with an "optional" tag. */
  optional?: boolean;
  summary?: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  // Set by the first click, so chapters grow open on demand but not on page load.
  const [animate, setAnimate] = useState(false);
  useEffect(() => {
    if (!id) return;
    const onOpen = (event: Event) => {
      if ((event as CustomEvent<string>).detail === id) setOpen(true);
    };
    window.addEventListener(OPEN_CHAPTER_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_CHAPTER_EVENT, onOpen);
  }, [id]);

  const bodyId = id ? `${id}-body` : undefined;
  return (
    <section id={id} className="review-chapter" data-animate={animate ? "true" : undefined} data-open={open} data-done={done ? "true" : undefined}>
      <div className="review-chapter-head">
        {step !== undefined && (
          <span className="review-step" aria-hidden="true">
            {done ? (
              <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3.5 8.5l3 3 6-7" />
              </svg>
            ) : step}
          </span>
        )}
        <div className="review-chapter-title">
          <h2>
            <button type="button" aria-expanded={open} aria-controls={bodyId} onClick={() => { setAnimate(true); setOpen(!open); }}>
              {title}
            </button>
          </h2>
          {!open && summary ? <p className="review-chapter-summary">{summary}</p> : null}
        </div>
        {auto && <span className="review-chapter-tag">automatisch</span>}
        {optional && !done && <span className="review-chapter-tag">optional</span>}
        {done && !auto && <span className="sr-only">ausgefüllt</span>}
        <svg className="review-chevron" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 6l4 4 4-4" />
        </svg>
      </div>
      <div id={bodyId} className="review-chapter-body" hidden={!open}>
        {children}
      </div>
    </section>
  );
}
