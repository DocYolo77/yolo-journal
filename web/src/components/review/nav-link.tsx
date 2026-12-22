"use client";

import Link, { useLinkStatus } from "next/link";
import type { ComponentProps } from "react";

// While the next page loads, a thin line runs across the top and the old page
// steps back (globals.css). Without it a click on "next day" looked dead until
// the server had answered.
export function LinkPending() {
  const { pending } = useLinkStatus();
  return <span className="nav-pending" data-on={pending ? "true" : undefined} aria-hidden="true" />;
}

// Review pages create their row when they are opened, so links to them are
// never prefetched.
export function NavLink({ children, ...props }: ComponentProps<typeof Link>) {
  return <Link prefetch={false} {...props}>{children}<LinkPending /></Link>;
}
