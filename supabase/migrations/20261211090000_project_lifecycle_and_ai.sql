-- Spec B part 4: M05.05 to M05.10, and the plan edit permission (Ankit, 8 Dec 2026).
-- 1. Team Members edit the plan only when the project's PM gives them permission (Team page).
-- 2. Archive (read only), restore, delete with 30 days to restore, then purged.
-- 3. Health note and thresholds per project (health itself is worked out by the app, never stored).
-- 4. AI summary, next steps and the assistant's history, each per person and project.

-- ---------------------------------------------------------------------------
-- 1. Project lifecycle columns
-- ---------------------------------------------------------------------------

alter table public.projects
    add column deleted_at timestamptz,
    add column deleted_by uuid references auth.users (id) on delete set null,
    add column health_note text check (health_note is null or char_length(health_note) <= 500),
    add column health_note_by uuid references auth.users (id) on delete set null,
    add column health_note_at timestamptz,
    -- M05.05: thresholds are project settings; missing keys use the spec's starting values.
    add column health_settings jsonb not null default '{}'::jsonb check (jsonb_typeof(health_settings) = 'object');

create index projects_deleted_idx on public.projects (deleted_at) where deleted_at is not null;

alter table public.project_members add column can_edit_plan boolean not null default false;

-- ---------------------------------------------------------------------------
-- 2. Access: deleted projects disappear; archived projects are read only
-- ---------------------------------------------------------------------------

create or replace function public.can_view_project(target_project uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1 from public.projects p
        where p.id = target_project
          and p.deleted_at is null
          and public.is_company_member(p.company_id)
          and (public.sees_all_projects(p.company_id)
               or exists (select 1 from public.project_members pm where pm.project_id = p.id and pm.user_id = (select auth.uid())))
    );
$$;

-- Every write on a project and its records checks this: an archived or deleted project changes nothing.
create or replace function public.can_manage_project(target_project uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1 from public.projects p
        where p.id = target_project
          and p.archived_at is null and p.deleted_at is null
          and (public.is_company_admin(p.company_id)
               or (public.is_company_member(p.company_id)
                   and exists (select 1 from public.project_members pm where pm.project_id = p.id and pm.user_id = (select auth.uid()) and pm.role = 'pm')))
    );
$$;

create or replace function public.can_work_on_project(target_project uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1 from public.projects p
        where p.id = target_project
          and p.archived_at is null and p.deleted_at is null
          and public.is_company_member(p.company_id)
          and public.can_view_project(p.id)
          and coalesce(public.my_role_in(p.company_id), '') <> 'leadership'
    );
$$;

-- PMs and Admins, or a Team Member the PM gave permission to (M07.04 answer). Approval stays PM only.
create or replace function public.can_edit_plan(target_project uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select public.can_manage_project(target_project)
        or exists (
            select 1 from public.projects p
            join public.project_members pm on pm.project_id = p.id
            where p.id = target_project and p.archived_at is null and p.deleted_at is null
              and public.is_company_member(p.company_id)
              and pm.user_id = (select auth.uid()) and pm.role = 'member' and pm.can_edit_plan
        );
$$;
revoke execute on function public.can_edit_plan(uuid) from public, anon;
grant execute on function public.can_edit_plan(uuid) to authenticated;

drop policy if exists "plan_items: pms add" on public.plan_items;
drop policy if exists "plan_items: pms change" on public.plan_items;
drop policy if exists "plan_items: pms remove" on public.plan_items;
create policy "plan_items: editors add" on public.plan_items for insert to authenticated with check (public.can_edit_plan(project_id));
create policy "plan_items: editors change" on public.plan_items for update to authenticated using (public.can_edit_plan(project_id)) with check (public.can_edit_plan(project_id));
create policy "plan_items: editors remove" on public.plan_items for delete to authenticated using (public.can_edit_plan(project_id));

drop policy if exists "plan_dependencies: pms add" on public.plan_dependencies;
drop policy if exists "plan_dependencies: pms change" on public.plan_dependencies;
drop policy if exists "plan_dependencies: pms remove" on public.plan_dependencies;
create policy "plan_dependencies: editors add" on public.plan_dependencies for insert to authenticated with check (public.can_edit_plan(project_id));
create policy "plan_dependencies: editors change" on public.plan_dependencies for update to authenticated using (public.can_edit_plan(project_id)) with check (public.can_edit_plan(project_id));
create policy "plan_dependencies: editors remove" on public.plan_dependencies for delete to authenticated using (public.can_edit_plan(project_id));

drop policy if exists "plan_drafts: pms add" on public.plan_drafts;
drop policy if exists "plan_drafts: pms change" on public.plan_drafts;
drop policy if exists "plan_drafts: pms remove" on public.plan_drafts;
create policy "plan_drafts: editors add" on public.plan_drafts for insert to authenticated with check (public.can_edit_plan(project_id) and created_by = (select auth.uid()));
create policy "plan_drafts: editors change" on public.plan_drafts for update to authenticated using (public.can_edit_plan(project_id)) with check (public.can_edit_plan(project_id));
create policy "plan_drafts: editors remove" on public.plan_drafts for delete to authenticated using (public.can_edit_plan(project_id));

-- Requirement links follow the plan's edit rights too.
drop policy if exists "requirement_links: team add" on public.requirement_links;
drop policy if exists "requirement_links: team remove" on public.requirement_links;
create policy "requirement_links: editors add" on public.requirement_links for insert to authenticated with check (public.can_edit_plan(project_id));
create policy "requirement_links: editors remove" on public.requirement_links for delete to authenticated using (public.can_edit_plan(project_id));

-- The PM gives or takes the permission on the Team page.
create or replace function public.set_plan_editor(target_project uuid, target_user uuid, allowed boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
    if not public.can_manage_project(target_project) then
        return jsonb_build_object('ok', false, 'reason', 'not_pm');
    end if;
    update public.project_members set can_edit_plan = coalesce(allowed, false)
     where project_id = target_project and user_id = target_user and role = 'member';
    if not found then
        return jsonb_build_object('ok', false, 'reason', 'not_member');
    end if;
    return jsonb_build_object('ok', true);
end;
$$;
revoke execute on function public.set_plan_editor(uuid, uuid, boolean) from public, anon;
grant execute on function public.set_plan_editor(uuid, uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. The active project limit: deleted projects no longer count (archived ones do, decision 7 Dec 2026)
-- ---------------------------------------------------------------------------

create or replace function public.project_limit(p_company uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
    select case when jsonb_typeof(coalesce(c.limit_overrides -> 'active_projects', pl.limits -> 'active_projects')) = 'number'
                then (coalesce(c.limit_overrides -> 'active_projects', pl.limits -> 'active_projects'))::text::int end
    from public.companies c join public.plans pl on pl.key = c.plan_key
    where c.id = p_company;
$$;
revoke execute on function public.project_limit(uuid) from public, anon, authenticated;

create or replace function public.active_project_room(p_company uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
    select case
        when lim is null then null
        else greatest(lim - (select count(*)::int from public.projects p
                             where p.company_id = p_company and p.status <> 'closed' and p.deleted_at is null), 0)
    end
    from (
        select case when jsonb_typeof(coalesce(c.limit_overrides -> 'active_projects', pl.limits -> 'active_projects')) = 'number'
                    then (coalesce(c.limit_overrides -> 'active_projects', pl.limits -> 'active_projects'))::text::int end as lim
        from public.companies c join public.plans pl on pl.key = c.plan_key
        where c.id = p_company
    ) x;
$$;
revoke execute on function public.active_project_room(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Archive, restore and delete (M05.10): PM or Admin, through these functions only
-- ---------------------------------------------------------------------------

create or replace function public.can_run_project(target_project uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    -- PM or Admin, whatever the project's state (archive, restore, delete need this even when it is read only).
    select exists (
        select 1 from public.projects p
        where p.id = target_project
          and (public.is_company_admin(p.company_id)
               or (public.is_company_member(p.company_id)
                   and exists (select 1 from public.project_members pm where pm.project_id = p.id and pm.user_id = (select auth.uid()) and pm.role = 'pm')))
    );
$$;
revoke execute on function public.can_run_project(uuid) from public, anon, authenticated;

create or replace function public.archive_project(target_project uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare p public.projects;
begin
    select * into p from public.projects where id = target_project;
    if p.id is null or p.deleted_at is not null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
    if not public.can_run_project(target_project) then return jsonb_build_object('ok', false, 'reason', 'not_pm'); end if;
    if p.archived_at is not null then return jsonb_build_object('ok', true); end if;
    update public.projects set archived_at = now() where id = target_project;
    return jsonb_build_object('ok', true, 'companyId', p.company_id);
end;
$$;

create or replace function public.restore_project(target_project uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare p public.projects; lim integer;
begin
    select * into p from public.projects where id = target_project;
    if p.id is null or p.deleted_at is not null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
    if not public.can_run_project(target_project) then return jsonb_build_object('ok', false, 'reason', 'not_pm'); end if;
    if p.archived_at is null then return jsonb_build_object('ok', true); end if;
    -- Archived projects already count; restoring is refused when the workspace is over its limit.
    lim := public.project_limit(p.company_id);
    if lim is not null and (select count(*) from public.projects x
            where x.company_id = p.company_id and x.status <> 'closed' and x.deleted_at is null) > lim then
        return jsonb_build_object('ok', false, 'reason', 'limit');
    end if;
    update public.projects set archived_at = null where id = target_project;
    return jsonb_build_object('ok', true, 'companyId', p.company_id);
end;
$$;

create or replace function public.delete_project(target_project uuid, typed_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare p public.projects;
begin
    select * into p from public.projects where id = target_project;
    if p.id is null or p.deleted_at is not null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
    if not public.can_run_project(target_project) then return jsonb_build_object('ok', false, 'reason', 'not_pm'); end if;
    if trim(coalesce(typed_name, '')) <> trim(p.name) then return jsonb_build_object('ok', false, 'reason', 'name_mismatch'); end if;
    update public.projects set deleted_at = now(), deleted_by = (select auth.uid()) where id = target_project;
    return jsonb_build_object('ok', true, 'companyId', p.company_id);
end;
$$;

-- Admins bring a deleted project back within 30 days.
create or replace function public.restore_deleted_project(target_project uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare p public.projects; room integer;
begin
    select * into p from public.projects where id = target_project;
    if p.id is null or p.deleted_at is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
    if not public.is_company_admin(p.company_id) then return jsonb_build_object('ok', false, 'reason', 'not_admin'); end if;
    if p.deleted_at < now() - interval '30 days' then return jsonb_build_object('ok', false, 'reason', 'too_late'); end if;
    room := public.active_project_room(p.company_id);
    if room is not null and room <= 0 and p.status <> 'closed' then return jsonb_build_object('ok', false, 'reason', 'limit'); end if;
    update public.projects set deleted_at = null, deleted_by = null where id = target_project;
    return jsonb_build_object('ok', true, 'companyId', p.company_id);
end;
$$;

-- Deleted projects an Admin can still restore.
create or replace function public.deleted_projects(p_company uuid)
returns table (id uuid, name text, client_name text, deleted_at timestamptz, deleted_by_name text)
language sql
stable
security definer
set search_path = ''
as $$
    select p.id, p.name, p.client_name, p.deleted_at, coalesce(pr.full_name, pr.email)
    from public.projects p left join public.profiles pr on pr.id = p.deleted_by
    where p.company_id = p_company and public.is_company_admin(p_company)
      and p.deleted_at is not null and p.deleted_at >= now() - interval '30 days'
    order by p.deleted_at desc;
$$;

-- "This project is no longer available" for a link to a deleted project, for people who were on it.
create or replace function public.project_availability(target_project uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
    select case
        when p.id is null then 'none'
        when p.deleted_at is not null and (public.is_company_member(p.company_id)
              or exists (select 1 from public.project_members pm where pm.project_id = p.id and pm.user_id = (select auth.uid()))) then 'deleted'
        when public.can_view_project(p.id) then 'ok'
        else 'none'
    end
    from (select 1) one left join public.projects p on p.id = target_project;
$$;

revoke execute on function public.archive_project(uuid), public.restore_project(uuid), public.delete_project(uuid, text),
    public.restore_deleted_project(uuid), public.deleted_projects(uuid), public.project_availability(uuid) from public, anon;
grant execute on function public.archive_project(uuid), public.restore_project(uuid), public.delete_project(uuid, text),
    public.restore_deleted_project(uuid), public.deleted_projects(uuid), public.project_availability(uuid) to authenticated;

-- Removed for good 30 days after deletion (JobRunner, service role). Their stored files go with them.
create or replace function public.purge_deleted_projects()
returns table (project_id uuid, company_id uuid)
language sql
security definer
set search_path = ''
as $$
    delete from public.projects p where p.deleted_at is not null and p.deleted_at < now() - interval '30 days'
    returning p.id, p.company_id;
$$;
revoke execute on function public.purge_deleted_projects() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Lists: deleted projects hidden (can_view_project), draft plan items never count as milestones
-- ---------------------------------------------------------------------------

create or replace function public.project_rows(p_company uuid)
returns table(id uuid, name text, kind text, status text, client_name text, client_org_id uuid, start_date date, end_date date, updated_at timestamptz, archived_at timestamptz, pm_ids uuid[], pm_names text[], has_baseline boolean, next_milestone text, next_milestone_date date)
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
           m.title, m.day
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

create or replace function public.home_projects(p_company uuid)
returns table(id uuid, name text, kind text, status text, client_name text, client_org_id uuid, start_date date, end_date date, updated_at timestamptz, scope_summary text, deliverable_count integer, my_role text, pm_names text[], member_count integer, contact_count integer, document_count integer, has_baseline boolean, next_milestone text, next_milestone_date date, client_people integer, setup_marks jsonb)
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
           p.setup_marks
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

-- ---------------------------------------------------------------------------
-- 6. AI features, each per person and project (M05.06 to M05.08)
-- ---------------------------------------------------------------------------

-- The last summary a person generated, with a fingerprint of what it was built from ("Out of date").
create table public.project_ai_summaries (
    project_id uuid not null references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    user_id uuid not null references auth.users (id) on delete cascade,
    content text not null check (char_length(content) <= 4000),
    input_hash text not null,
    created_at timestamptz not null default now(),
    primary key (project_id, user_id)
);

create table public.project_next_steps (
    project_id uuid not null references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    user_id uuid not null references auth.users (id) on delete cascade,
    steps jsonb not null default '[]'::jsonb check (jsonb_typeof(steps) = 'array'),
    -- Suggestion key to the situation it was dismissed in; it comes back only when the situation changes.
    dismissed jsonb not null default '{}'::jsonb check (jsonb_typeof(dismissed) = 'object'),
    input_hash text,
    created_at timestamptz not null default now(),
    primary key (project_id, user_id)
);

-- The assistant's conversation, kept 30 days per person per project.
create table public.assistant_messages (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    user_id uuid not null references auth.users (id) on delete cascade,
    role text not null check (role in ('user', 'assistant')),
    content text not null check (char_length(content) between 1 and 6000),
    sources jsonb not null default '[]'::jsonb check (jsonb_typeof(sources) = 'array'),
    fallback boolean not null default false,
    created_at timestamptz not null default now()
);
create index assistant_messages_thread_idx on public.assistant_messages (project_id, user_id, created_at);

create trigger project_ai_summaries_company before insert or update on public.project_ai_summaries for each row execute function public.check_project_company();
create trigger project_next_steps_company before insert or update on public.project_next_steps for each row execute function public.check_project_company();
create trigger assistant_messages_company before insert or update on public.assistant_messages for each row execute function public.check_project_company();

alter table public.project_ai_summaries enable row level security;
alter table public.project_next_steps enable row level security;
alter table public.assistant_messages enable row level security;

create policy "project_ai_summaries: own" on public.project_ai_summaries for all to authenticated
    using (user_id = (select auth.uid()) and public.can_view_project(project_id))
    with check (user_id = (select auth.uid()) and public.can_view_project(project_id));
create policy "project_next_steps: own" on public.project_next_steps for all to authenticated
    using (user_id = (select auth.uid()) and public.can_view_project(project_id))
    with check (user_id = (select auth.uid()) and public.can_view_project(project_id));
create policy "assistant_messages: own read" on public.assistant_messages for select to authenticated
    using (user_id = (select auth.uid()) and public.can_view_project(project_id));
create policy "assistant_messages: own add" on public.assistant_messages for insert to authenticated
    with check (user_id = (select auth.uid()) and public.can_view_project(project_id));
create policy "assistant_messages: own clear" on public.assistant_messages for delete to authenticated
    using (user_id = (select auth.uid()));

create or replace function public.purge_old_assistant_messages()
returns integer
language sql
security definer
set search_path = ''
as $$
    with gone as (delete from public.assistant_messages where created_at < now() - interval '30 days' returning 1)
    select count(*)::int from gone;
$$;
revoke execute on function public.purge_old_assistant_messages() from public, anon, authenticated;
