-- Spec C M12.01: when leave is added, the PMs of every project the person works on hear about due work, even
-- projects the person adding it can't see. Only names, ids and PMs; only for people the caller may manage.
create or replace function public.person_projects(p_company uuid, p_user uuid)
returns table (project_id uuid, name text, pm_ids uuid[])
language sql
stable
security definer
set search_path = ''
as $$
    select p.id, p.name,
           array(select pm.user_id from public.project_members pm where pm.project_id = p.id and pm.role = 'pm')
    from public.project_members m
    join public.projects p on p.id = m.project_id
    where m.user_id = p_user and m.role in ('pm', 'member') and p.company_id = p_company
      and p.archived_at is null and p.deleted_at is null
      and public.can_manage_person(p_company, p_user);
$$;
revoke execute on function public.person_projects(uuid, uuid) from public, anon;
grant execute on function public.person_projects(uuid, uuid) to authenticated;
