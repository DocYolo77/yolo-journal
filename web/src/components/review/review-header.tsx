import type { ReactNode } from "react";
import { NavLink } from "./nav-link";

function Chevron({ back = false }: { back?: boolean }) {
  return <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={back ? "M10 3.5L5.5 8l4.5 4.5" : "M6 3.5L10.5 8 6 12.5"} />
  </svg>;
}

type Turn = { href: string; label: string };

// One header for Daily, Weekly and Monthly: the date is the title, turning the
// page sits next to it.
export function ReviewHeader({ title, kind, back, previous, next, today, note }: {
  title: string; kind: string; back: Turn; previous?: Turn; next?: Turn; today?: Turn; note?: ReactNode;
}) {
  return (
    <header className="rv-head">
      <div>
        <h1>{title}</h1>
        <p>{kind}{note ? <>, {note}</> : null}</p>
      </div>
      <nav aria-label="Blättern">
        <NavLink href={back.href} className="rv-turn">{back.label}</NavLink>
        {today && <NavLink href={today.href} className="rv-turn">{today.label}</NavLink>}
        <span className="rv-pair">
          {previous && <NavLink href={previous.href} className="rv-turn" aria-label={previous.label} title={previous.label}><Chevron back /></NavLink>}
          {next && <NavLink href={next.href} className="rv-turn" aria-label={next.label} title={next.label}><Chevron /></NavLink>}
        </span>
      </nav>
    </header>
  );
}
