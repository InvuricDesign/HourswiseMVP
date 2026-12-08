-- Spec C Part 1: task progress (M08.01), the risks, issues and blockers register (M10.01 to M10.04, M10.06),
-- availability and leave (M12.01).

-- ---------------------------------------------------------------------------
-- 1. Task progress (M08.01): status plus percent, who, when and from where
-- ---------------------------------------------------------------------------

alter table public.plan_items
    add column percent_complete smallint check (percent_complete is null or (percent_complete between 0 and 100 and percent_complete % 10 = 0)),
    add column progress_updated_at timestamptz,
    add column progress_updated_by uuid references auth.users (id) on delete set null;

create table public.task_updates (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    plan_item_id uuid not null references public.plan_items (id) on delete cascade,
    updated_by uuid references auth.users (id) on delete set null,
    source text not null check (source in ('task', 'my_work', 'check_in', 'pm', 'plan', 'integration')),
    status text not null,
    percent_complete smallint,
    previous_status text,
    previous_by uuid references auth.users (id) on delete set null,
    note text check (note is null or char_length(note) <= 1000),
    created_at timestamptz not null default now()
);
create index task_updates_project_idx on public.task_updates (project_id, created_at desc);
create index task_updates_item_idx on public.task_updates (plan_item_id, created_at desc);
alter table public.task_updates enable row level security;
-- Written only by the trigger below; read by the project's internal people (the Feed, M08.05).
create policy "task_updates: internal read" on public.task_updates for select to authenticated
    using (public.is_company_member(company_id) and public.can_view_project(project_id));

-- Only the task's owner, the project's PM and Admins change its status or percent (Ankit, 8 Dec 2026: plan editors don't).
-- Every change is logged with its source; the source comes from update_task_progress, otherwise it is a plan edit.
create or replace function public.guard_task_progress()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    me uuid := (select auth.uid());
begin
    if new.status is distinct from old.status or new.percent_complete is distinct from old.percent_complete then
        if me is not null and new.owner_id is distinct from me and not public.can_manage_project(new.project_id) then
            raise exception 'not_owner' using errcode = '42501';
        end if;
        if new.status = 'done' then new.percent_complete := 100;
        elsif new.status in ('not_started', 'cancelled') then new.percent_complete := null;
        end if;
        new.progress_updated_at := now();
        new.progress_updated_by := me;
    end if;
    return new;
end;
$$;
create trigger plan_items_progress_guard before update of status, percent_complete on public.plan_items
    for each row execute function public.guard_task_progress();

create or replace function public.log_task_progress()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    if new.review is null and (new.status is distinct from old.status or new.percent_complete is distinct from old.percent_complete) then
        insert into public.task_updates (project_id, company_id, plan_item_id, updated_by, source, status, percent_complete, previous_status, previous_by, note)
        values (new.project_id, new.company_id, new.id, new.progress_updated_by,
                coalesce(nullif(current_setting('hourswise.progress_source', true), ''), 'plan'),
                new.status, new.percent_complete, old.status, old.progress_updated_by,
                nullif(current_setting('hourswise.progress_note', true), ''));
    end if;
    return new;
end;
$$;
create trigger plan_items_progress_log after update of status, percent_complete on public.plan_items
    for each row execute function public.log_task_progress();

-- The owner (who may not edit the plan) updates progress through this function; it can change nothing else.
create or replace function public.update_task_progress(p_item uuid, p_status text, p_percent smallint, p_source text, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    it public.plan_items;
    me uuid := (select auth.uid());
begin
    select * into it from public.plan_items where id = p_item and review is null;
    if not found or not public.can_view_project(it.project_id) then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
    if not public.can_work_on_project(it.project_id) then return jsonb_build_object('ok', false, 'reason', 'read_only'); end if;
    if it.owner_id is distinct from me and not public.can_manage_project(it.project_id) then return jsonb_build_object('ok', false, 'reason', 'not_owner'); end if;
    if it.type = 'phase' then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
    if p_status not in ('not_started', 'in_progress', 'done', 'blocked', 'cancelled') then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
    if p_percent is not null and (p_percent < 0 or p_percent > 100 or p_percent % 10 <> 0) then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
    if p_source not in ('task', 'my_work', 'check_in', 'pm') then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
    perform set_config('hourswise.progress_source', p_source, true);
    perform set_config('hourswise.progress_note', coalesce(left(p_note, 1000), ''), true);
    update public.plan_items
       set status = p_status,
           percent_complete = case when p_status in ('in_progress', 'blocked') then coalesce(p_percent, percent_complete) else percent_complete end
     where id = p_item;
    perform set_config('hourswise.progress_source', '', true);
    perform set_config('hourswise.progress_note', '', true);
    return jsonb_build_object('ok', true, 'project_id', it.project_id, 'company_id', it.company_id, 'owner_id', it.owner_id,
                              'previous_status', it.status, 'previous_by', it.progress_updated_by, 'title', it.title);
end;
$$;
revoke execute on function public.update_task_progress(uuid, text, smallint, text, text) from public, anon;
grant execute on function public.update_task_progress(uuid, text, smallint, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. The register (M10)
-- ---------------------------------------------------------------------------

create table public.project_risks (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    type text not null check (type in ('risk', 'issue', 'blocker')),
    title text not null check (char_length(trim(title)) between 1 and 200),
    description text check (description is null or char_length(description) <= 4000),
    status text not null default 'open' check (status in ('suggested', 'open', 'mitigating', 'resolved', 'accepted', 'closed')),
    owner_id uuid references auth.users (id) on delete set null,
    likelihood text check (likelihood is null or likelihood in ('low', 'medium', 'high')),
    impact text check (impact is null or impact in ('low', 'medium', 'high')),
    severity text check (severity is null or severity in ('low', 'medium', 'high', 'critical')),
    waiting_on text check (waiting_on is null or waiting_on in ('teammate', 'client', 'third_party', 'other')),
    waiting_on_user uuid references auth.users (id) on delete set null,
    waiting_on_text text check (waiting_on_text is null or char_length(waiting_on_text) <= 200),
    outcome text check (outcome is null or char_length(outcome) <= 1000),
    target_date date,
    origin text not null default 'manual' check (origin in ('manual', 'task', 'check_in', 'ai', 'meeting')),
    converted_from uuid references public.project_risks (id) on delete set null,
    client_visible boolean not null default false,
    opened_at timestamptz not null default now(),
    closed_at timestamptz,
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    check (type <> 'risk' or status = 'suggested' or (likelihood is not null and impact is not null)),
    check (type = 'risk' or status = 'suggested' or severity is not null),
    check (status not in ('resolved', 'accepted') or char_length(trim(coalesce(outcome, ''))) > 0)
);
create index project_risks_project_idx on public.project_risks (project_id, status);
create trigger project_risks_updated_at before update on public.project_risks for each row execute function public.set_updated_at();
create trigger project_risks_company before insert or update on public.project_risks for each row execute function public.check_project_company();

create table public.risk_links (
    risk_id uuid not null references public.project_risks (id) on delete cascade,
    plan_item_id uuid not null references public.plan_items (id) on delete cascade,
    primary key (risk_id, plan_item_id)
);

-- Owners are internal project members; only PMs and Admins accept or close (M10.01); closing stamps closed_at.
create or replace function public.guard_risk()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    if new.owner_id is not null and not exists (
        select 1 from public.project_members pm where pm.project_id = new.project_id and pm.user_id = new.owner_id and pm.role in ('pm', 'member')
    ) then
        raise exception 'owner_not_member' using errcode = '23514';
    end if;
    if (select auth.uid()) is not null and new.status in ('accepted', 'closed')
       and (tg_op = 'INSERT' or old.status is distinct from new.status)
       and not public.can_manage_project(new.project_id) then
        raise exception 'pm_only' using errcode = '42501';
    end if;
    if new.status in ('resolved', 'accepted', 'closed') then
        new.closed_at := coalesce(case when tg_op = 'UPDATE' and old.status = new.status then old.closed_at end, now());
    else
        new.closed_at := null;
    end if;
    return new;
end;
$$;
create trigger project_risks_guard before insert or update on public.project_risks for each row execute function public.guard_risk();

alter table public.project_risks enable row level security;
alter table public.risk_links enable row level security;
create policy "project_risks: internal read" on public.project_risks for select to authenticated
    using (public.is_company_member(company_id) and public.can_view_project(project_id));
create policy "project_risks: team raise" on public.project_risks for insert to authenticated
    with check (public.can_work_on_project(project_id) and created_by = (select auth.uid()));
create policy "project_risks: team update" on public.project_risks for update to authenticated
    using (public.can_work_on_project(project_id)) with check (public.can_work_on_project(project_id));
create policy "project_risks: pms delete" on public.project_risks for delete to authenticated
    using (public.can_manage_project(project_id));

create policy "risk_links: internal read" on public.risk_links for select to authenticated
    using (exists (select 1 from public.project_risks r where r.id = risk_id));
create policy "risk_links: team change" on public.risk_links for all to authenticated
    using (exists (select 1 from public.project_risks r where r.id = risk_id and public.can_work_on_project(r.project_id)))
    with check (exists (
        select 1 from public.project_risks r join public.plan_items i on i.id = plan_item_id and i.project_id = r.project_id
        where r.id = risk_id and public.can_work_on_project(r.project_id)));

-- ---------------------------------------------------------------------------
-- 3. Availability and leave (M12.01)
-- ---------------------------------------------------------------------------

create table public.member_availability (
    company_id uuid not null references public.companies (id) on delete cascade,
    user_id uuid not null references auth.users (id) on delete cascade,
    working_days smallint[] check (working_days is null or (working_days <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[] and cardinality(working_days) between 1 and 7)),
    hours_per_day numeric(4, 1) check (hours_per_day is null or (hours_per_day > 0 and hours_per_day <= 24)),
    timezone text check (timezone is null or char_length(timezone) <= 64),
    role_title text check (role_title is null or char_length(trim(role_title)) between 1 and 80),
    updated_at timestamptz not null default now(),
    primary key (company_id, user_id)
);

create table public.leave_entries (
    id uuid primary key default gen_random_uuid(),
    company_id uuid not null references public.companies (id) on delete cascade,
    user_id uuid not null references auth.users (id) on delete cascade,
    from_date date not null,
    to_date date not null,
    half_day boolean not null default false,
    kind text not null default 'leave' check (kind in ('leave', 'training', 'other')),
    note text check (note is null or char_length(note) <= 300),
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    check (to_date >= from_date and to_date - from_date <= 366),
    check (not half_day or from_date = to_date)
);
create index leave_entries_person_idx on public.leave_entries (company_id, user_id, from_date);

-- Who may change someone's availability or leave: the person, an Admin, or a PM of a project the person is on (M12.01).
create or replace function public.can_manage_person(p_company uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select (select auth.uid()) = p_user
        or public.is_company_admin(p_company)
        or exists (
            select 1 from public.project_members mine
            join public.project_members theirs on theirs.project_id = mine.project_id and theirs.user_id = p_user and theirs.role in ('pm', 'member')
            join public.projects p on p.id = mine.project_id and p.company_id = p_company and p.deleted_at is null
            where mine.user_id = (select auth.uid()) and mine.role = 'pm'
        );
$$;
revoke execute on function public.can_manage_person(uuid, uuid) from public, anon;
grant execute on function public.can_manage_person(uuid, uuid) to authenticated;

alter table public.member_availability enable row level security;
alter table public.leave_entries enable row level security;
-- Everyone in the workspace reads availability and leave: workload and assignment need it (M12.03).
create policy "member_availability: members read" on public.member_availability for select to authenticated
    using (public.is_company_member(company_id));
create policy "member_availability: self or admin write" on public.member_availability for all to authenticated
    using (public.is_company_member(company_id) and ((select auth.uid()) = user_id or public.is_company_admin(company_id)))
    with check (public.is_company_member(company_id) and ((select auth.uid()) = user_id or public.is_company_admin(company_id)));
create policy "leave_entries: members read" on public.leave_entries for select to authenticated
    using (public.is_company_member(company_id));
create policy "leave_entries: add" on public.leave_entries for insert to authenticated
    with check (public.is_company_member(company_id) and created_by = (select auth.uid()) and public.can_manage_person(company_id, user_id)
                and exists (select 1 from public.company_members m where m.company_id = leave_entries.company_id and m.user_id = leave_entries.user_id));
create policy "leave_entries: remove" on public.leave_entries for delete to authenticated
    using (public.is_company_member(company_id) and public.can_manage_person(company_id, user_id));
