"use client";

import { useEffect, useRef, useState } from "react";
import { addReviewTimeAction } from "@/app/review-time/actions";
import type { ReviewArea } from "@/lib/data/review-time";

const TICK_MS = 5_000;
const FLUSH_MS = 30_000;
const IDLE_MS = 120_000;

// Counts active review time: only while the tab is visible and there was
// some input (typing, clicking, scrolling) in the last two minutes. The
// count is flushed to the server every 30 s and when the tab is hidden.
export function ReviewTimer({ day, area, initialSeconds }: { day: string; area: ReviewArea; initialSeconds: number }) {
  const [seconds, setSeconds] = useState(initialSeconds);
  const pending = useRef(0);
  const lastInput = useRef(0);

  useEffect(() => {
    lastInput.current = Date.now();
    const mark = () => { lastInput.current = Date.now(); };
    const events = ["keydown", "pointerdown", "wheel", "touchstart", "scroll"] as const;
    events.forEach((name) => window.addEventListener(name, mark, { passive: true }));

    const flush = () => {
      const amount = Math.min(pending.current, 120);
      if (amount < 1) return;
      pending.current -= amount;
      // A failed tick is dropped quietly: it must never disturb the review.
      void addReviewTimeAction(day, area, amount).catch(() => undefined);
    };
    const tick = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastInput.current > IDLE_MS) return;
      pending.current += TICK_MS / 1000;
      setSeconds((value) => value + TICK_MS / 1000);
    }, TICK_MS);
    const flusher = window.setInterval(flush, FLUSH_MS);
    const onHide = () => { if (document.visibilityState === "hidden") flush(); };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      flush();
      window.clearInterval(tick);
      window.clearInterval(flusher);
      document.removeEventListener("visibilitychange", onHide);
      events.forEach((name) => window.removeEventListener(name, mark));
    };
  }, [day, area]);

  const minutes = Math.floor(seconds / 60);
  return (
    <span className="review-timer" title="Aktive Review-Zeit für diesen Tag (zählt nur, wenn die Seite offen ist und du daran arbeitest)">
      <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
        <circle cx="8" cy="8.5" r="5.5" /><path d="M8 5.5v3l2 1.5M6.5 1.5h3" />
      </svg>
      {minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`}
    </span>
  );
}
