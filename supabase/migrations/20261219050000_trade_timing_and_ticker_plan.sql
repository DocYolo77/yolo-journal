-- Two additive columns, both optional, no backfill.
--
-- weekly_review_trades.grade_timing: fourth trade grade between Selektion and
-- Entry. Timing = the right day on the daily chart (tightest day, sweep/reclaim,
-- not extended from the EMA10), Entry stays the intraday execution on that day.
--
-- daily_reviews.ticker_plan: how many tickers the trader allows himself for the
-- session, set before the open. The guideline stays 3; trading above the
-- guideline is shown as information, trading above the own plan as a breach.
alter table public.weekly_review_trades
  add column if not exists grade_timing text check (grade_timing in ('A', 'B', 'C', 'D'));

alter table public.daily_reviews
  add column if not exists ticker_plan smallint check (ticker_plan between 1 and 10);
