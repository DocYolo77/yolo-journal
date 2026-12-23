-- Marks the journal's own account. The app lets only this account in
-- (web/src/lib/supabase/owner.ts); app_metadata cannot be changed by users.
-- Runs only while exactly one account exists, so it can never flag a stranger.
update auth.users
set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"journal_owner": true}'::jsonb
where (select count(*) from auth.users) = 1;
