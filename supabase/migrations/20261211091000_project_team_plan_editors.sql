-- Plan edit permission on the Team page: project_team also returns can_edit_plan per member (same function otherwise).
create or replace function public.project_team(p_project uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
    select case when not public.can_view_project(p_project) then null else jsonb_build_object(
        'can_manage', public.can_manage_project(p_project),
        'members', coalesce((
            select jsonb_agg(jsonb_build_object(
                'user_id', pm.user_id, 'name', pr.full_name, 'email', pr.email, 'role', pm.role,
                'client_role', cm.role, 'approver', coalesce(cm.is_approver, false), 'membership_id', cm.id,
                'active', coalesce(m.status = 'active', cm.status = 'active', false),
                'can_edit_plan', pm.can_edit_plan)
                order by pm.role, lower(coalesce(pr.full_name, pr.email)))
            from public.project_members pm
            join public.projects p on p.id = pm.project_id
            join public.profiles pr on pr.id = pm.user_id
            left join public.company_members m on m.company_id = p.company_id and m.user_id = pm.user_id
            left join public.client_memberships cm on cm.client_org_id = p.client_org_id and cm.user_id = pm.user_id and pm.role = 'client'
            where pm.project_id = p_project), '[]'::jsonb),
        'candidates', case when not public.can_manage_project(p_project) then '[]'::jsonb else coalesce((
            select jsonb_agg(x order by x ->> 'kind', lower(x ->> 'name')) from (
                select jsonb_build_object('user_id', m.user_id, 'name', coalesce(pr.full_name, pr.email), 'email', pr.email, 'kind', 'internal', 'role', m.role) as x
                from public.projects p
                join public.company_members m on m.company_id = p.company_id and m.status = 'active'
                join public.profiles pr on pr.id = m.user_id
                where p.id = p_project and not exists (select 1 from public.project_members pm where pm.project_id = p.id and pm.user_id = m.user_id)
                union all
                select jsonb_build_object('user_id', c.user_id, 'name', coalesce(pr.full_name, pr.email), 'email', pr.email, 'kind', 'client', 'role', c.role, 'approver', c.is_approver)
                from public.projects p
                join public.client_memberships c on c.client_org_id = p.client_org_id and c.status = 'active'
                join public.profiles pr on pr.id = c.user_id
                where p.id = p_project and not exists (select 1 from public.project_members pm where pm.project_id = p.id and pm.user_id = c.user_id)
            ) s), '[]'::jsonb) end
    ) end;
$$;
