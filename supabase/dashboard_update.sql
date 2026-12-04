-- Paste and run this whole file in the Supabase SQL Editor after the initial Canta migration.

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

alter table public.canta_priority_posts
  add column if not exists pinned_at timestamptz,
  add column if not exists archived_at timestamptz,
  add column if not exists color text not null default 'default',
  drop constraint if exists canta_priority_posts_color_check,
  add constraint canta_priority_posts_color_check check (color in ('default', 'green', 'blue', 'yellow', 'pink'));

create index if not exists canta_dashboard_active_feed_idx
  on public.canta_priority_posts (kind, pinned_at desc nulls last, created_at desc, id)
  where archived_at is null;

alter policy canta_read_priorities on public.canta_priority_posts using (
  archived_at is null and (select canta_private.has_profile())
);

alter policy canta_read_priority_songs on public.canta_priority_songs using (
  exists (select 1 from public.canta_priority_posts where id = post_id)
);

create or replace function canta_private.dashboard_post_details(p_id uuid)
returns table (created_at timestamptz, creator_name text)
language sql stable security definer set search_path = '' as $$
  select post.created_at, creator.display_name
  from public.canta_priority_posts as post
  left join public.canta_profiles as creator on creator.id = post.created_by
  where post.id = p_id and post.archived_at is null and (select canta_private.has_profile());
$$;

create or replace function canta_private.edit_priority_post(p_id uuid, p_title text, p_message text, p_song_ids uuid[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not canta_private.is_organizer() then
    raise exception 'Organizer access required' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_song_ids), 0) not between 1 and 40 then
    raise exception 'Select between one and 40 songs' using errcode = '23514';
  end if;

  update public.canta_priority_posts set title = nullif(btrim(p_title), ''), message = nullif(btrim(p_message), '')
  where id = p_id and kind = 'priority' and archived_at is null;
  if not found then raise exception 'Priority not found' using errcode = 'P0002'; end if;

  delete from public.canta_priority_songs where post_id = p_id;
  insert into public.canta_priority_songs (post_id, song_id)
  select distinct p_id, song_id from unnest(p_song_ids) as song_id;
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
    where id = p_id and kind = 'priority' and archived_at is null;
  elsif p_action = 'color' and p_color in ('default', 'green', 'blue', 'yellow', 'pink') then
    update public.canta_priority_posts set color = p_color
    where id = p_id and kind = 'priority' and archived_at is null;
  elsif p_action = 'archive' then
    update public.canta_priority_posts set archived_at = now()
    where id = p_id and kind = 'priority' and archived_at is null;
    return;
  else
    raise exception 'Invalid priority action' using errcode = '22023';
  end if;
  if not found then raise exception 'Priority not found' using errcode = 'P0002'; end if;
end;
$$;

create or replace function canta_private.archive_dashboard_posts()
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not canta_private.is_organizer() then
    raise exception 'Organizer access required' using errcode = '42501';
  end if;
  update public.canta_priority_posts set archived_at = now() where archived_at is null;
end;
$$;

create or replace function public.canta_dashboard_post_details(p_id uuid)
returns table (created_at timestamptz, creator_name text)
language sql stable security invoker set search_path = '' as $$
  select * from canta_private.dashboard_post_details(p_id);
$$;

create or replace function public.canta_edit_priority_post(p_id uuid, p_title text, p_message text, p_song_ids uuid[])
returns void language sql security invoker set search_path = '' as $$
  select canta_private.edit_priority_post(p_id, p_title, p_message, p_song_ids);
$$;

create or replace function public.canta_change_priority_post(p_id uuid, p_action text, p_pinned boolean, p_color text)
returns void language sql security invoker set search_path = '' as $$
  select canta_private.change_priority_post(p_id, p_action, p_pinned, p_color);
$$;

create or replace function public.canta_archive_dashboard_posts()
returns void language sql security invoker set search_path = '' as $$
  select canta_private.archive_dashboard_posts();
$$;

revoke execute on function canta_private.dashboard_post_details(uuid), canta_private.edit_priority_post(uuid, text, text, uuid[]),
  canta_private.change_priority_post(uuid, text, boolean, text), canta_private.archive_dashboard_posts(),
  public.canta_dashboard_post_details(uuid), public.canta_edit_priority_post(uuid, text, text, uuid[]),
  public.canta_change_priority_post(uuid, text, boolean, text), public.canta_archive_dashboard_posts() from public, anon;
grant execute on function canta_private.dashboard_post_details(uuid), canta_private.edit_priority_post(uuid, text, text, uuid[]),
  canta_private.change_priority_post(uuid, text, boolean, text), canta_private.archive_dashboard_posts(),
  public.canta_dashboard_post_details(uuid), public.canta_edit_priority_post(uuid, text, text, uuid[]),
  public.canta_change_priority_post(uuid, text, boolean, text), public.canta_archive_dashboard_posts() to authenticated;

drop function if exists public.canta_archive_dashboard_posts();
drop function if exists canta_private.archive_dashboard_posts();

create or replace function canta_private.archive_dashboard_posts(p_kind text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not canta_private.is_organizer() then
    raise exception 'Organizer access required' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('priority', 'announcement') then
    raise exception 'Choose a dashboard feed' using errcode = '22023';
  end if;

  update public.canta_priority_posts set archived_at = now()
  where kind = p_kind and archived_at is null;
end;
$$;

create or replace function public.canta_archive_dashboard_posts(p_kind text)
returns void language sql security invoker set search_path = '' as $$
  select canta_private.archive_dashboard_posts(p_kind);
$$;

revoke execute on function canta_private.archive_dashboard_posts(text), public.canta_archive_dashboard_posts(text) from public, anon;
grant execute on function canta_private.archive_dashboard_posts(text), public.canta_archive_dashboard_posts(text) to authenticated;

notify pgrst, 'reload schema';

commit;
