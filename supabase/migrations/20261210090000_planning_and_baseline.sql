-- Spec B M07 Planning and Baseline.
-- Plan items gain the panel fields (M07.01), owners become project members (M07.06),
-- dependencies gain a lag (M07.02), AI drafts are reviewed item by item (M07.05.S2), and
-- every baseline carries the record of why it was saved (M07.07, M07.08).

-- ---------------------------------------------------------------------------
-- 1. Plan item fields
-- ---------------------------------------------------------------------------

alter table public.plan_items
    add column status text not null default 'not_started'
        check (status in ('not_started', 'in_progress', 'done', 'blocked', 'cancelled')),
    add column priority text not null default 'normal' check (priority in ('high', 'normal', 'low')),
    add column effort_hours numeric(7, 1) check (effort_hours is null or (effort_hours >= 0 and effort_hours <= 10000)),
    add column owner_id uuid references auth.users (id) on delete set null,
    -- A role AI suggested ("Designer") until the PM picks a person; shown as Unassigned.
    add column owner_role text check (owner_role is null or char_length(owner_role) <= 120),
    add column client_visible boolean,
    add column checklist jsonb not null default '[]'::jsonb check (jsonb_typeof(checklist) = 'array'),
    -- Where an item came from: typed by a person, from a document or requirement, or suggested by AI.
    add column basis text not null default 'manual' check (basis in ('manual', 'document', 'suggested')),
    -- 'pending' while an AI draft item waits for review; null for items in the plan.
    add column review text check (review is null or review = 'pending'),
    -- Assumptions (by position in the draft) this item depends on, so a wrong one flags it.
    add column assumption_refs integer[] not null default '{}';

create index plan_items_owner_idx on public.plan_items (owner_id) where owner_id is not null;

-- Phases, milestones and deliverables are client visible by default; tasks are not (M07.01).
create or replace function public.plan_item_defaults()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    if new.client_visible is null then
        new.client_visible := new.type <> 'task';
    end if;
    -- A milestone is a single date.
    if new.type = 'milestone' and new.start_date is not null then
        new.end_date := new.start_date;
    end if;
    return new;
end;
$$;
create trigger plan_items_defaults before insert or update on public.plan_items
    for each row execute function public.plan_item_defaults();

-- Owners are people on the project team (M07.06): PMs or Team Members, never client users.
create or replace function public.check_plan_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    if new.owner_id is not null and not exists (
        select 1 from public.project_members pm
        where pm.project_id = new.project_id and pm.user_id = new.owner_id and pm.role in ('pm', 'member')
    ) then
        raise exception 'owner_not_member' using errcode = '23514';
    end if;
    return new;
end;
$$;
create trigger plan_items_owner before insert or update of owner_id on public.plan_items
    for each row execute function public.check_plan_owner();

-- Convert what is already there (decision 9 Dec 2026: old data is converted automatically).
update public.plan_items set client_visible = type <> 'task' where client_visible is null;
update public.plan_items
   set basis = case when created_by_ai and source_requirement is null then 'suggested'
                    when created_by_ai then 'document' else 'manual' end;
-- Free text owners that match a member of the project by name become that person; the rest stay as a role.
update public.plan_items i
   set owner_id = m.user_id
  from public.project_members m
  join public.profiles p on p.id = m.user_id
 where m.project_id = i.project_id and m.role in ('pm', 'member')
   and i.owner_name is not null
   and lower(trim(i.owner_name)) in (lower(trim(coalesce(p.full_name, ''))), lower(p.email), lower(split_part(coalesce(p.full_name, ''), ' ', 1)));
update public.plan_items set owner_role = left(trim(owner_name), 120) where owner_id is null and owner_name is not null and trim(owner_name) <> '';
alter table public.plan_items drop column owner_name;
update public.plan_items set end_date = start_date where type = 'milestone' and start_date is not null;
alter table public.plan_items alter column client_visible set not null;

-- ---------------------------------------------------------------------------
-- 2. Dependencies: finish to start with an optional lag in working days (M07.02)
-- ---------------------------------------------------------------------------

alter table public.plan_dependencies add column lag_days integer not null default 0 check (lag_days between 0 and 250);

-- ---------------------------------------------------------------------------
-- 3. Who may read and change the plan
-- ---------------------------------------------------------------------------

drop policy if exists "plan_items: members read" on public.plan_items;
drop policy if exists "plan_items: members add" on public.plan_items;
drop policy if exists "plan_items: members change" on public.plan_items;
drop policy if exists "plan_items: members remove" on public.plan_items;
create policy "plan_items: internal read" on public.plan_items for select to authenticated
    using (public.is_company_member(company_id) and public.can_view_project(project_id));
-- Client users see client visible items of their projects in the portal (Spec D); never drafts.
create policy "plan_items: client read shared" on public.plan_items for select to authenticated
    using (client_visible and review is null and not public.is_company_member(company_id) and public.can_view_project(project_id));
create policy "plan_items: team add" on public.plan_items for insert to authenticated with check (public.can_work_on_project(project_id));
create policy "plan_items: team change" on public.plan_items for update to authenticated
    using (public.can_work_on_project(project_id)) with check (public.can_work_on_project(project_id));
create policy "plan_items: team remove" on public.plan_items for delete to authenticated using (public.can_work_on_project(project_id));

drop policy if exists "plan_dependencies: members read" on public.plan_dependencies;
drop policy if exists "plan_dependencies: members add" on public.plan_dependencies;
drop policy if exists "plan_dependencies: members remove" on public.plan_dependencies;
create policy "plan_dependencies: internal read" on public.plan_dependencies for select to authenticated
    using (public.is_company_member(company_id) and public.can_view_project(project_id));
create policy "plan_dependencies: team add" on public.plan_dependencies for insert to authenticated with check (public.can_work_on_project(project_id));
create policy "plan_dependencies: team change" on public.plan_dependencies for update to authenticated
    using (public.can_work_on_project(project_id)) with check (public.can_work_on_project(project_id));
create policy "plan_dependencies: team remove" on public.plan_dependencies for delete to authenticated using (public.can_work_on_project(project_id));

drop policy if exists "plan_drafts: members read" on public.plan_drafts;
drop policy if exists "plan_drafts: members add" on public.plan_drafts;
drop policy if exists "plan_drafts: members change" on public.plan_drafts;
drop policy if exists "plan_drafts: members remove" on public.plan_drafts;
create policy "plan_drafts: team read" on public.plan_drafts for select to authenticated using (public.can_work_on_project(project_id));
create policy "plan_drafts: team add" on public.plan_drafts for insert to authenticated
    with check (public.can_work_on_project(project_id) and created_by = (select auth.uid()));
create policy "plan_drafts: team change" on public.plan_drafts for update to authenticated
    using (public.can_work_on_project(project_id)) with check (public.can_work_on_project(project_id));
create policy "plan_drafts: team remove" on public.plan_drafts for delete to authenticated using (public.can_work_on_project(project_id));

-- ---------------------------------------------------------------------------
-- 4. AI drafts reviewed item by item (M07.05)
-- ---------------------------------------------------------------------------
-- Draft items live in plan_items with review = 'pending' beside the current plan, which is
-- untouched until Finish review. The draft row keeps how it was asked for and its assumptions.

alter table public.plan_drafts
    alter column previous drop not null,
    alter column previous set default null,
    add column mode text not null default 'add' check (mode in ('add', 'replace')),
    add column detail text not null default 'tasks' check (detail in ('milestones', 'tasks')),
    add column partial jsonb not null default '[]'::jsonb,
    add column warnings jsonb not null default '[]'::jsonb,
    add column assumption_states jsonb not null default '{}'::jsonb;

-- An older draft (the whole plan swapped in) is kept as the working plan: nothing is lost.
delete from public.plan_drafts where previous is not null;

-- ---------------------------------------------------------------------------
-- 5. Baselines: every version keeps who, why and how it was agreed (M07.07, M07.08)
-- ---------------------------------------------------------------------------

alter table public.plan_baselines
    add column kind text not null default 'approval' check (kind in ('approval', 'apply_now', 'change_request')),
    add column reason text check (reason is null or char_length(reason) <= 2000),
    add column agreed_by_user uuid references auth.users (id) on delete set null,
    add column agreed_by_name text check (agreed_by_name is null or char_length(agreed_by_name) <= 160),
    add column agreed_how text check (agreed_how is null or agreed_how in ('email', 'call', 'meeting', 'other')),
    add column agreed_on date,
    add column attachment_path text,
    add column changes jsonb not null default '[]'::jsonb,
    -- A client's Acknowledge or Approve response, recorded beside the baseline (Spec D portal).
    add column client_response jsonb,
    add check (kind <> 'apply_now' or (reason is not null and agreed_how is not null and agreed_on is not null
                                       and (agreed_by_user is not null or agreed_by_name is not null)));

-- Baselines are only written by save_baseline below, which checks the caller.
drop policy if exists "plan_baselines: members add" on public.plan_baselines;
drop policy if exists "plan_baselines: members read" on public.plan_baselines;
create policy "plan_baselines: internal read" on public.plan_baselines for select to authenticated
    using (public.is_company_member(company_id) and public.can_view_project(project_id));

-- How baseline changes are handled (M07.07.S2): the workspace default lives in
-- companies.settings governance.planChanges; a project can override it.
alter table public.projects add column plan_changes text
    check (plan_changes is null or plan_changes in ('pm_decides', 'change_request', 'inform_only'));

create or replace function public.save_baseline(target_project uuid, snapshot jsonb, baseline_kind text, record jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    company uuid;
    next_version integer;
    agreed_user uuid := nullif(record ->> 'agreedByUser', '')::uuid;
begin
    select p.company_id into company from public.projects p where p.id = target_project;
    if company is null then
        return jsonb_build_object('ok', false, 'reason', 'not_found');
    end if;
    -- Only the project's PMs (and workspace Admins) approve or change the baseline.
    if not public.can_manage_project(target_project) then
        return jsonb_build_object('ok', false, 'reason', 'not_pm');
    end if;
    if baseline_kind not in ('approval', 'apply_now', 'change_request') then
        return jsonb_build_object('ok', false, 'reason', 'invalid');
    end if;
    if baseline_kind = 'apply_now' and (
        coalesce(trim(record ->> 'reason'), '') = ''
        or coalesce(record ->> 'agreedHow', '') not in ('email', 'call', 'meeting', 'other')
        or coalesce(record ->> 'agreedOn', '') = ''
        or (agreed_user is null and coalesce(trim(record ->> 'agreedByName'), '') = '')) then
        return jsonb_build_object('ok', false, 'reason', 'record_incomplete');
    end if;
    if agreed_user is not null and not exists (
        select 1 from public.project_members pm where pm.project_id = target_project and pm.user_id = agreed_user) then
        return jsonb_build_object('ok', false, 'reason', 'invalid');
    end if;
    -- One version at a time per project.
    perform pg_advisory_xact_lock(hashtext('baseline:' || target_project::text));
    select coalesce(max(b.version), 0) + 1 into next_version from public.plan_baselines b where b.project_id = target_project;
    if baseline_kind <> 'approval' and next_version = 1 then
        return jsonb_build_object('ok', false, 'reason', 'no_baseline');
    end if;
    insert into public.plan_baselines (project_id, company_id, version, snapshot, approved_by, kind, reason,
                                       agreed_by_user, agreed_by_name, agreed_how, agreed_on, attachment_path, changes)
    values (target_project, company, next_version, snapshot, (select auth.uid()), baseline_kind,
            nullif(trim(record ->> 'reason'), ''),
            agreed_user,
            nullif(trim(record ->> 'agreedByName'), ''),
            nullif(record ->> 'agreedHow', ''),
            nullif(record ->> 'agreedOn', '')::date,
            nullif(record ->> 'attachmentPath', ''),
            coalesce(record -> 'changes', '[]'::jsonb));
    return jsonb_build_object('ok', true, 'version', next_version);
end;
$$;
revoke execute on function public.save_baseline(uuid, jsonb, text, jsonb) from public, anon;
grant execute on function public.save_baseline(uuid, jsonb, text, jsonb) to authenticated;

-- Project members a plan can be assigned to, with names, for any internal person on the project.
create or replace function public.plan_owner_choices(target_project uuid)
returns table (user_id uuid, name text, email text, role public.project_role)
language sql
stable
security definer
set search_path = ''
as $$
    select pm.user_id, coalesce(nullif(trim(p.full_name), ''), p.email), p.email, pm.role
    from public.project_members pm
    join public.profiles p on p.id = pm.user_id
    where pm.project_id = target_project and pm.role in ('pm', 'member')
      and public.is_company_member(pm.company_id) and public.can_view_project(target_project)
    order by pm.role, 2;
$$;
revoke execute on function public.plan_owner_choices(uuid) from public, anon;
grant execute on function public.plan_owner_choices(uuid) to authenticated;
