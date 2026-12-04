begin;

alter table public.canta_practice_sessions add column if not exists photo_path text;
alter table public.canta_practice_sessions
  drop constraint if exists canta_practice_photo_path_check,
  add constraint canta_practice_photo_path_check check (
    photo_path is null or (
      photo_path ~ '^canta/practice/[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$'
      and (created_by is null or split_part(photo_path, '/', 3) = created_by::text)
      and split_part(photo_path, '/', 4) = id::text
    )
  );

grant update (photo_path) on public.canta_practice_sessions to authenticated;
drop policy if exists canta_attach_own_practice_photo on public.canta_practice_sessions;
create policy canta_attach_own_practice_photo on public.canta_practice_sessions for update to authenticated
  using (created_by = (select auth.uid()) and photo_path is null
    and ((select canta_private.is_organizer()) or group_id = (select canta_private.member_group())))
  with check (created_by = (select auth.uid()) and photo_path is not null
    and ((select canta_private.is_organizer()) or group_id = (select canta_private.member_group())));

create or replace function public.canta_log_practice_with_photo(
  p_id uuid, p_group_id text, p_starts_at timestamptz, p_ends_at timestamptz,
  p_venue text, p_song_ids uuid[], p_attendees text[], p_photo_path text
) returns text language plpgsql security invoker set search_path = '' as $$
declare
  attached_path text;
begin
  if p_photo_path is null then
    raise exception 'Practice photo is required' using errcode = '22023';
  end if;

  perform public.canta_log_practice(p_id, p_group_id, p_starts_at, p_ends_at, p_venue, p_song_ids, p_attendees);

  update public.canta_practice_sessions set photo_path = p_photo_path
  where id = p_id and group_id = p_group_id and created_by = (select auth.uid()) and photo_path is null
  returning photo_path into attached_path;
  if found then return attached_path; end if;

  select photo_path into strict attached_path from public.canta_practice_sessions
    where id = p_id and group_id = p_group_id and created_by = (select auth.uid());
  return attached_path;
end;
$$;

revoke execute on function public.canta_log_practice_with_photo(uuid, text, timestamptz, timestamptz, text, uuid[], text[], text)
  from public, anon;
grant execute on function public.canta_log_practice_with_photo(uuid, text, timestamptz, timestamptz, text, uuid[], text[], text)
  to authenticated;

notify pgrst, 'reload schema';
commit;
