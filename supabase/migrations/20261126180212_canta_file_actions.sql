begin;

alter table public.canta_song_files add column removed_at timestamptz;

alter policy canta_read_files on public.canta_song_files using (
  removed_at is null and (select canta_private.has_profile()) and exists (
    select 1 from public.canta_songs where id = song_id and removed_at is null
  )
);

create function canta_private.study_file_details(p_song_id uuid, p_file_id uuid)
returns table (title text, created_at timestamptz, creator_name text)
language sql stable security definer set search_path = '' as $$
  select file.title, file.created_at, creator.display_name
  from public.canta_song_files as file
  join public.canta_songs as song on song.id = file.song_id
  left join public.canta_profiles as creator on creator.id = file.created_by
  where file.id = p_file_id and file.song_id = p_song_id
    and file.removed_at is null and song.removed_at is null and (select canta_private.has_profile());
$$;

create function canta_private.edit_study_file(p_song_id uuid, p_file_id uuid, p_action text, p_title text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  upload_path text;
begin
  if not canta_private.is_organizer() then
    raise exception 'Organizer access required' using errcode = '42501';
  end if;

  if p_action = 'rename' then
    if p_title is null or char_length(btrim(p_title)) not between 1 and 160 then
      raise exception 'Invalid file title' using errcode = '22023';
    end if;
    update public.canta_song_files as file set title = btrim(p_title)
    where file.id = p_file_id and file.song_id = p_song_id and file.removed_at is null
      and exists (select 1 from public.canta_songs where id = p_song_id and removed_at is null);
    if not found then raise exception 'File not found' using errcode = 'P0002'; end if;
    return null;
  elsif p_action = 'delete' then
    -- Retain the upload path so Storage API cleanup can be retried after a failure.
    update public.canta_song_files as file set removed_at = coalesce(file.removed_at, now())
    where file.id = p_file_id and file.song_id = p_song_id
    returning file.object_path into upload_path;
    return upload_path;
  else
    raise exception 'Invalid file action' using errcode = '22023';
  end if;
end;
$$;

create function public.canta_study_file_details(p_song_id uuid, p_file_id uuid)
returns table (title text, created_at timestamptz, creator_name text)
language sql stable security invoker set search_path = '' as $$
  select * from canta_private.study_file_details(p_song_id, p_file_id);
$$;

create function public.canta_edit_study_file(p_song_id uuid, p_file_id uuid, p_action text, p_title text)
returns text language sql security invoker set search_path = '' as $$
  select canta_private.edit_study_file(p_song_id, p_file_id, p_action, p_title);
$$;

revoke execute on function canta_private.study_file_details(uuid, uuid),
  canta_private.edit_study_file(uuid, uuid, text, text),
  public.canta_study_file_details(uuid, uuid),
  public.canta_edit_study_file(uuid, uuid, text, text) from public, anon;
grant execute on function canta_private.study_file_details(uuid, uuid),
  canta_private.edit_study_file(uuid, uuid, text, text),
  public.canta_study_file_details(uuid, uuid),
  public.canta_edit_study_file(uuid, uuid, text, text) to authenticated;

notify pgrst, 'reload schema';

commit;
