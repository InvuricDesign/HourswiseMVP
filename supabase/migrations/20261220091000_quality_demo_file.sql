-- A demo's uploaded video for a client user it is shared with (M16.03). The storage policy checks the same.
create or replace function public.portal_demo_file(p_demo uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
    select jsonb_build_object('path', d.file_path, 'fileName', d.file_name)
    from public.demos d
    where d.id = p_demo and d.file_path is not null and (select auth.uid()) = any (d.shared_with)
      and public.portal_can_see(d.project_id, (select auth.uid()));
$$;
revoke execute on function public.portal_demo_file(uuid) from public, anon;
grant execute on function public.portal_demo_file(uuid) to authenticated;
