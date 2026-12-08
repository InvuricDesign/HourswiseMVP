-- Spec B M05.05: the Projects list and Home show calculated health, which needs each project's own thresholds.
-- The return shape changes, so both functions are dropped and created again with the same access.

drop function if exists public.project_rows(uuid);
drop function if exists public.home_projects(uuid);

create function public.project_rows(p_company uuid)
returns table(id uuid, name text, kind text, status text, client_name text, client_org_id uuid, start_date date, end_date date, updated_at timestamptz, archived_at timestamptz, pm_ids uuid[], pm_names text[], has_baseline boolean, next_milestone text, next_milestone_date date, health_settings jsonb)
language sql
stable
security definer
set search_path = ''
as $$
    select p.id, p.name, p.kind::text, p.status::text, coalesce(o.name, p.client_name), p.client_org_id, p.start_date, p.end_date,
           p.updated_at, p.archived_at,
           array(select pm.user_id from public.project_members pm join public.profiles pr on pr.id = pm.user_id
                 where pm.project_id = p.id and pm.role = 'pm' order by pr.full_name),
           array(select coalesce(pr.full_name, pr.email) from public.project_members pm join public.profiles pr on pr.id = pm.user_id
                 where pm.project_id = p.id and pm.role = 'pm' order by pr.full_name),
           exists (select 1 from public.plan_baselines b where b.project_id = p.id),
           m.title, m.day, p.health_settings
    from public.projects p
    left join public.client_organisations o on o.id = p.client_org_id
    left join lateral (
        select i.title, coalesce(i.end_date, i.start_date) as day from public.plan_items i
        where i.project_id = p.id and i.type = 'milestone' and i.review is null and i.status not in ('done', 'cancelled')
          and coalesce(i.end_date, i.start_date) >= current_date
        order by coalesce(i.end_date, i.start_date) limit 1
    ) m on true
    where p.company_id = p_company and public.is_company_member(p_company) and public.can_view_project(p.id)
    order by p.updated_at desc;
$$;

create function public.home_projects(p_company uuid)
returns table(id uuid, name text, kind text, status text, client_name text, client_org_id uuid, start_date date, end_date date, updated_at timestamptz, scope_summary text, deliverable_count integer, my_role text, pm_names text[], member_count integer, contact_count integer, document_count integer, has_baseline boolean, next_milestone text, next_milestone_date date, client_people integer, setup_marks jsonb, health_settings jsonb)
language sql
stable
security definer
set search_path = ''
as $$
    select p.id, p.name, p.kind::text, p.status::text, coalesce(o.name, p.client_name), p.client_org_id, p.start_date, p.end_date, p.updated_at,
           p.scope_summary, coalesce(jsonb_array_length(p.deliverables), 0),
           (select pm.role::text from public.project_members pm where pm.project_id = p.id and pm.user_id = (select auth.uid())),
           array(select coalesce(pr.full_name, pr.email) from public.project_members pm join public.profiles pr on pr.id = pm.user_id
                 where pm.project_id = p.id and pm.role = 'pm' order by pr.full_name),
           (select count(*)::int from public.project_members pm where pm.project_id = p.id and pm.role <> 'client'),
           (select count(*)::int from public.project_contacts c where c.project_id = p.id),
           (select count(*)::int from public.project_documents d where d.project_id = p.id),
           exists (select 1 from public.plan_baselines b where b.project_id = p.id),
           m.title, m.day,
           ((select count(*) from public.project_members pm where pm.project_id = p.id and pm.role = 'client')
            + (select count(*) from public.invitations i
               where i.company_id = p.company_id and i.kind = 'client' and i.status = 'sent' and p.id = any (i.project_ids)))::int,
           p.setup_marks, p.health_settings
    from public.projects p
    left join public.client_organisations o on o.id = p.client_org_id
    left join lateral (
        select i.title, coalesce(i.end_date, i.start_date) as day from public.plan_items i
        where i.project_id = p.id and i.type = 'milestone' and i.review is null and i.status not in ('done', 'cancelled')
          and coalesce(i.end_date, i.start_date) >= current_date
        order by coalesce(i.end_date, i.start_date) limit 1
    ) m on true
    where p.company_id = p_company and p.archived_at is null and public.can_view_project(p.id)
    order by p.updated_at desc;
$$;


revoke execute on function public.project_rows(uuid) from public, anon;
grant execute on function public.project_rows(uuid) to authenticated;
revoke execute on function public.home_projects(uuid) from public, anon;
grant execute on function public.home_projects(uuid) to authenticated;
