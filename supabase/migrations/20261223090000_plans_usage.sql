-- Spec D M19 Plans, usage and billing (payments later).
-- Limits stay data (plans, companies.limit_overrides); AI credit weights become settings; the credit period runs
-- monthly from the day the workspace was created; Hourswise staff change plans and overrides with a logged reason;
-- Admins and PMs request an upgrade.

-- ---------------------------------------------------------------------------
-- 1. Limit keys as the spec names them (M19.01.S1)
-- ---------------------------------------------------------------------------

update public.plans
   set limits = (limits - 'internal_seats')
       || jsonb_build_object('internal_members', limits -> 'internal_seats', 'client_users', null, 'storage_gb', null)
 where limits ? 'internal_seats';
update public.plans set limits = limits || '{"client_users": null}'::jsonb where not limits ? 'client_users';
update public.plans set limits = limits || '{"storage_gb": null}'::jsonb where not limits ? 'storage_gb';
update public.companies
   set limit_overrides = (limit_overrides - 'internal_seats') || jsonb_build_object('internal_members', limit_overrides -> 'internal_seats')
 where limit_overrides ? 'internal_seats';

-- ---------------------------------------------------------------------------
-- 2. Settings the Hourswise team owns: AI credit weights (M19.01, decision 1)
-- ---------------------------------------------------------------------------

create table public.app_settings (
    key text primary key,
    value jsonb not null,
    updated_at timestamptz not null default now(),
    updated_by uuid references auth.users (id) on delete set null
);
alter table public.app_settings enable row level security;
create policy "app_settings: signed in read" on public.app_settings for select to authenticated using (true);

insert into public.app_settings (key, value) values ('ai_credits', jsonb_build_object(
    'sizes', jsonb_build_object('small', 1, 'medium', 2, 'large', 5),
    'default', 'medium',
    'features', jsonb_build_object(
        'home_start_box', 'small', 'project_summary', 'small', 'project_next_steps', 'small', 'project_assistant', 'small',
        'message_draft', 'small', 'change_broadcast', 'small', 'change_client_summary', 'small', 'insight_wording', 'small',
        'end_of_day_summary', 'small',
        'client_questions', 'medium', 'document_compare', 'medium', 'change_impact', 'medium', 'risk_scan', 'medium',
        'report_narrative', 'medium', 'test_cases', 'medium', 'meeting_actions', 'medium', 'resource_recommendations', 'medium',
        'closure_summary', 'medium', 'handover_notes', 'medium',
        'document_reading', 'large', 'plan_draft', 'large', 'closure_requirements', 'large')));

-- The credits for one run of a feature, from the settings.
create or replace function public.ai_credits_for(p_feature text)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
    select coalesce(
        (s.value -> 'sizes' ->> coalesce(s.value -> 'features' ->> p_feature, s.value ->> 'default'))::numeric,
        1)
    from public.app_settings s where s.key = 'ai_credits';
$$;
revoke execute on function public.ai_credits_for(text) from public, anon;
grant execute on function public.ai_credits_for(text) to authenticated, service_role;

-- Credits are decided by the database from the settings: success and partial runs cost the full amount,
-- failed and complimentary runs cost nothing. Tokens are still recorded as the real cost.
alter table public.ai_runs add column project_id uuid references public.projects (id) on delete set null;
create index if not exists ai_runs_company_created_idx on public.ai_runs (company_id, created_at);

create or replace function public.price_ai_run()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    new.credits := case when new.complimentary or new.outcome = 'failed' then 0 else coalesce(public.ai_credits_for(new.feature), 1) end;
    if new.project_id is not null and not exists (select 1 from public.projects p where p.id = new.project_id and p.company_id = new.company_id) then
        new.project_id := null;
    end if;
    return new;
end;
$$;
create trigger ai_runs_price before insert on public.ai_runs for each row execute function public.price_ai_run();
revoke execute on function public.price_ai_run() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. The AI credit period: monthly from the day the workspace was created
-- ---------------------------------------------------------------------------

create or replace function public.ai_credit_period(p_company uuid, p_back integer default 0)
returns table (period_start date, period_end date)
language sql
stable
security definer
set search_path = ''
as $$
    with a as (
        select (c.created_at at time zone 'utc')::date as anchor, (now() at time zone 'utc')::date as today
        from public.companies c where c.id = p_company
    ), n as (
        select anchor, (extract(year from age(today, anchor)) * 12 + extract(month from age(today, anchor)))::int - greatest(p_back, 0) as k from a
    )
    select (anchor + make_interval(months => k))::date, (anchor + make_interval(months => k + 1))::date from n;
$$;
revoke execute on function public.ai_credit_period(uuid, integer) from public, anon;
grant execute on function public.ai_credit_period(uuid, integer) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Hourswise staff (M19.01.S2)
-- ---------------------------------------------------------------------------

create table public.hourswise_staff (
    user_id uuid primary key references auth.users (id) on delete cascade,
    added_at timestamptz not null default now()
);
alter table public.hourswise_staff enable row level security;
create policy "hourswise_staff: see self" on public.hourswise_staff for select to authenticated using (user_id = (select auth.uid()));

create or replace function public.is_hourswise_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (select 1 from public.hourswise_staff s where s.user_id = (select auth.uid()));
$$;
revoke execute on function public.is_hourswise_staff() from public, anon;
grant execute on function public.is_hourswise_staff() to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Usage (M19.01, M19.02)
-- ---------------------------------------------------------------------------

-- Active projects: Active, On hold and Archived; not Drafts (their own table), Closed or Deleted.
create or replace function public.workspace_usage(target_company uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
    select case when public.is_company_member(target_company) or public.is_service_role() or public.is_hourswise_staff() then jsonb_build_object(
        'active_projects', (select count(*) from public.projects p where p.company_id = target_company and p.status <> 'closed' and p.deleted_at is null),
        'ai_credits_per_month', (select coalesce(sum(r.credits), 0) from public.ai_runs r, public.ai_credit_period(target_company, 0) per
                                 where r.company_id = target_company and not r.complimentary and r.created_at >= per.period_start),
        'internal_members', (select count(*) from public.company_members m where m.company_id = target_company and m.status = 'active'),
        'client_users', (select count(distinct c.user_id) from public.client_memberships c where c.company_id = target_company and c.status = 'active'),
        'storage_gb', (select round(coalesce(sum((o.metadata ->> 'size')::bigint), 0) / 1e9, 3) from storage.objects o
                       where split_part(o.name, '/', 1) = target_company::text)
    ) end;
$$;
revoke execute on function public.workspace_usage(uuid) from public, anon;
grant execute on function public.workspace_usage(uuid) to authenticated, service_role;

-- The Plan and usage view: the period, the last 3 periods, and credits by feature and by project (Admins and staff).
create or replace function public.workspace_ai_usage(target_company uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    cur record;
    out jsonb;
begin
    if not (public.is_company_admin(target_company) or public.is_hourswise_staff()) then return null; end if;
    select * into cur from public.ai_credit_period(target_company, 0);
    select jsonb_build_object(
        'periodStart', cur.period_start,
        'nextReset', cur.period_end,
        'periods', (select coalesce(jsonb_agg(jsonb_build_object('start', p.period_start, 'end', p.period_end,
                        'credits', (select coalesce(sum(r.credits), 0) from public.ai_runs r
                                    where r.company_id = target_company and not r.complimentary
                                      and r.created_at >= p.period_start and r.created_at < p.period_end)) order by b), '[]'::jsonb)
                    from generate_series(1, 3) b, lateral public.ai_credit_period(target_company, b) p),
        'byFeature', (select coalesce(jsonb_agg(jsonb_build_object('feature', f.feature, 'credits', f.credits, 'runs', f.runs) order by f.credits desc), '[]'::jsonb)
                      from (select r.feature, sum(r.credits) as credits, count(*) as runs from public.ai_runs r
                            where r.company_id = target_company and not r.complimentary and r.created_at >= cur.period_start
                            group by r.feature) f),
        'byProject', (select coalesce(jsonb_agg(jsonb_build_object('projectId', x.project_id, 'name', x.name, 'credits', x.credits) order by x.credits desc), '[]'::jsonb)
                      from (select r.project_id, pr.name, sum(r.credits) as credits from public.ai_runs r
                            left join public.projects pr on pr.id = r.project_id
                            where r.company_id = target_company and not r.complimentary and r.created_at >= cur.period_start
                            group by r.project_id, pr.name) x)
    ) into out;
    return out;
end;
$$;
revoke execute on function public.workspace_ai_usage(uuid) from public, anon;
grant execute on function public.workspace_ai_usage(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Plan changes, logged (M19.01.S2)
-- ---------------------------------------------------------------------------

create table public.plan_changes_log (
    id uuid primary key default gen_random_uuid(),
    company_id uuid not null references public.companies (id) on delete cascade,
    changed_by uuid references auth.users (id) on delete set null,
    old_plan text,
    new_plan text not null,
    old_overrides jsonb not null default '{}'::jsonb,
    new_overrides jsonb not null default '{}'::jsonb,
    reason text not null check (char_length(trim(reason)) between 1 and 1000),
    created_at timestamptz not null default now()
);
create index plan_changes_log_company_idx on public.plan_changes_log (company_id, created_at desc);
alter table public.plan_changes_log enable row level security;
create policy "plan_changes_log: admins and staff read" on public.plan_changes_log for select to authenticated
    using (public.is_company_admin(company_id) or public.is_hourswise_staff());

-- Staff find a workspace with its plan and usage.
create or replace function public.staff_workspaces(p_query text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if not public.is_hourswise_staff() then return null; end if;
    return (select coalesce(jsonb_agg(jsonb_build_object(
                'id', c.id, 'name', c.name, 'planKey', c.plan_key, 'overrides', c.limit_overrides, 'createdAt', c.created_at,
                'deleted', c.deleted_at is not null, 'usage', public.workspace_usage(c.id)) order by c.name), '[]'::jsonb)
            from (select * from public.companies c
                  where p_query is null or trim(p_query) = '' or c.name ilike '%' || trim(p_query) || '%'
                     or exists (select 1 from public.company_members m join public.profiles pr on pr.id = m.user_id
                                where m.company_id = c.id and pr.email ilike '%' || trim(p_query) || '%')
                  order by c.name limit 50) c);
end;
$$;
revoke execute on function public.staff_workspaces(text) from public, anon;
grant execute on function public.staff_workspaces(text) to authenticated;

-- Staff set a workspace's plan and overrides with a reason; every change is logged.
create or replace function public.staff_set_plan(p_company uuid, p_plan text, p_overrides jsonb, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    c public.companies;
    clean jsonb := '{}'::jsonb;
    k text;
    v jsonb;
begin
    if not public.is_hourswise_staff() then return jsonb_build_object('ok', false, 'reason', 'not_allowed'); end if;
    if char_length(trim(coalesce(p_reason, ''))) = 0 then return jsonb_build_object('ok', false, 'reason', 'reason_needed'); end if;
    if not exists (select 1 from public.plans where key = p_plan) then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
    select * into c from public.companies where id = p_company for update;
    if c.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
    -- Overrides are numbers (a higher or lower limit) or null (no limit) for known limit keys.
    for k, v in select * from jsonb_each(coalesce(p_overrides, '{}'::jsonb)) loop
        if k not in ('active_projects', 'ai_credits_per_month', 'internal_members', 'client_users', 'storage_gb', 'file_size_mb') then
            return jsonb_build_object('ok', false, 'reason', 'invalid');
        end if;
        if jsonb_typeof(v) not in ('number', 'null') or (jsonb_typeof(v) = 'number' and (v::text)::numeric < 0) then
            return jsonb_build_object('ok', false, 'reason', 'invalid');
        end if;
        clean := clean || jsonb_build_object(k, v);
    end loop;
    insert into public.plan_changes_log (company_id, changed_by, old_plan, new_plan, old_overrides, new_overrides, reason)
    values (c.id, (select auth.uid()), c.plan_key, p_plan, c.limit_overrides, clean, left(trim(p_reason), 1000));
    update public.companies set plan_key = p_plan, limit_overrides = clean where id = c.id;
    return jsonb_build_object('ok', true);
end;
$$;
revoke execute on function public.staff_set_plan(uuid, text, jsonb, text) from public, anon;
grant execute on function public.staff_set_plan(uuid, text, jsonb, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Request an upgrade (M19.03, decision 3)
-- ---------------------------------------------------------------------------

create table public.upgrade_requests (
    id uuid primary key default gen_random_uuid(),
    company_id uuid not null references public.companies (id) on delete cascade,
    requested_by uuid references auth.users (id) on delete set null,
    limit_key text check (limit_key is null or char_length(limit_key) <= 60),
    note text check (note is null or char_length(note) <= 2000),
    usage jsonb not null default '{}'::jsonb,
    created_at timestamptz not null default now()
);
create index upgrade_requests_company_idx on public.upgrade_requests (company_id, created_at desc);
alter table public.upgrade_requests enable row level security;
create policy "upgrade_requests: admins and staff read" on public.upgrade_requests for select to authenticated
    using (public.is_company_admin(company_id) or public.is_hourswise_staff());

-- Admins and PMs ask; one request per workspace and limit a day. The server emails the Hourswise team.
create or replace function public.request_upgrade(p_company uuid, p_limit text, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    me uuid := (select auth.uid());
    id uuid;
begin
    if not (public.is_company_admin(p_company) or exists (
        select 1 from public.project_members pm join public.projects p on p.id = pm.project_id
        where p.company_id = p_company and pm.user_id = me and pm.role = 'pm')) then
        return jsonb_build_object('ok', false, 'reason', 'not_allowed');
    end if;
    if exists (select 1 from public.upgrade_requests r where r.company_id = p_company and r.limit_key is not distinct from p_limit
               and r.created_at > now() - interval '1 day') then
        return jsonb_build_object('ok', false, 'reason', 'already_sent');
    end if;
    insert into public.upgrade_requests (company_id, requested_by, limit_key, note, usage)
    values (p_company, me, p_limit, nullif(left(trim(coalesce(p_note, '')), 2000), ''), coalesce(public.workspace_usage(p_company), '{}'::jsonb))
    returning upgrade_requests.id into id;
    return jsonb_build_object('ok', true, 'id', id);
end;
$$;
revoke execute on function public.request_upgrade(uuid, text, text) from public, anon;
grant execute on function public.request_upgrade(uuid, text, text) to authenticated;

-- The first Hourswise staff account (Ankit).
insert into public.hourswise_staff (user_id)
select id from auth.users where email = 'design@invuric.co'
on conflict do nothing;
