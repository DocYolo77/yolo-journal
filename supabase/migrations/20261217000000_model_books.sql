begin;

create table public.model_book_folders (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  parent_id uuid,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  unique (owner, id),
  foreign key (owner, parent_id) references public.model_book_folders(owner, id)
);

create unique index model_book_folder_name
  on public.model_book_folders (owner, parent_id, lower(btrim(name))) nulls not distinct;

create table public.model_book_charts (
  id uuid primary key,
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  folder_id uuid not null,
  image_path text not null unique,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  notes text not null default '' check (char_length(notes) <= 4000),
  tags text[] not null default '{}' check (cardinality(tags) <= 20),
  created_at timestamptz not null default now(),
  foreign key (owner, folder_id) references public.model_book_folders(owner, id),
  check (image_path in (owner::text || '/' || id::text || '.png',
                        owner::text || '/' || id::text || '.jpg',
                        owner::text || '/' || id::text || '.webp'))
);

create index model_book_charts_folder on public.model_book_charts(owner, folder_id, created_at desc, id);

alter table public.model_book_folders enable row level security;
alter table public.model_book_charts enable row level security;
revoke all on public.model_book_folders, public.model_book_charts from public, anon, authenticated;
grant select, insert on public.model_book_folders, public.model_book_charts to authenticated;
grant update (name) on public.model_book_folders to authenticated;
grant update (folder_id, title, notes, tags) on public.model_book_charts to authenticated;

create policy model_book_owner_folders on public.model_book_folders
  for all to authenticated using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
create policy model_book_owner_charts on public.model_book_charts
  for all to authenticated using (owner = (select auth.uid())) with check (owner = (select auth.uid()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('model-books', 'model-books', false, 10485760, array['image/png', 'image/jpeg', 'image/webp']);

create policy model_book_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'model-books' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy model_book_read on storage.objects for select to authenticated
  using (bucket_id = 'model-books' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy model_book_clean_failed_upload on storage.objects for delete to authenticated
  using (bucket_id = 'model-books'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and not exists (select 1 from public.model_book_charts where image_path = storage.objects.name));

commit;
