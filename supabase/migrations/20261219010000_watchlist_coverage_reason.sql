-- Per-day answer to "warum (nicht) gehandelt?" for each watchlist ticker,
-- clicked once in the Daily Review (Long-Entry-Check). The weekly coverage
-- table reads these instead of asking again. Additive and nullable: rows
-- without an answer keep the system status from the review package.
alter table public.daily_review_watchlist
  add column if not exists coverage_status text,
  add column if not exists coverage_reason text;
