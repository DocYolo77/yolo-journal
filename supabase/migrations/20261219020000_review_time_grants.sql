-- The review timer writes through the server-side service-role client, and
-- this project does not grant new tables to service_role by default (same
-- reason as the explicit grant on journal_executions). Without this the
-- timer's writes fail and the start page shows 0 minutes.
grant select, insert, update on public.review_time to service_role;
