-- Optional AI-Coaching-Fazit at the end of the Weekly Review, same idea as
-- the Daily Review's coach field: a pasted coaching summary, never required.
-- Additive and nullable; table-level grants already cover the new column.
alter table public.weekly_reviews
  add column if not exists coach text;
