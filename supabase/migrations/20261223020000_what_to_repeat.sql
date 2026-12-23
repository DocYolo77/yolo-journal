-- On A and B days the closing question is "Was will ich davon wiederholen?"
-- instead of "Was ich ab heute ändern muss". Its own column, so an answer never
-- changes its meaning when the grade is corrected later.
alter table public.daily_reviews
  add column if not exists what_to_repeat text;
