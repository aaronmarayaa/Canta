begin;

alter table public.canta_profiles add column if not exists is_admin boolean not null default false;
alter table public.canta_profiles drop constraint if exists canta_admin_is_organizer;
alter table public.canta_profiles add constraint canta_admin_is_organizer check (not is_admin or role = 'organizer');
grant select (id, is_admin) on public.canta_profiles to service_role;

-- A previously issued access token must also lose database access after an archive.
create or replace function canta_private.account_enabled() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select from auth.users u where u.id = (select auth.uid())
    and (u.banned_until is null or u.banned_until <= now()) and u.deleted_at is null)
$$;
revoke all on function canta_private.account_enabled() from public, anon;
grant execute on function canta_private.account_enabled() to authenticated;

alter policy canta_read_own_profile on public.canta_profiles
  using (id = (select auth.uid()) and (select canta_private.account_enabled()));

create or replace function canta_private.has_profile() returns boolean
language sql stable security invoker set search_path = '' as $$
  select (select canta_private.account_enabled()) and exists
    (select from public.canta_profiles where id = (select auth.uid()))
$$;
create or replace function canta_private.is_organizer() returns boolean
language sql stable security invoker set search_path = '' as $$
  select (select canta_private.account_enabled()) and exists
    (select from public.canta_profiles where id = (select auth.uid()) and role = 'organizer')
$$;
create or replace function canta_private.member_group() returns text
language sql stable security invoker set search_path = '' as $$
  select group_id from public.canta_profiles
  where id = (select auth.uid()) and role = 'member' and (select canta_private.account_enabled())
$$;

create or replace function public.canta_admin_accounts(p_search text default '', p_status text default 'all', p_offset integer default 0)
returns table (id uuid, email text, display_name text, role text, group_id text, is_admin boolean, status text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (select canta_private.account_enabled()) or not exists
    (select from public.canta_profiles p where p.id = (select auth.uid()) and p.is_admin) then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  return query
    select a.* from (
      select u.id, u.email::text, coalesce(p.display_name, nullif(left(u.raw_user_meta_data->>'display_name', 100), ''), u.email)::text as display_name,
        p.role, coalesce(p.group_id, case when p.id is null then u.raw_user_meta_data->>'requested_group' end) as group_id,
        coalesce(p.is_admin, false) as is_admin,
        case when u.banned_until > now() then 'archived'
             when p.id is null or u.email_confirmed_at is null then 'pending' else 'active' end as status
      from auth.users u left join public.canta_profiles p on p.id = u.id
      where u.deleted_at is null and u.email is not null
    ) a
    where (p_status = 'all' or a.status = p_status)
      and (strpos(lower(a.email), lower(left(p_search, 254))) > 0 or strpos(lower(a.display_name), lower(left(p_search, 254))) > 0)
    order by lower(a.display_name), a.id limit 11 offset greatest(p_offset, 0);
end
$$;
revoke all on function public.canta_admin_accounts(text, text, integer) from public, anon;
grant execute on function public.canta_admin_accounts(text, text, integer) to authenticated;

-- Supabase Auth writes trusted app metadata and the profile in the same transaction.
create or replace function canta_private.apply_managed_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  assignment jsonb := new.raw_app_meta_data->'canta_managed_profile';
begin
  if assignment is null then return new; end if;
  if tg_op = 'UPDATE' and assignment is not distinct from old.raw_app_meta_data->'canta_managed_profile' then return new; end if;
  insert into public.canta_profiles as p (id, display_name, role, group_id)
  values (new.id, btrim(assignment->>'name'), assignment->>'role', assignment->>'group')
  on conflict (id) do update set display_name = excluded.display_name, role = excluded.role, group_id = excluded.group_id
    where not p.is_admin or (excluded.role = 'organizer' and excluded.group_id is null);
  if not found then raise exception 'Admin profiles are protected'; end if;
  return new;
end
$$;
revoke all on function canta_private.apply_managed_profile() from public, anon, authenticated;
drop trigger if exists canta_apply_managed_profile on auth.users;
create trigger canta_apply_managed_profile after insert or update of raw_app_meta_data on auth.users
for each row execute function canta_private.apply_managed_profile();

commit;
