begin;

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
