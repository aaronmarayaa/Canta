begin;

alter table public.canta_groups alter column id set default gen_random_uuid()::text;
alter table public.canta_groups add constraint canta_group_name_length
  check (name = btrim(name) and char_length(name) between 1 and 100);
create unique index canta_groups_name_ci on public.canta_groups (lower(name));

create table public.canta_roles (
  id text primary key default gen_random_uuid()::text,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 100 and lower(name) <> 'admin'),
  access_level text not null check (access_level in ('member','organizer')),
  unique (id, access_level)
);
create unique index canta_roles_name_ci on public.canta_roles (lower(name));
insert into public.canta_roles (id, name, access_level)
values ('member','Member','member'), ('organizer','Organizer','organizer');

-- Existing profiles retain their original access level. Named roles must match it.
alter table public.canta_profiles add column custom_role_id text,
  add foreign key (custom_role_id, role) references public.canta_roles (id, access_level),
  add check (not is_admin or custom_role_id is null);
create index canta_profiles_custom_role on public.canta_profiles (custom_role_id) where custom_role_id is not null;

alter table public.canta_roles enable row level security;
revoke all on public.canta_roles from public, anon, authenticated;
grant select, insert (name, access_level) on public.canta_roles to authenticated;
grant insert (name) on public.canta_groups to authenticated;

alter policy canta_read_groups on public.canta_groups using
  ((select canta_private.is_organizer()) or id = (select canta_private.member_group()));
create policy canta_read_roles on public.canta_roles for select to authenticated using (
  exists (select from public.canta_profiles p where p.id = (select auth.uid())
    and (p.is_admin or canta_roles.id = coalesce(p.custom_role_id, p.role)))
);
create policy canta_admin_add_groups on public.canta_groups for insert to authenticated with check (
  exists (select from public.canta_profiles where id = (select auth.uid()) and is_admin)
);
create policy canta_admin_add_roles on public.canta_roles for insert to authenticated with check (
  exists (select from public.canta_profiles where id = (select auth.uid()) and is_admin)
);

create function public.canta_my_workspace() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'display_name', p.display_name, 'role', p.role,
    'role_id', coalesce(p.custom_role_id, p.role), 'is_admin', p.is_admin, 'group_id', p.group_id,
    'groups', (select coalesce(jsonb_agg(to_jsonb(g) order by lower(g.name), g.id), '[]') from public.canta_groups g),
    'roles', (select coalesce(jsonb_agg(to_jsonb(r) order by lower(r.name), r.id), '[]') from public.canta_roles r))
  from public.canta_profiles p where p.id = (select auth.uid())
$$;
revoke all on function public.canta_my_workspace() from public, anon;
grant execute on function public.canta_my_workspace() to authenticated;

create or replace function canta_private.apply_managed_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  assignment jsonb := new.raw_app_meta_data->'canta_managed_profile';
  chosen public.canta_roles%rowtype;
begin
  if assignment is null then return new; end if;
  if tg_op = 'UPDATE' and assignment is not distinct from old.raw_app_meta_data->'canta_managed_profile' then return new; end if;
  select * into strict chosen from public.canta_roles where id = coalesce(assignment->>'role_id', assignment->>'role');
  insert into public.canta_profiles as p (id, display_name, role, custom_role_id, group_id)
  values (new.id, btrim(assignment->>'name'), chosen.access_level, nullif(chosen.id, chosen.access_level), assignment->>'group')
  on conflict (id) do update set display_name = excluded.display_name, role = excluded.role,
    custom_role_id = excluded.custom_role_id, group_id = excluded.group_id
    where not p.is_admin or (chosen.id = 'organizer' and excluded.group_id is null);
  if not found then raise exception 'Admin profiles are protected'; end if;
  return new;
end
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
        coalesce(p.custom_role_id, p.role) as role, coalesce(p.group_id, case when p.id is null then u.raw_user_meta_data->>'requested_group' end) as group_id,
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

commit;
