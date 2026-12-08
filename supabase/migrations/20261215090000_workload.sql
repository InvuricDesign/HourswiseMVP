-- Spec C Part 3: workload (M12.03), capacity forecast (M12.04), suggestions (M12.05), reassignment (M09.03).
-- A person's load counts ALL their projects; work on projects the viewer can't see comes back as hours only,
-- without its title, project or id (Ankit, 7 Dec 2026: other projects' details only if you can see them).

create or replace function public.workload_items(p_company uuid, p_users uuid[], p_from date, p_to date)
returns table (item_id uuid, project_id uuid, project_name text, title text, owner_id uuid, type text, status text,
               start_date date, end_date date, effort_hours numeric, visible boolean)
language sql
stable
security definer
set search_path = ''
as $$
    select case when v.visible then i.id end, case when v.visible then p.id end, case when v.visible then p.name end,
           case when v.visible then i.title end, i.owner_id, i.type, i.status, i.start_date, i.end_date, i.effort_hours, v.visible
      from public.plan_items i
      join public.projects p on p.id = i.project_id and p.company_id = p_company and p.archived_at is null and p.deleted_at is null and p.status <> 'closed'
      cross join lateral (select public.can_view_project(p.id) as visible) v
     where public.is_company_member(p_company)
       and cardinality(p_users) <= 500
       and i.owner_id = any(p_users)
       and i.review is null
       and i.type in ('task', 'deliverable')
       and i.status not in ('done', 'cancelled')
       and i.start_date is not null and i.end_date is not null
       and i.start_date <= p_to and i.end_date >= p_from;
$$;
revoke execute on function public.workload_items(uuid, uuid[], date, date) from public, anon;
grant execute on function public.workload_items(uuid, uuid[], date, date) to authenticated;
