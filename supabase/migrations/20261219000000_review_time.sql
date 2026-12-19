-- Active review time per day and review page (daily / weekly).
-- Written in small increments by the review pages' timer (it only counts
-- while the page is visible and in use) and read by the start page for
-- the review-time and streak cards. Purely additive: no existing table
-- is touched. Server-side access only (service role), like the journal.
create table if not exists public.review_time (
  day date not null,
  area text not null check (area in ('daily', 'weekly')),
  seconds integer not null default 0 check (seconds >= 0),
  updated_at timestamptz not null default now(),
  primary key (day, area)
);

alter table public.review_time enable row level security;
revoke all on public.review_time from anon, authenticated;
