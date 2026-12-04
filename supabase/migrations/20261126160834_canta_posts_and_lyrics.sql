begin;

alter table public.canta_priority_posts
  add column if not exists kind text not null default 'priority',
  drop constraint if exists canta_priority_posts_kind_check,
  add constraint canta_priority_posts_kind_check check (kind in ('priority', 'announcement'));

create index if not exists canta_priority_posts_kind_date_idx on public.canta_priority_posts (kind, created_at desc, id);

alter table public.canta_song_files
  add column lyrics_body text,
  alter column object_path drop not null,
  alter column media_type drop not null,
  alter column size_bytes drop not null,
  drop constraint canta_song_files_kind_check,
  drop constraint canta_song_files_check1,
  drop constraint canta_song_files_check2,
  add constraint canta_song_files_kind_check
    check (kind in ('score', 'lyrics', 'voice_track', 'minus_one', 'choir_demo')),
  add constraint canta_song_files_payload_check check (
    (kind = 'lyrics' and lyrics_body is not null and char_length(lyrics_body) <= 40000
      and lyrics_body ~ '[^[:space:]]'
      and object_path is null and media_type is null and size_bytes is null)
    or
    (lyrics_body is null and object_path is not null and media_type is not null and size_bytes is not null
      and (
        (kind in ('score', 'lyrics') and media_type = 'application/pdf' and object_path like '%.pdf')
        or
        (kind in ('voice_track', 'minus_one', 'choir_demo') and object_path not like '%.pdf'
          and media_type in ('audio/mpeg', 'audio/wav', 'audio/mp4', 'audio/aac', 'audio/ogg', 'audio/flac'))
      ))
  ),
  add constraint canta_song_files_voice_check check (
    kind = 'score' or (kind = 'voice_track' and voice_part_id is not null)
      or (kind in ('lyrics', 'minus_one', 'choir_demo') and voice_part_id is null)
  );

do $setup$
begin
  if to_regprocedure('public.canta_publish_post(uuid,text,text,text,uuid[])') is null then
create function public.canta_publish_post(p_id uuid, p_kind text, p_title text, p_message text, p_song_ids uuid[])
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if not canta_private.is_organizer() then
    raise exception 'Organizer access required' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_song_ids), 0) > 40 then
    raise exception 'Too many songs';
  end if;

  insert into public.canta_priority_posts (id, kind, title, message)
  values (p_id, p_kind, btrim(p_title), btrim(p_message))
  on conflict (id) do nothing;
  if not found then return; end if;

  insert into public.canta_priority_songs (post_id, song_id)
  select distinct p_id, song_id from unnest(p_song_ids) as song_id;
end
$$;
  end if;
end
$setup$;

create or replace function public.canta_publish_priority(p_id uuid, p_title text, p_message text, p_song_ids uuid[])
returns void language sql security invoker set search_path = '' as $$
  select public.canta_publish_post(p_id, 'priority', p_title, p_message, p_song_ids);
$$;

revoke execute on function public.canta_publish_post(uuid, text, text, text, uuid[]) from public, anon;
grant execute on function public.canta_publish_post(uuid, text, text, text, uuid[]) to authenticated;

notify pgrst, 'reload schema';

commit;
