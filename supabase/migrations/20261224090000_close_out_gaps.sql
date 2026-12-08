-- Close out gaps (build plan step 3, 8 December 2026).
-- C2: project setup knows whether check-ins are on. C7: removing a person reassigns or unassigns their open tasks and
-- actions. C8: a requirement becomes Delivered when every linked item is Done (and goes back to open if one reopens).

-- ---------------------------------------------------------------------------
-- C2. Check-ins on: the project's own setting, else the workspace default, else on (Spec C M08.02).
-- ---------------------------------------------------------------------------

create or replace function public.check_ins_on(p public.projects)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select coalesce(
        (p.check_in_settings ->> 'enabled')::boolean,
        (select (c.settings #>> '{checkIns,enabled}')::boolean from public.companies c where c.id = p.company_id),
        true);
$$;
revoke execute on function public.check_ins_on(public.projects) from public, anon;
grant execute on function public.check_ins_on(public.projects) to authenticated;

create or replace function public.project_setup_facts(p_project uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
    select case when public.can_view_project(p.id) then jsonb_build_object(
        'has_start', p.start_date is not null,
        'documents', (select count(*) from public.project_documents d where d.project_id = p.id),
        'team', (select count(*) from public.project_members pm where pm.project_id = p.id and pm.role in ('pm', 'member')),
        'client_people', (select count(*) from public.project_members pm where pm.project_id = p.id and pm.role = 'client')
                         + (select count(*) from public.invitations i
                            where i.company_id = p.company_id and i.kind = 'client' and i.status = 'sent' and p.id = any (i.project_ids)),
        'has_baseline', exists (select 1 from public.plan_baselines b where b.project_id = p.id),
        'marks', p.setup_marks,
        'check_ins_on', public.check_ins_on(p)
    ) end
    from public.projects p where p.id = p_project;
$$;

drop function public.home_projects(uuid);
create function public.home_projects(p_company uuid)
returns table (
    id uuid, name text, kind text, status text, client_name text, client_org_id uuid, start_date date, end_date date,
    updated_at timestamptz, scope_summary text, deliverable_count integer, my_role text, pm_names text[], member_count integer,
    contact_count integer, document_count integer, has_baseline boolean, next_milestone text, next_milestone_date date,
    client_people integer, setup_marks jsonb, health_settings jsonb, check_ins_on boolean
)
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
           p.setup_marks, p.health_settings, public.check_ins_on(p)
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
revoke execute on function public.home_projects(uuid) from public, anon;
grant execute on function public.home_projects(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- C7. Removing a person (M03.06, M03.07): what they leave behind, and a new owner (or none) per project.
-- ---------------------------------------------------------------------------

drop function public.member_footprint(uuid, uuid);
create function public.member_footprint(p_company uuid, p_user uuid)
returns table (project_id uuid, project_name text, project_role text, only_pm boolean, open_tasks integer, open_actions integer)
language sql
stable
security definer
set search_path = ''
as $$
    select p.id, p.name, pm.role::text,
           pm.role = 'pm' and not exists (select 1 from public.project_members o where o.project_id = p.id and o.role = 'pm' and o.user_id <> p_user),
           -- Archived, closed and deleted projects are read only: their records stay as they were.
           case when p.archived_at is null and p.deleted_at is null and p.status <> 'closed' then
               (select count(*)::int from public.plan_items i where i.project_id = p.id and i.owner_id = p_user and i.review is null
                  and i.status not in ('done', 'cancelled')) else 0 end,
           case when p.archived_at is null and p.deleted_at is null and p.status <> 'closed' then
               (select count(*)::int from public.action_items a where a.project_id = p.id and a.owner_id = p_user and a.status in ('open', 'waiting')) else 0 end
    from public.project_members pm join public.projects p on p.id = pm.project_id
    where p.company_id = p_company and pm.user_id = p_user
      and (public.is_company_admin(p_company) or p_user = (select auth.uid()))
    order by p.name;
$$;
revoke execute on function public.member_footprint(uuid, uuid) from public, anon;
grant execute on function public.member_footprint(uuid, uuid) to authenticated;

drop function public.remove_member(uuid, uuid, jsonb);
create function public.remove_member(p_company uuid, p_user uuid, p_new_pms jsonb, p_new_owners jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    uid uuid := (select auth.uid());
    m public.company_members;
    r record;
    new_pm uuid;
    new_owner uuid;
    missing jsonb := '[]'::jsonb;
    moved int := 0;
    tasks_moved int := 0;
    tasks_unassigned int := 0;
    n int;
begin
    if not (public.is_company_admin(p_company) or (p_user = uid and public.is_company_member(p_company))) then
        return jsonb_build_object('ok', false, 'reason', 'not_allowed');
    end if;
    select * into m from public.company_members where company_id = p_company and user_id = p_user for update;
    if not found or m.status::text = 'removed' then
        return jsonb_build_object('ok', false, 'reason', 'not_found');
    end if;
    if m.role = 'admin' and public.admins_without(p_company, p_user) = 0 then
        return jsonb_build_object('ok', false, 'reason', 'last_admin');
    end if;

    for r in select f.project_id, f.project_name from public.member_footprint(p_company, p_user) f where f.only_pm loop
        new_pm := nullif(coalesce(p_new_pms, '{}'::jsonb) ->> r.project_id::text, '')::uuid;
        if new_pm is null or new_pm = p_user or not exists (
            select 1 from public.company_members o where o.company_id = p_company and o.user_id = new_pm and o.status = 'active' and o.role::text <> 'leadership') then
            missing := missing || jsonb_build_object('id', r.project_id, 'name', r.project_name);
        end if;
    end loop;
    if jsonb_array_length(missing) > 0 then
        return jsonb_build_object('ok', false, 'reason', 'needs_pm', 'projects', missing);
    end if;

    for r in select f.project_id from public.member_footprint(p_company, p_user) f where f.only_pm loop
        insert into public.project_members (project_id, user_id, company_id, role, added_by)
        values (r.project_id, (p_new_pms ->> r.project_id::text)::uuid, p_company, 'pm', uid)
        on conflict (project_id, user_id) do update set role = 'pm';
        moved := moved + 1;
    end loop;

    -- Open tasks and actions go to the chosen person on that project, or are left unassigned (M03.06, M03.07).
    for r in select f.project_id from public.member_footprint(p_company, p_user) f where f.open_tasks > 0 or f.open_actions > 0 loop
        new_owner := nullif(coalesce(p_new_owners, '{}'::jsonb) ->> r.project_id::text, '')::uuid;
        if new_owner is not null and (new_owner = p_user or not exists (
            select 1 from public.project_members pm join public.company_members cm on cm.company_id = p_company and cm.user_id = pm.user_id and cm.status = 'active'
            where pm.project_id = r.project_id and pm.user_id = new_owner and pm.role in ('pm', 'member'))) then
            new_owner := null;
        end if;
        update public.plan_items set owner_id = new_owner
        where project_id = r.project_id and owner_id = p_user and review is null and status not in ('done', 'cancelled');
        get diagnostics n = row_count;
        if new_owner is null then tasks_unassigned := tasks_unassigned + n; else tasks_moved := tasks_moved + n; end if;
        update public.action_items set owner_id = new_owner
        where project_id = r.project_id and owner_id = p_user and status in ('open', 'waiting');
    end loop;

    delete from public.project_members pm using public.projects p
    where p.id = pm.project_id and p.company_id = p_company and pm.user_id = p_user;
    update public.company_members set status = 'removed', deactivated_at = now(), changed_by = uid where company_id = p_company and user_id = p_user;
    update public.profiles set last_company_id = null where id = p_user and last_company_id = p_company;
    return jsonb_build_object('ok', true, 'new_pms', moved, 'tasks_moved', tasks_moved, 'tasks_unassigned', tasks_unassigned);
end;
$$;
revoke execute on function public.remove_member(uuid, uuid, jsonb, jsonb) from public, anon;
grant execute on function public.remove_member(uuid, uuid, jsonb, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- C8. Requirements follow their linked work (M06.07): Delivered when every linked item is Done; back to open when one
-- reopens. Verified (the PM's word, M17.01) is never changed here.
-- ---------------------------------------------------------------------------

create or replace function public.refresh_requirement(p_requirement uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    total int;
    done int;
begin
    select count(*), count(*) filter (where i.status = 'done') into total, done
    from public.requirement_links l join public.plan_items i on i.id = l.plan_item_id
    where l.requirement_id = p_requirement and i.review is null and i.status <> 'cancelled';
    update public.project_requirements
       set status = case when total > 0 and done = total then 'delivered' else 'open' end
     where id = p_requirement and status <> 'verified'
       and status is distinct from (case when total > 0 and done = total then 'delivered' else 'open' end);
end;
$$;
revoke execute on function public.refresh_requirement(uuid) from public, anon, authenticated;

create or replace function public.requirements_follow_items()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    rid uuid;
begin
    if tg_table_name = 'requirement_links' then
        perform public.refresh_requirement(case when tg_op = 'DELETE' then old.requirement_id else new.requirement_id end);
    else
        for rid in select l.requirement_id from public.requirement_links l where l.plan_item_id = new.id loop
            perform public.refresh_requirement(rid);
        end loop;
    end if;
    return null;
end;
$$;
revoke execute on function public.requirements_follow_items() from public, anon, authenticated;

create trigger plan_items_requirements after update of status, review on public.plan_items
    for each row when (old.status is distinct from new.status or old.review is distinct from new.review)
    execute function public.requirements_follow_items();
create trigger requirement_links_follow after insert or delete on public.requirement_links
    for each row execute function public.requirements_follow_items();

-- Bring existing requirements in line once.
select public.refresh_requirement(r.id) from public.project_requirements r where r.status <> 'verified';
