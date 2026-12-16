alter table public.daily_reviews
 add column if not exists market_context text,
 add column if not exists reminders text,
 add column if not exists primary_goal text,
 add column if not exists intraday_note text,
 add column if not exists plays text,
 add column if not exists doing text,
 add column if not exists being text,
 add column if not exists coach text;

create table if not exists public.journal_executions (
 id text primary key, order_key text not null, symbol text not null,
 stamp timestamptz not null, qty double precision not null check(qty<>0),
 price double precision not null check(price>0), fee double precision not null,
 closing boolean not null default false, ignored boolean not null default false
);
alter table public.journal_executions enable row level security;
revoke all on public.journal_executions from anon, authenticated;
grant select,insert,update on public.journal_executions to service_role;
create index if not exists journal_execution_time on public.journal_executions(stamp,id);

