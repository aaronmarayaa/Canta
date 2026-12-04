begin;

alter table public.canta_study_folders add column created_at timestamptz;
alter table public.canta_study_folders alter column created_at set default now();
alter table public.canta_songs add column removed_at timestamptz;

create or replace view public.canta_library_entries with (security_invoker = true) as
  select id, parent_id as folder_id, title, null::text as composer, 'folder'::text as kind
  from public.canta_study_folders
  union all
  select id, folder_id, title, composer, 'song'::text as kind
  from public.canta_songs where removed_at is null;

alter policy canta_read_files on public.canta_song_files using (
  (select canta_private.has_profile()) and exists (
    select 1 from public.canta_songs where id = song_id and removed_at is null
  )
);

alter policy canta_organizer_add_file on public.canta_song_files with check (
  (select canta_private.is_organizer()) and created_by = (select auth.uid()) and exists (
    select 1 from public.canta_songs where id = song_id and removed_at is null
  )
);

create function canta_private.library_entry_details(p_kind text, p_id uuid)
returns table (title text, created_at timestamptz, creator_name text)
language sql stable security definer set search_path = '' as $$
  select folder.title, folder.created_at, creator.display_name
  from public.canta_study_folders as folder
  left join public.canta_profiles as creator on creator.id = folder.created_by
  where p_kind = 'folder' and folder.id = p_id and (select canta_private.has_profile())
  union all
  select song.title, song.created_at, creator.display_name
  from public.canta_songs as song
  left join public.canta_profiles as creator on creator.id = song.created_by
  where p_kind = 'song' and song.id = p_id and song.removed_at is null and (select canta_private.has_profile());
$$;

create function canta_private.edit_library_entry(p_kind text, p_id uuid, p_action text, p_title text, p_folder_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  subtree uuid[];
begin
  if not canta_private.is_organizer() then
    raise exception 'Organizer access required' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('folder', 'song') or p_id is null
    or p_action is null or p_action not in ('rename', 'move', 'delete') then
    raise exception 'Invalid library edit' using errcode = '22023';
  end if;
  if p_action = 'rename' and (p_title is null or char_length(btrim(p_title)) not between 1 and 160) then
    raise exception 'Invalid title' using errcode = '22023';
  end if;

  -- Serialize hierarchy edits so concurrent moves cannot form a cycle.
  perform pg_advisory_xact_lock(hashtextextended('canta.library.hierarchy', 0));
  if p_action = 'move' and p_folder_id is not null
    and not exists (select 1 from public.canta_study_folders where id = p_folder_id) then
    raise exception 'Destination not found' using errcode = 'P0002';
  end if;

  if p_kind = 'song' then
    if p_action = 'rename' then
      update public.canta_songs set title = btrim(p_title) where id = p_id and removed_at is null;
    elsif p_action = 'move' then
      update public.canta_songs set folder_id = p_folder_id where id = p_id and removed_at is null;
    else
      update public.canta_songs set removed_at = now(), folder_id = null where id = p_id and removed_at is null;
      return;
    end if;
  elsif p_action = 'rename' then
    update public.canta_study_folders set title = btrim(p_title) where id = p_id;
  elsif p_action = 'move' then
    if p_folder_id is not null and exists (
      with recursive parents(id, parent_id) as (
        select id, parent_id from public.canta_study_folders where id = p_folder_id
        union
        select folder.id, folder.parent_id
        from public.canta_study_folders as folder join parents on parents.parent_id = folder.id
      )
      select 1 from parents where id = p_id
    ) then
      raise exception 'Invalid destination' using errcode = '23514';
    end if;
    update public.canta_study_folders set parent_id = p_folder_id where id = p_id;
  else
    with recursive folders(id) as (
      select id from public.canta_study_folders where id = p_id
      union
      select child.id from public.canta_study_folders as child join folders on child.parent_id = folders.id
    )
    select array_agg(id) into subtree from folders;
    -- Keep song rows referenced by priorities and practice history.
    update public.canta_songs set removed_at = now(), folder_id = null where folder_id = any(subtree);
    delete from public.canta_study_folders where id = any(subtree);
    return;
  end if;

  if not found then
    raise exception 'Entry not found' using errcode = 'P0002';
  end if;
end;
$$;

create function public.canta_library_entry_details(p_kind text, p_id uuid)
returns table (title text, created_at timestamptz, creator_name text)
language sql stable security invoker set search_path = '' as $$
  select * from canta_private.library_entry_details(p_kind, p_id);
$$;

create function public.canta_edit_library_entry(p_kind text, p_id uuid, p_action text, p_title text, p_folder_id uuid)
returns void language sql security invoker set search_path = '' as $$
  select canta_private.edit_library_entry(p_kind, p_id, p_action, p_title, p_folder_id);
$$;

revoke execute on function canta_private.library_entry_details(text, uuid),
  canta_private.edit_library_entry(text, uuid, text, text, uuid),
  public.canta_library_entry_details(text, uuid),
  public.canta_edit_library_entry(text, uuid, text, text, uuid) from public, anon;
grant execute on function canta_private.library_entry_details(text, uuid),
  canta_private.edit_library_entry(text, uuid, text, text, uuid),
  public.canta_library_entry_details(text, uuid),
  public.canta_edit_library_entry(text, uuid, text, text, uuid) to authenticated;

notify pgrst, 'reload schema';

commit;
