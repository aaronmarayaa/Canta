begin;

alter table public.canta_profiles add column username text unique
  check (username ~ '^[a-z0-9][a-z0-9._-]{2,31}$');
grant select (username) on public.canta_profiles to service_role;

create or replace function canta_private.apply_managed_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  assignment jsonb := new.raw_app_meta_data->'canta_managed_profile';
  chosen public.canta_roles%rowtype;
begin
  if assignment is null then return new; end if;
  if tg_op = 'UPDATE' and assignment is not distinct from old.raw_app_meta_data->'canta_managed_profile' then return new; end if;
  select * into strict chosen from public.canta_roles where id = coalesce(assignment->>'role_id', assignment->>'role');
  insert into public.canta_profiles as p (id, display_name, role, custom_role_id, group_id, username)
  values (new.id, btrim(assignment->>'name'), chosen.access_level, nullif(chosen.id, chosen.access_level),
    assignment->>'group', nullif(lower(btrim(assignment->>'username')), ''))
  on conflict (id) do update set display_name = excluded.display_name, role = excluded.role,
    custom_role_id = excluded.custom_role_id, group_id = excluded.group_id, username = coalesce(excluded.username, p.username)
    where not p.is_admin or (chosen.id = 'organizer' and excluded.group_id is null);
  if not found then raise exception 'Admin profiles are protected'; end if;
  return new;
end
$$;

-- Only the sign-in and account-management functions may resolve a username to an Auth identity.
create function public.canta_login_identity(p_username text) returns table (id uuid, email text)
language sql stable security definer set search_path = '' as $$
  select u.id, u.email::text from public.canta_profiles p join auth.users u on u.id = p.id
  where p.username = p_username and u.deleted_at is null
$$;
revoke all on function public.canta_login_identity(text) from public, anon, authenticated;
grant execute on function public.canta_login_identity(text) to service_role;

drop function public.canta_admin_accounts(text, text, integer);
create function public.canta_admin_accounts(p_search text default '', p_status text default 'all', p_offset integer default 0)
returns table (id uuid, email text, display_name text, role text, group_id text, is_admin boolean, status text, username text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (select canta_private.account_enabled()) or not exists
    (select from public.canta_profiles p where p.id = (select auth.uid()) and p.is_admin) then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  return query
    select a.* from (
      select u.id, case when lower(u.email) not like '%@login.canta.invalid' then u.email::text end as email,
        coalesce(p.display_name, nullif(left(u.raw_user_meta_data->>'display_name', 100), ''), u.email)::text as display_name,
        coalesce(p.custom_role_id, p.role) as role, coalesce(p.group_id, case when p.id is null then u.raw_user_meta_data->>'requested_group' end) as group_id,
        coalesce(p.is_admin, false) as is_admin,
        case when u.banned_until > now() then 'archived'
             when p.id is null or u.email_confirmed_at is null then 'pending' else 'active' end as status,
        p.username
      from auth.users u left join public.canta_profiles p on p.id = u.id
      where u.deleted_at is null and u.email is not null
    ) a
    where (p_status = 'all' or a.status = p_status)
      and (strpos(lower(a.email), lower(left(p_search, 254))) > 0 or strpos(lower(a.display_name), lower(left(p_search, 254))) > 0
           or strpos(a.username, lower(left(p_search, 254))) > 0)
    order by lower(a.display_name), a.id limit 11 offset greatest(p_offset, 0);
end
$$;
revoke all on function public.canta_admin_accounts(text, text, integer) from public, anon;
grant execute on function public.canta_admin_accounts(text, text, integer) to authenticated;

commit;
