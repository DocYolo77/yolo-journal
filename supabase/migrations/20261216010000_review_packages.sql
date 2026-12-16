create table if not exists public.review_packages (
 owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
 day date not null, digest text not null, payload jsonb not null,
 imported_at timestamptz not null default clock_timestamp(),
 primary key(owner,day,digest)
);
alter table public.review_packages enable row level security;
revoke all on public.review_packages from anon, authenticated;
grant select,insert on public.review_packages to authenticated;
create policy read_own_package on public.review_packages for select to authenticated using (owner=(select auth.uid()));
create policy add_own_package on public.review_packages for insert to authenticated with check (owner=(select auth.uid()) and octet_length(payload::text)<1600000);
