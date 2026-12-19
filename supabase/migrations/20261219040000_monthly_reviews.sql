-- Monthly Review beta: one row per calendar month (month = first day).
-- Numbers are computed by the app; this row keeps only what Phil clicks or
-- writes. `clicks` holds the click answers (highlight reel, costliest trades,
-- demon frequency, sit/strike, drawdown check) as one JSON object.
-- Additive. Server-side access only; explicit service_role grant because this
-- project does not grant new tables to service_role by default.
create table if not exists public.monthly_reviews (
  id uuid primary key default gen_random_uuid(),
  month date not null unique check (extract(day from month) = 1),
  clicks jsonb not null default '{}'::jsonb,
  went_well text,
  went_wrong text,
  whats_next text,
  best_common text,
  worst_prevent text,
  one_thing text,
  grade text,
  grade_note text,
  coach text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists monthly_reviews_set_updated_at on public.monthly_reviews;
create trigger monthly_reviews_set_updated_at
before update on public.monthly_reviews
for each row execute function public.set_updated_at();

alter table public.monthly_reviews enable row level security;
revoke all on public.monthly_reviews from anon, authenticated;
grant select, insert, update on public.monthly_reviews to service_role;
