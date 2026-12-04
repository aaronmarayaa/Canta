begin;

alter table public.canta_priority_posts add column if not exists kind text not null default 'priority';
alter table public.canta_priority_posts
  drop constraint if exists canta_priority_posts_kind_check,
  add constraint canta_priority_posts_kind_check check (kind in ('priority', 'announcement'));

create index if not exists canta_priority_posts_kind_date_idx on public.canta_priority_posts (kind, created_at desc, id);

alter table public.canta_priority_posts
  alter column title drop not null,
  alter column message drop not null,
  drop constraint if exists canta_priority_posts_title_check,
  drop constraint if exists canta_priority_posts_message_check,
  add constraint canta_priority_posts_title_check check (
    case when title is null then kind = 'priority' else char_length(btrim(title)) between 1 and 120 end
  ),
  add constraint canta_priority_posts_message_check check (
    case when message is null then kind = 'priority' else char_length(btrim(message)) between 1 and 1600 end
  );

create or replace function canta_private.require_priority_songs()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if exists (select 1 from public.canta_priority_posts where id = new.id and kind = 'priority')
    and not exists (select 1 from public.canta_priority_songs where post_id = new.id) then
    raise exception 'Select at least one song for a practice priority' using errcode = '23514';
  end if;
  return null;
end;
$$;

revoke execute on function canta_private.require_priority_songs() from public, anon, authenticated;

-- A post and its songs are inserted together, so validate the links at commit.
drop trigger if exists canta_new_priority_requires_songs on public.canta_priority_posts;
create constraint trigger canta_new_priority_requires_songs
after insert on public.canta_priority_posts deferrable initially deferred
for each row when (new.kind = 'priority') execute function canta_private.require_priority_songs();

create or replace function public.canta_publish_post(p_id uuid, p_kind text, p_title text, p_message text, p_song_ids uuid[])
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if not canta_private.is_organizer() then
    raise exception 'Organizer access required' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_song_ids), 0) > 40 then
    raise exception 'Too many songs';
  end if;
  if p_kind = 'priority' and coalesce(cardinality(p_song_ids), 0) = 0 then
    raise exception 'Select at least one song for a practice priority' using errcode = '23514';
  end if;

  insert into public.canta_priority_posts (id, kind, title, message)
  values (p_id, p_kind, nullif(btrim(p_title), ''), nullif(btrim(p_message), ''))
  on conflict (id) do nothing;
  if not found then return; end if;

  insert into public.canta_priority_songs (post_id, song_id)
  select distinct p_id, song_id from unnest(p_song_ids) as song_id;
end;
$$;

create or replace function public.canta_publish_priority(p_id uuid, p_title text, p_message text, p_song_ids uuid[])
returns void language sql security invoker set search_path = '' as $$
  select public.canta_publish_post(p_id, 'priority', p_title, p_message, p_song_ids);
$$;

revoke execute on function public.canta_publish_post(uuid, text, text, text, uuid[]) from public, anon;
grant execute on function public.canta_publish_post(uuid, text, text, text, uuid[]) to authenticated;

notify pgrst, 'reload schema';

commit;
