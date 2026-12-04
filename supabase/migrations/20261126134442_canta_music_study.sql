begin;

create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions;
set local search_path = public, extensions;

create table public.canta_groups (
  id text primary key,
  name text not null unique
); 

insert into public.canta_groups (id, name) values
  ('central-east', 'Central / East'), ('north-west', 'North / West'), ('south', 'South');

create table public.canta_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 100),
  role text not null check (role in ('organizer', 'member')),
  group_id text references public.canta_groups(id),
  check ((role = 'organizer' and group_id is null) or (role = 'member' and group_id is not null))
);

create table public.canta_songs (
  id uuid primary key,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  composer text check (char_length(btrim(composer)) between 1 and 160),
  created_at timestamptz not null default now(),
  created_by uuid references public.canta_profiles(id) on delete set null default auth.uid()
);

create table public.canta_voice_parts (
  id bigint generated always as identity primary key,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  name_key text generated always as (lower(btrim(name))) stored unique
);

insert into public.canta_voice_parts (name) values ('Soprano'), ('Alto'), ('Tenor'), ('Bass');

create table public.canta_song_files (
  id uuid primary key default gen_random_uuid(),
  song_id uuid not null references public.canta_songs(id),
  voice_part_id bigint references public.canta_voice_parts(id),
  kind text not null check (kind in ('score', 'voice_track', 'minus_one', 'choir_demo')),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  object_path text not null unique,
  media_type text not null,
  size_bytes integer not null check (size_bytes between 1 and 26214400),
  created_at timestamptz not null default now(),
  created_by uuid references public.canta_profiles(id) on delete set null default auth.uid(),
  check (object_path ~ ('^' || song_id::text || '/[0-9a-f-]{36}\.(pdf|mp3|wav|m4a|aac|ogg|flac)$')),
  check (
    (kind = 'score' and media_type = 'application/pdf' and object_path like '%.pdf') or
    (kind <> 'score' and media_type in ('audio/mpeg', 'audio/wav', 'audio/mp4', 'audio/aac', 'audio/ogg', 'audio/flac') and object_path not like '%.pdf')
  ),
  check (kind = 'score' or (kind = 'voice_track' and voice_part_id is not null)
    or (kind in ('minus_one', 'choir_demo') and voice_part_id is null))
);

create table public.canta_priority_posts (
  id uuid primary key,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  message text not null check (char_length(btrim(message)) between 1 and 1600),
  created_at timestamptz not null default now(),
  created_by uuid references public.canta_profiles(id) on delete set null default auth.uid()
);

create table public.canta_priority_songs (
  post_id uuid not null references public.canta_priority_posts(id) on delete cascade,
  song_id uuid not null references public.canta_songs(id),
  primary key (post_id, song_id)
);

create table public.canta_practice_sessions (
  id uuid primary key,
  group_id text not null references public.canta_groups(id),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  venue text not null check (char_length(btrim(venue)) between 1 and 160),
  created_at timestamptz not null default now(),
  created_by uuid references public.canta_profiles(id) on delete set null default auth.uid(),
  unique (id, group_id),
  check (isfinite(starts_at) and isfinite(ends_at) and ends_at > starts_at and ends_at - starts_at <= interval '24 hours')
);

create table public.canta_practice_songs (
  session_id uuid not null references public.canta_practice_sessions(id) on delete cascade,
  song_id uuid not null references public.canta_songs(id),
  primary key (session_id, song_id)
);

create table public.canta_singers (
  id bigint generated always as identity primary key,
  group_id text not null references public.canta_groups(id),
  display_name text not null check (char_length(btrim(display_name)) between 1 and 100),
  name_key text generated always as (lower(btrim(display_name))) stored,
  unique (group_id, name_key),
  unique (id, group_id)
);

create table public.canta_practice_attendees (
  session_id uuid not null,
  group_id text not null,
  singer_id bigint not null,
  primary key (session_id, singer_id),
  foreign key (session_id, group_id) references public.canta_practice_sessions(id, group_id) on delete cascade,
  foreign key (singer_id, group_id) references public.canta_singers(id, group_id)
);

create index canta_profiles_group_idx on public.canta_profiles (group_id);
create index canta_songs_title_idx on public.canta_songs (title, id);
create index canta_songs_title_search_idx on public.canta_songs using gin (title gin_trgm_ops);
create index canta_songs_creator_idx on public.canta_songs (created_by);
create index canta_song_files_song_idx on public.canta_song_files (song_id, title, id);
create index canta_song_files_voice_idx on public.canta_song_files (voice_part_id);
create index canta_song_files_creator_idx on public.canta_song_files (created_by);
create index canta_priority_date_idx on public.canta_priority_posts (created_at desc, id);
create index canta_priority_creator_idx on public.canta_priority_posts (created_by);
create index canta_priority_song_idx on public.canta_priority_songs (song_id);
create index canta_practice_date_idx on public.canta_practice_sessions (starts_at desc, id);
create index canta_practice_group_date_idx on public.canta_practice_sessions (group_id, starts_at desc, id);
create index canta_practice_creator_idx on public.canta_practice_sessions (created_by);
create index canta_practice_song_idx on public.canta_practice_songs (song_id);
create index canta_attendees_singer_idx on public.canta_practice_attendees (singer_id, group_id);

alter table public.canta_groups enable row level security;
alter table public.canta_profiles enable row level security;
alter table public.canta_songs enable row level security;
alter table public.canta_voice_parts enable row level security;
alter table public.canta_song_files enable row level security;
alter table public.canta_priority_posts enable row level security;
alter table public.canta_priority_songs enable row level security;
alter table public.canta_practice_sessions enable row level security;
alter table public.canta_practice_songs enable row level security;
alter table public.canta_singers enable row level security;
alter table public.canta_practice_attendees enable row level security;

revoke all on public.canta_groups, public.canta_profiles, public.canta_songs, public.canta_voice_parts,
  public.canta_song_files, public.canta_priority_posts, public.canta_priority_songs, public.canta_practice_sessions,
  public.canta_practice_songs, public.canta_singers, public.canta_practice_attendees from public, anon, authenticated;
grant select on public.canta_groups, public.canta_profiles to authenticated;
grant select, insert on public.canta_songs, public.canta_voice_parts, public.canta_song_files, public.canta_priority_posts,
  public.canta_priority_songs, public.canta_practice_sessions, public.canta_practice_songs, public.canta_singers,
  public.canta_practice_attendees to authenticated;

create schema canta_private;
revoke all on schema canta_private from public;
grant usage on schema canta_private to authenticated;

create function canta_private.is_organizer() returns boolean
  language sql stable security invoker set search_path = ''
  as $$ select exists (select 1 from public.canta_profiles where id = (select auth.uid()) and role = 'organizer') $$;
create function canta_private.member_group() returns text
  language sql stable security invoker set search_path = ''
  as $$ select group_id from public.canta_profiles where id = (select auth.uid()) and role = 'member' $$;
create function canta_private.has_profile() returns boolean
  language sql stable security invoker set search_path = ''
  as $$ select exists (select 1 from public.canta_profiles where id = (select auth.uid())) $$;

revoke execute on all functions in schema canta_private from public, anon;
grant execute on all functions in schema canta_private to authenticated;

create policy canta_read_own_profile on public.canta_profiles for select to authenticated using (id = (select auth.uid()));
create policy canta_read_groups on public.canta_groups for select to authenticated using ((select canta_private.has_profile()));
create policy canta_read_songs on public.canta_songs for select to authenticated using ((select canta_private.has_profile()));
create policy canta_read_voices on public.canta_voice_parts for select to authenticated using ((select canta_private.has_profile()));
create policy canta_read_files on public.canta_song_files for select to authenticated using ((select canta_private.has_profile()));
create policy canta_read_priorities on public.canta_priority_posts for select to authenticated using ((select canta_private.has_profile()));
create policy canta_read_priority_songs on public.canta_priority_songs for select to authenticated using ((select canta_private.has_profile()));

create policy canta_organizer_add_song on public.canta_songs for insert to authenticated
  with check ((select canta_private.is_organizer()) and created_by = (select auth.uid()));
create policy canta_organizer_add_voice on public.canta_voice_parts for insert to authenticated
  with check ((select canta_private.is_organizer()));
create policy canta_organizer_add_file on public.canta_song_files for insert to authenticated
  with check ((select canta_private.is_organizer()) and created_by = (select auth.uid()));
create policy canta_organizer_add_priority on public.canta_priority_posts for insert to authenticated
  with check ((select canta_private.is_organizer()) and created_by = (select auth.uid()));
create policy canta_organizer_add_priority_song on public.canta_priority_songs for insert to authenticated
  with check ((select canta_private.is_organizer()));

create policy canta_read_practice on public.canta_practice_sessions for select to authenticated
  using ((select canta_private.is_organizer()) or group_id = (select canta_private.member_group()));
create policy canta_log_own_group_practice on public.canta_practice_sessions for insert to authenticated
  with check (created_by = (select auth.uid()) and ((select canta_private.is_organizer()) or group_id = (select canta_private.member_group())));
create policy canta_read_practice_songs on public.canta_practice_songs for select to authenticated
  using (exists (select 1 from public.canta_practice_sessions where id = session_id));
create policy canta_add_own_practice_song on public.canta_practice_songs for insert to authenticated
  with check (exists (select 1 from public.canta_practice_sessions where id = session_id and created_by = (select auth.uid())));
create policy canta_read_singers on public.canta_singers for select to authenticated
  using ((select canta_private.is_organizer()) or group_id = (select canta_private.member_group()));
create policy canta_add_group_singer on public.canta_singers for insert to authenticated
  with check ((select canta_private.is_organizer()) or group_id = (select canta_private.member_group()));
create policy canta_read_attendance on public.canta_practice_attendees for select to authenticated
  using ((select canta_private.is_organizer()) or group_id = (select canta_private.member_group()));
create policy canta_add_own_attendance on public.canta_practice_attendees for insert to authenticated
  with check (exists (select 1 from public.canta_practice_sessions where id = session_id and created_by = (select auth.uid())));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('canta-study-files', 'canta-study-files', false, 26214400,
    array['application/pdf', 'audio/mpeg', 'audio/wav', 'audio/mp4', 'audio/aac', 'audio/ogg', 'audio/flac']);

create policy canta_read_study_objects on storage.objects for select to authenticated
  using (bucket_id = 'canta-study-files' and (
    (select canta_private.is_organizer()) or exists (select 1 from public.canta_song_files where object_path = name)
  ));
create policy canta_upload_study_objects on storage.objects for insert to authenticated
  with check (bucket_id = 'canta-study-files' and (select canta_private.is_organizer())
    and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(pdf|mp3|wav|m4a|aac|ogg|flac)$');
create policy canta_cleanup_unattached_objects on storage.objects for delete to authenticated
  using (bucket_id = 'canta-study-files' and (select canta_private.is_organizer())
    and not exists (select 1 from public.canta_song_files where object_path = name));

create function public.canta_add_song(p_id uuid, p_title text, p_composer text) returns void
  language sql security invoker set search_path = ''
  as $$
    insert into public.canta_songs (id, title, composer)
    values (p_id, btrim(p_title), nullif(btrim(p_composer), ''))
    on conflict (id) do nothing;
  $$;

create function public.canta_attach_song_file(
  p_song_id uuid, p_kind text, p_title text, p_voice text, p_path text, p_media_type text, p_size integer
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
  insert into public.canta_song_files (song_id, voice_part_id, kind, title, object_path, media_type, size_bytes)
  values (p_song_id, part_id, p_kind, btrim(p_title), p_path, p_media_type, p_size);
end
$$;

create function public.canta_publish_priority(p_id uuid, p_title text, p_message text, p_song_ids uuid[])
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if not canta_private.is_organizer() then raise exception 'Organizer access required' using errcode = '42501'; end if;
  if coalesce(cardinality(p_song_ids), 0) > 40 then raise exception 'Too many songs'; end if;
  insert into public.canta_priority_posts (id, title, message) values (p_id, btrim(p_title), btrim(p_message))
  on conflict (id) do nothing;
  if not found then return; end if;
  insert into public.canta_priority_songs (post_id, song_id)
  select distinct p_id, song_id from unnest(p_song_ids) as song_id;
end
$$;

create function public.canta_log_practice(
  p_id uuid, p_group_id text, p_starts_at timestamptz, p_ends_at timestamptz,
  p_venue text, p_song_ids uuid[], p_attendees text[]
) returns void language plpgsql security invoker set search_path = '' as $$
begin
  if not (canta_private.is_organizer() or coalesce(canta_private.member_group() = p_group_id, false)) then
    raise exception 'Practice group access required' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_song_ids), 0) not between 1 and 40
     or coalesce(cardinality(p_attendees), 0) not between 1 and 100
     or exists (select 1 from unnest(p_attendees) as name where name is null or char_length(btrim(name)) not between 1 and 100) then
    raise exception 'Enter at least one valid practice song and attendee';
  end if;

  insert into public.canta_practice_sessions (id, group_id, starts_at, ends_at, venue)
  values (p_id, p_group_id, p_starts_at, p_ends_at, btrim(p_venue)) on conflict (id) do nothing;
  if not found then
    if exists (select 1 from public.canta_practice_sessions
               where id = p_id and group_id = p_group_id and created_by = (select auth.uid())) then return; end if;
    raise exception 'Practice ID already exists';
  end if;

  insert into public.canta_practice_songs (session_id, song_id)
  select distinct p_id, song_id from unnest(p_song_ids) as song_id;

  insert into public.canta_singers (group_id, display_name)
  select p_group_id, min(btrim(name)) from unnest(p_attendees) as name group by lower(btrim(name))
  order by lower(btrim(name)) on conflict (group_id, name_key) do nothing;
  insert into public.canta_practice_attendees (session_id, group_id, singer_id)
  select p_id, p_group_id, id from public.canta_singers
  where group_id = p_group_id and name_key in (select lower(btrim(name)) from unnest(p_attendees) as name);
end
$$;

revoke execute on function public.canta_add_song(uuid, text, text),
  public.canta_attach_song_file(uuid, text, text, text, text, text, integer),
  public.canta_publish_priority(uuid, text, text, uuid[]),
  public.canta_log_practice(uuid, text, timestamptz, timestamptz, text, uuid[], text[])
  from public, anon;
grant execute on function public.canta_add_song(uuid, text, text),
  public.canta_attach_song_file(uuid, text, text, text, text, text, integer),
  public.canta_publish_priority(uuid, text, text, uuid[]),
  public.canta_log_practice(uuid, text, timestamptz, timestamptz, text, uuid[], text[])
  to authenticated;

commit;
