begin;

create table public.canta_study_folders (
  id uuid primary key,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  parent_id uuid references public.canta_study_folders(id),
  created_by uuid references public.canta_profiles(id) on delete set null default auth.uid(),
  check (parent_id is distinct from id)
);

alter table public.canta_songs
  add column folder_id uuid references public.canta_study_folders(id);

create index canta_study_folders_parent_title_idx on public.canta_study_folders (parent_id, title, id);
create index canta_study_folders_creator_idx on public.canta_study_folders (created_by);
create index canta_songs_folder_title_idx on public.canta_songs (folder_id, title, id);

alter table public.canta_study_folders enable row level security;

revoke all on table public.canta_study_folders from public, anon, authenticated;
grant select, insert on table public.canta_study_folders to authenticated;

create policy canta_read_study_folders on public.canta_study_folders for select to authenticated
  using ((select canta_private.has_profile()));

create policy canta_organizer_add_study_folder on public.canta_study_folders for insert to authenticated
  with check ((select canta_private.is_organizer()) and created_by = (select auth.uid()));

create view public.canta_library_entries with (security_invoker = true) as
  select id, parent_id as folder_id, title, null::text as composer, 'folder'::text as kind
  from public.canta_study_folders
  union all
  select id, folder_id, title, composer, 'song'::text as kind
  from public.canta_songs;

revoke all on public.canta_library_entries from public, anon, authenticated;
grant select on public.canta_library_entries to authenticated;

notify pgrst, 'reload schema';

commit;
