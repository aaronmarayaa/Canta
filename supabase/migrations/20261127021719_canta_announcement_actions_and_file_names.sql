begin;

create or replace function canta_private.edit_priority_post(p_id uuid, p_title text, p_message text, p_song_ids uuid[])
returns void language plpgsql security definer set search_path = '' as $$
declare
  post_kind text;
  song_count integer := coalesce(cardinality(p_song_ids), 0);
begin
  if not canta_private.is_organizer() then
    raise exception 'Organizer access required' using errcode = '42501';
  end if;

  update public.canta_priority_posts set title = nullif(btrim(p_title), ''), message = nullif(btrim(p_message), '')
  where id = p_id and archived_at is null
  returning kind into post_kind;
  if not found then raise exception 'Post not found' using errcode = 'P0002'; end if;

  if post_kind = 'priority' then
    if song_count not between 1 and 40 then
      raise exception 'Select between one and 40 songs' using errcode = '23514';
    end if;
    delete from public.canta_priority_songs where post_id = p_id;
    insert into public.canta_priority_songs (post_id, song_id)
    select distinct p_id, song_id from unnest(p_song_ids) as song_id;
  elsif song_count <> 0 then
    raise exception 'An announcement cannot include songs' using errcode = '23514';
  end if;
end;
$$;

create or replace function canta_private.change_priority_post(p_id uuid, p_action text, p_pinned boolean, p_color text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not canta_private.is_organizer() then
    raise exception 'Organizer access required' using errcode = '42501';
  end if;

  if p_action = 'pin' and p_pinned is not null then
    update public.canta_priority_posts set pinned_at = case when p_pinned then coalesce(pinned_at, now()) else null end
    where id = p_id and archived_at is null;
  elsif p_action = 'color' and p_color in ('default', 'green', 'blue', 'yellow', 'pink') then
    update public.canta_priority_posts set color = p_color
    where id = p_id and archived_at is null;
  elsif p_action = 'archive' then
    update public.canta_priority_posts set archived_at = now()
    where id = p_id and archived_at is null;
    return;
  else
    raise exception 'Invalid post action' using errcode = '22023';
  end if;
  if not found then raise exception 'Post not found' using errcode = 'P0002'; end if;
end;
$$;

alter table public.canta_song_files
  add column if not exists original_filename text
    check (original_filename is null or char_length(original_filename) between 1 and 1024);

drop function if exists public.canta_attach_song_file(uuid, text, text, text, text, text, integer);
create or replace function public.canta_attach_song_file(
  p_song_id uuid, p_kind text, p_title text, p_voice text, p_path text, p_media_type text, p_size integer,
  p_original_filename text default null
) returns void language plpgsql security invoker set search_path = '' as $$
declare
  part_id bigint;
begin
  if not canta_private.is_organizer() then raise exception 'Organizer access required' using errcode = '42501'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'canta-study-files' and name = p_path) then
    raise exception 'Study file was not uploaded';
  end if;
  if nullif(btrim(p_voice), '') is not null then
    insert into public.canta_voice_parts (name) values (btrim(p_voice)) on conflict (name_key) do nothing;
    select id into strict part_id from public.canta_voice_parts where name_key = lower(btrim(p_voice));
  end if;
  insert into public.canta_song_files (song_id, voice_part_id, kind, title, object_path, media_type, size_bytes, original_filename)
  values (p_song_id, part_id, p_kind, btrim(p_title), p_path, p_media_type, p_size, p_original_filename);
end;
$$;

drop function if exists public.canta_study_file_details(uuid, uuid);
drop function if exists canta_private.study_file_details(uuid, uuid);

create function canta_private.study_file_details(p_song_id uuid, p_file_id uuid)
returns table (title text, created_at timestamptz, creator_name text, original_filename text)
language sql stable security definer set search_path = '' as $$
  select file.title, file.created_at, creator.display_name, file.original_filename
  from public.canta_song_files as file
  join public.canta_songs as song on song.id = file.song_id
  left join public.canta_profiles as creator on creator.id = file.created_by
  where file.id = p_file_id and file.song_id = p_song_id
    and file.removed_at is null and song.removed_at is null and (select canta_private.has_profile());
$$;

create function public.canta_study_file_details(p_song_id uuid, p_file_id uuid)
returns table (title text, created_at timestamptz, creator_name text, original_filename text)
language sql stable security invoker set search_path = '' as $$
  select * from canta_private.study_file_details(p_song_id, p_file_id);
$$;

revoke execute on function public.canta_attach_song_file(uuid, text, text, text, text, text, integer, text),
  public.canta_study_file_details(uuid, uuid), canta_private.study_file_details(uuid, uuid) from public, anon;
grant execute on function public.canta_attach_song_file(uuid, text, text, text, text, text, integer, text),
  public.canta_study_file_details(uuid, uuid), canta_private.study_file_details(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';

commit;
