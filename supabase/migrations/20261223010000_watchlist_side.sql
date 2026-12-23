-- Planned direction of a watchlist ticker, one click before the session.
-- null = no direction set (all days before 2026-12-23, or simply not clicked);
-- the entry check then looks for the long signal, as before.
alter table public.daily_review_watchlist
  add column if not exists side text check (side in ('long', 'short'));
