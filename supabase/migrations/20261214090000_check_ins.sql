-- Spec C Part 2: daily check-ins (M08.02 to M08.04), the progress feed and end of day summary (M08.05),
-- and the Stale-Task Flag (M08.06).
-- Timing is workspace wide (Ankit, 8 Dec 2026); a project chooses on or off, who is left out, and its questions.

-- ---------------------------------------------------------------------------
-- 0. The server's scheduled jobs (service role) may read usage and act for a person through these functions
-- ---------------------------------------------------------------------------

create or replace function public.is_service_role()
returns boolean
language sql
stable
set search_path = ''
as $$
    select coalesce((select auth.jwt() ->> 'role'), '') = 'service_role';
$$;
revoke execute on function public.is_service_role() from public, anon;
grant execute on function public.is_service_role() to authenticated, service_role;

-- AI credits are checked for the end of day summary, which a job writes (no person signed in).
create or replace function public.workspace_usage(target_company uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
    select case when public.is_company_member(target_company) or public.is_service_role() then jsonb_build_object(
        'active_projects', (select count(*) from public.projects p where p.company_id = target_company and p.status <> 'closed'),
        'ai_credits_per_month', (select coalesce(sum(r.credits), 0) from public.ai_runs r
                                 where r.company_id = target_company and not r.complimentary
                                   and r.created_at >= date_trunc('month', now())),
        'internal_seats', (select count(*) from public.company_members m where m.company_id = target_company and m.status = 'active')
    ) end;
$$;
revoke execute on function public.workspace_usage(uuid) from public, anon;
grant execute on function public.workspace_usage(uuid) to authenticated, service_role;

-- Progress recorded by a check-in answered from the email link is the person's, not nobody's.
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
        new.progress_updated_by := coalesce(me, nullif(current_setting('hourswise.acting_user', true), '')::uuid);
    end if;
    return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 1. Project check-in settings (M08.02) and stale marks (M08.06)
-- ---------------------------------------------------------------------------

alter table public.projects
    add column check_in_settings jsonb check (check_in_settings is null or jsonb_typeof(check_in_settings) = 'object');

alter table public.plan_items
    add column stale_reset_at timestamptz,
    add column stale_reset_note text check (stale_reset_note is null or char_length(stale_reset_note) <= 500),
    add column nudged_at timestamptz;

create or replace function public.set_check_in_settings(p_project uuid, p_settings jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    before jsonb;
begin
    if not public.can_manage_project(p_project) then return jsonb_build_object('ok', false, 'reason', 'not_pm'); end if;
    if p_settings is null or jsonb_typeof(p_settings) <> 'object' then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
    select check_in_settings into before from public.projects where id = p_project;
    update public.projects set check_in_settings = p_settings where id = p_project;
    return jsonb_build_object('ok', true, 'before', before);
end;
$$;
revoke execute on function public.set_check_in_settings(uuid, jsonb) from public, anon;
grant execute on function public.set_check_in_settings(uuid, jsonb) to authenticated;

-- Nudge owner, or Still on track (the PM restarts the clock with an optional note).
create or replace function public.stale_action(p_item uuid, p_action text, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    it public.plan_items;
begin
    select * into it from public.plan_items where id = p_item and review is null;
    if not found or not public.can_view_project(it.project_id) then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
    if not public.can_manage_project(it.project_id) then return jsonb_build_object('ok', false, 'reason', 'not_pm'); end if;
    if p_action = 'on_track' then
        update public.plan_items set stale_reset_at = now(), stale_reset_note = nullif(left(trim(coalesce(p_note, '')), 500), '') where id = p_item;
    elsif p_action = 'nudge' then
        if it.owner_id is null then return jsonb_build_object('ok', false, 'reason', 'no_owner'); end if;
        update public.plan_items set nudged_at = now() where id = p_item;
    else
        return jsonb_build_object('ok', false, 'reason', 'invalid');
    end if;
    return jsonb_build_object('ok', true, 'project_id', it.project_id, 'company_id', it.company_id, 'owner_id', it.owner_id, 'title', it.title);
end;
$$;
revoke execute on function public.stale_action(uuid, text, text) from public, anon;
grant execute on function public.stale_action(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Check-ins: one per person per day across their projects (M08.02, M08.03)
-- ---------------------------------------------------------------------------

create table public.check_ins (
    id uuid primary key default gen_random_uuid(),
    company_id uuid not null references public.companies (id) on delete cascade,
    user_id uuid not null references auth.users (id) on delete cascade,
    day date not null,
    status text not null default 'pending' check (status in ('pending', 'submitted', 'missed')),
    late boolean not null default false,
    no_change boolean not null default false,
    sent_at timestamptz not null default now(),
    due_by timestamptz not null,
    link_expires_at timestamptz not null,
    -- Only a hash of the email link is kept; the link itself is in the email alone.
    token_hash text not null unique,
    reminders smallint not null default 0 check (reminders between 0 and 2),
    last_reminded_at timestamptz,
    submitted_at timestamptz,
    updated_at timestamptz,
    -- Set when the next check-in is sent: answers can't change after that.
    closed_at timestamptz,
    unique (company_id, user_id, day)
);
create index check_ins_open_idx on public.check_ins (company_id, status) where closed_at is null;

create table public.check_in_projects (
    check_in_id uuid not null references public.check_ins (id) on delete cascade,
    project_id uuid not null references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    questions jsonb not null,
    task_ids uuid[] not null default '{}',
    answers jsonb not null default '{}'::jsonb check (jsonb_typeof(answers) = 'object'),
    ask_pm text check (ask_pm is null or char_length(ask_pm) <= 1000),
    ask_pm_at timestamptz,
    blocker_ids uuid[] not null default '{}',
    primary key (check_in_id, project_id)
);
create index check_in_projects_project_idx on public.check_in_projects (project_id);

-- The person whose check-in it is, without reading check_ins under its own policy (no recursion).
create or replace function public.check_in_owner(p_check_in uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
    select user_id from public.check_ins where id = p_check_in;
$$;
revoke execute on function public.check_in_owner(uuid) from public, anon;
grant execute on function public.check_in_owner(uuid) to authenticated;

alter table public.check_ins enable row level security;
alter table public.check_in_projects enable row level security;
-- The person sees their own; a PM sees check-ins that include a project they manage. Nobody writes directly.
create policy "check_ins: own or pm read" on public.check_ins for select to authenticated
    using (user_id = (select auth.uid())
        or exists (select 1 from public.check_in_projects cp where cp.check_in_id = check_ins.id));
create policy "check_in_projects: own or pm read" on public.check_in_projects for select to authenticated
    using (public.check_in_owner(check_in_id) = (select auth.uid()) or public.can_manage_project(project_id));

-- Written by the scheduled job only: closes the person's earlier open check-ins, then adds today's.
create or replace function public.create_check_in(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
    new_id uuid;
    pr jsonb;
begin
    if not public.is_service_role() then raise exception 'server only' using errcode = '42501'; end if;
    insert into public.check_ins (company_id, user_id, day, due_by, link_expires_at, token_hash)
    values ((p->>'company_id')::uuid, (p->>'user_id')::uuid, (p->>'day')::date, (p->>'due_by')::timestamptz,
            (p->>'link_expires_at')::timestamptz, p->>'token_hash')
    on conflict (company_id, user_id, day) do nothing
    returning id into new_id;
    if new_id is null then return null; end if;
    update public.check_ins set closed_at = now()
     where company_id = (p->>'company_id')::uuid and user_id = (p->>'user_id')::uuid and id <> new_id and closed_at is null;
    for pr in select * from jsonb_array_elements(p->'projects') loop
        insert into public.check_in_projects (check_in_id, project_id, company_id, questions, task_ids)
        values (new_id, (pr->>'project_id')::uuid, (p->>'company_id')::uuid, pr->'questions',
                coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(pr->'task_ids') x), '{}'));
    end loop;
    return new_id;
end;
$$;
revoke execute on function public.create_check_in(jsonb) from public, anon, authenticated;
grant execute on function public.create_check_in(jsonb) to service_role;

-- Answer or edit a check-in (M08.03). The person signed in, or the server for the email link (it checks the link first).
-- Updates only the person's own tasks listed in this check-in; a task reassigned since is skipped.
create or replace function public.submit_check_in(p_check_in uuid, p_answer jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    c public.check_ins;
    me uuid := (select auth.uid());
    t jsonb;
    b jsonb;
    it public.plan_items;
    rid uuid;
    created jsonb := '[]'::jsonb;
    updated jsonb := '[]'::jsonb;
    asked jsonb := '[]'::jsonb;
    cp public.check_in_projects;
    new_ask text;
begin
    select * into c from public.check_ins where id = p_check_in for update;
    if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
    if me is not null then
        if me <> c.user_id then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
    elsif not public.is_service_role() then
        return jsonb_build_object('ok', false, 'reason', 'not_found');
    elsif now() >= c.link_expires_at then
        return jsonb_build_object('ok', false, 'reason', 'closed');
    end if;
    if c.closed_at is not null then return jsonb_build_object('ok', false, 'reason', 'closed'); end if;

    perform set_config('hourswise.acting_user', c.user_id::text, true);
    perform set_config('hourswise.progress_source', 'check_in', true);
    for t in select * from jsonb_array_elements(coalesce(p_answer->'tasks', '[]'::jsonb)) loop
        select i.* into it from public.plan_items i
          join public.projects p on p.id = i.project_id and p.archived_at is null and p.deleted_at is null
         where i.id = (t->>'itemId')::uuid and i.review is null and i.owner_id = c.user_id and i.type <> 'phase'
           and exists (select 1 from public.check_in_projects x where x.check_in_id = c.id and x.project_id = i.project_id and i.id = any(x.task_ids));
        if not found then continue; end if;
        if (t->>'status') not in ('not_started', 'in_progress', 'done', 'blocked') then continue; end if;
        if it.status is distinct from (t->>'status')
           or ((t->>'status') in ('in_progress', 'blocked') and nullif(t->>'percent', '')::smallint is distinct from it.percent_complete and t->>'percent' is not null) then
            update public.plan_items
               set status = t->>'status',
                   percent_complete = case when (t->>'status') in ('in_progress', 'blocked') then coalesce(nullif(t->>'percent', '')::smallint, percent_complete) else percent_complete end
             where id = it.id;
            updated := updated || jsonb_build_object('id', it.id, 'project_id', it.project_id, 'title', it.title, 'status', t->>'status');
        end if;
    end loop;
    perform set_config('hourswise.progress_source', '', true);

    -- Each blocker reported becomes a blocker on the named task (M10.01), raised by the person.
    for b in select * from jsonb_array_elements(coalesce(p_answer->'blockers', '[]'::jsonb)) loop
        select i.* into it from public.plan_items i
         where i.id = (b->>'itemId')::uuid and i.project_id = (b->>'projectId')::uuid and i.review is null
           and exists (select 1 from public.check_in_projects x where x.check_in_id = c.id and x.project_id = i.project_id and i.id = any(x.task_ids));
        if not found then continue; end if;
        insert into public.project_risks (project_id, company_id, type, title, status, owner_id, severity, waiting_on, waiting_on_user, waiting_on_text, origin, created_by)
        values (it.project_id, it.company_id, 'blocker', left(trim(b->>'title'), 200), 'open', c.user_id,
                coalesce(b->>'severity', 'medium'), b->>'waitingOn', nullif(b->>'waitingOnUser', '')::uuid,
                nullif(left(trim(coalesce(b->>'waitingOnText', '')), 200), ''), 'check_in', c.user_id)
        returning id into rid;
        insert into public.risk_links (risk_id, plan_item_id) values (rid, it.id);
        update public.check_in_projects set blocker_ids = blocker_ids || rid where check_in_id = c.id and project_id = it.project_id;
        created := created || jsonb_build_object('id', rid, 'project_id', it.project_id, 'title', left(trim(b->>'title'), 200), 'waiting_on', b->>'waitingOn', 'item_title', it.title);
    end loop;

    for cp in select * from public.check_in_projects where check_in_id = c.id loop
        new_ask := nullif(left(trim(coalesce(p_answer->'askPm'->>(cp.project_id::text), '')), 1000), '');
        update public.check_in_projects
           set answers = coalesce(p_answer->'answers'->(cp.project_id::text), '{}'::jsonb),
               ask_pm = new_ask,
               ask_pm_at = case when new_ask is distinct from cp.ask_pm then (case when new_ask is null then null else now() end) else ask_pm_at end
         where check_in_id = c.id and project_id = cp.project_id;
        if new_ask is not null and new_ask is distinct from cp.ask_pm then asked := asked || to_jsonb(cp.project_id); end if;
    end loop;

    update public.check_ins
       set status = 'submitted',
           late = late or status = 'missed',
           no_change = coalesce((p_answer->>'noChange')::boolean, false),
           submitted_at = coalesce(submitted_at, now()),
           updated_at = case when submitted_at is null then null else now() end
     where id = c.id;
    perform set_config('hourswise.acting_user', '', true);
    return jsonb_build_object('ok', true, 'user_id', c.user_id, 'company_id', c.company_id, 'first', c.submitted_at is null,
                              'blockers', created, 'updated', updated, 'asked', asked);
end;
$$;
revoke execute on function public.submit_check_in(uuid, jsonb) from public, anon;
grant execute on function public.submit_check_in(uuid, jsonb) to authenticated, service_role;

-- One reminder (automatic or Remind all); at most 2 per check-in (M08.04).
create or replace function public.note_check_in_reminder(p_check_in uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    c public.check_ins;
begin
    select * into c from public.check_ins where id = p_check_in for update;
    if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
    if not public.is_service_role() and not exists (
        select 1 from public.check_in_projects cp where cp.check_in_id = c.id and public.can_manage_project(cp.project_id)
    ) then
        return jsonb_build_object('ok', false, 'reason', 'not_found');
    end if;
    if c.status <> 'pending' or c.closed_at is not null then return jsonb_build_object('ok', false, 'reason', 'answered'); end if;
    if c.reminders >= 2 then return jsonb_build_object('ok', false, 'reason', 'limit'); end if;
    update public.check_ins set reminders = reminders + 1, last_reminded_at = now() where id = c.id;
    return jsonb_build_object('ok', true, 'user_id', c.user_id, 'company_id', c.company_id, 'day', c.day, 'reminders', c.reminders + 1);
end;
$$;
revoke execute on function public.note_check_in_reminder(uuid) from public, anon;
grant execute on function public.note_check_in_reminder(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. End of day summary (M08.05): once per project per working day, only when something moved
-- ---------------------------------------------------------------------------

create table public.project_day_summaries (
    project_id uuid not null references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    day date not null,
    lines jsonb,
    by_ai boolean not null default false,
    entry_count integer not null default 0,
    created_at timestamptz not null default now(),
    primary key (project_id, day)
);
alter table public.project_day_summaries enable row level security;
create policy "project_day_summaries: pms read" on public.project_day_summaries for select to authenticated
    using (public.can_manage_project(project_id));
