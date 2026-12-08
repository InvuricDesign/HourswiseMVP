-- Spec D Part 4: reports (M15.01 to M15.04).
--
-- Templates are workspace data (Admins edit them); a PM can save a copy for one project. A report stores its
-- sections as built when generated, so what was checked is what is shared. A shared report is frozen: later
-- edits make a new version. Client users read shared client reports only through portal_reports.

-- ---------------------------------------------------------------------------
-- 1. Templates (M15.02)
-- ---------------------------------------------------------------------------

create table public.report_templates (
    id uuid primary key default gen_random_uuid(),
    company_id uuid not null references public.companies (id) on delete cascade,
    -- A PM's copy for one project; null for the workspace's own templates.
    project_id uuid references public.projects (id) on delete cascade,
    key text not null check (key in ('weekly_client', 'weekly_internal', 'monthly_steering', 'milestone', 'custom')),
    name text not null check (char_length(trim(name)) between 1 and 120),
    audience text not null check (audience in ('client', 'internal')),
    -- [{ "key": "status", "on": true }, ...] in the order shown.
    sections jsonb not null default '[]'::jsonb check (jsonb_typeof(sections) = 'array'),
    intro text check (intro is null or char_length(intro) <= 2000),
    show_logo boolean not null default true,
    source_id uuid references public.report_templates (id) on delete set null,
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index report_templates_company_idx on public.report_templates (company_id, project_id);
create trigger report_templates_updated_at before update on public.report_templates for each row execute function public.set_updated_at();
alter table public.report_templates enable row level security;
create policy "report_templates: members read" on public.report_templates for select to authenticated
    using (public.is_company_member(company_id) and (project_id is null or public.can_view_project(project_id)));
create policy "report_templates: admins or project pm add" on public.report_templates for insert to authenticated
    with check (case when project_id is null then public.is_company_admin(company_id)
                     else public.can_manage_project(project_id) and exists (select 1 from public.projects p where p.id = project_id and p.company_id = report_templates.company_id) end);
create policy "report_templates: admins or project pm change" on public.report_templates for update to authenticated
    using (case when project_id is null then public.is_company_admin(company_id) else public.can_manage_project(project_id) end)
    with check (case when project_id is null then public.is_company_admin(company_id) else public.can_manage_project(project_id) end);
create policy "report_templates: admins or project pm remove" on public.report_templates for delete to authenticated
    using (case when project_id is null then public.is_company_admin(company_id) else public.can_manage_project(project_id) end);

-- The four MVP templates (M15.01 step 2), written the first time anyone in the workspace opens reports.
create or replace function public.seed_report_templates(p_company uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    if not public.is_company_member(p_company) then return; end if;
    perform pg_advisory_xact_lock(hashtext('report_templates:' || p_company::text));
    if exists (select 1 from public.report_templates where company_id = p_company and project_id is null) then return; end if;
    insert into public.report_templates (company_id, key, name, audience, sections) values
        (p_company, 'weekly_client', 'Weekly client status', 'client',
         '[{"key":"status","on":true},{"key":"progress","on":true},{"key":"milestones","on":true},{"key":"work","on":true},{"key":"risks","on":true},{"key":"changes","on":true},{"key":"client_actions","on":true},{"key":"decisions","on":true},{"key":"quality","on":true}]'),
        (p_company, 'weekly_internal', 'Weekly internal status', 'internal',
         '[{"key":"status","on":true},{"key":"progress","on":true},{"key":"milestones","on":true},{"key":"work","on":true},{"key":"risks","on":true},{"key":"changes","on":true},{"key":"client_actions","on":true},{"key":"decisions","on":true},{"key":"quality","on":true}]'),
        (p_company, 'monthly_steering', 'Monthly steering', 'internal',
         '[{"key":"status","on":true},{"key":"progress","on":true},{"key":"milestones","on":true},{"key":"risks","on":true},{"key":"changes","on":true},{"key":"decisions","on":true},{"key":"quality","on":true},{"key":"work","on":false},{"key":"client_actions","on":false}]'),
        (p_company, 'milestone', 'Milestone report', 'client',
         '[{"key":"status","on":true},{"key":"milestones","on":true},{"key":"work","on":true},{"key":"quality","on":true},{"key":"changes","on":true},{"key":"client_actions","on":true},{"key":"progress","on":false},{"key":"risks","on":false},{"key":"decisions","on":false}]');
end;
$$;
revoke execute on function public.seed_report_templates(uuid) from public, anon;
grant execute on function public.seed_report_templates(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Reports (M15.01, M15.03, M15.04)
-- ---------------------------------------------------------------------------

create table public.reports (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    template_id uuid references public.report_templates (id) on delete set null,
    template_key text not null,
    title text not null check (char_length(trim(title)) between 1 and 200),
    audience text not null check (audience in ('client', 'internal')),
    period_start date not null,
    period_end date not null,
    status text not null default 'draft' check (status in ('draft', 'shared')),
    version integer not null default 1,
    parent_id uuid references public.reports (id) on delete set null,
    intro text check (intro is null or char_length(intro) <= 2000),
    show_logo boolean not null default true,
    -- The short paragraph at the top; AI drafted until the PM keeps or edits it.
    summary text check (summary is null or char_length(summary) <= 4000),
    summary_ai boolean not null default false,
    -- [{ key, title, data, narrative, narrativeAi }] as generated; data carries its own as of time.
    sections jsonb not null default '[]'::jsonb check (jsonb_typeof(sections) = 'array'),
    -- Verify problems the PM accepted (M15.03), by key.
    accepted text[] not null default '{}',
    generated_at timestamptz not null default now(),
    verified_at timestamptz,
    verified_by uuid references auth.users (id) on delete set null,
    shared_at timestamptz,
    shared_by uuid references auth.users (id) on delete set null,
    -- Who it went to: [{ "userId": uuid or null, "name": "...", "email": "...", "kind": "member"|"client"|"external" }].
    recipients jsonb not null default '[]'::jsonb,
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    check (period_end >= period_start),
    check (status = 'draft' or shared_at is not null)
);
create index reports_project_idx on public.reports (project_id, created_at desc);
create trigger reports_updated_at before update on public.reports for each row execute function public.set_updated_at();
create trigger reports_company before insert or update on public.reports for each row execute function public.check_project_company();

-- A shared report is frozen: later edits are a new version (M15.04 step 3).
create or replace function public.guard_report()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    if old.status = 'shared' then raise exception 'report_frozen' using errcode = '42501'; end if;
    if new.audience <> old.audience or new.project_id <> old.project_id then raise exception 'not_allowed' using errcode = '42501'; end if;
    -- Any change to what the report says clears Mark verified.
    if new.verified_at is not null and old.verified_at is not null
       and (new.sections is distinct from old.sections or new.summary is distinct from old.summary or new.intro is distinct from old.intro) then
        new.verified_at := null;
        new.verified_by := null;
    end if;
    return new;
end;
$$;
create trigger reports_guard before update on public.reports for each row execute function public.guard_report();
revoke execute on function public.guard_report() from public, anon, authenticated;

-- A template's audience can't change once reports exist from it (M15.02); copy it instead.
create or replace function public.guard_report_template()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    if new.audience <> old.audience and exists (select 1 from public.reports r where r.template_id = old.id) then
        raise exception 'audience_locked' using errcode = '23514';
    end if;
    return new;
end;
$$;
create trigger report_templates_guard before update on public.report_templates for each row execute function public.guard_report_template();
revoke execute on function public.guard_report_template() from public, anon, authenticated;

alter table public.reports enable row level security;
-- Drafts are the PM's; shared reports are read by everyone who can see the project.
create policy "reports: team reads shared, pm reads all" on public.reports for select to authenticated
    using (public.is_company_member(company_id) and public.can_view_project(project_id)
           and (status = 'shared' or public.can_manage_project(project_id)));
create policy "reports: pm add" on public.reports for insert to authenticated
    with check (public.can_manage_project(project_id) and status = 'draft');
create policy "reports: pm change" on public.reports for update to authenticated
    using (public.can_manage_project(project_id)) with check (public.can_manage_project(project_id));
create policy "reports: pm remove drafts" on public.reports for delete to authenticated
    using (public.can_manage_project(project_id) and status = 'draft');

-- Who a shared report went to inside Hourswise (members and client users).
create table public.report_shares (
    report_id uuid not null references public.reports (id) on delete cascade,
    user_id uuid not null references auth.users (id) on delete cascade,
    project_id uuid not null references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    created_at timestamptz not null default now(),
    primary key (report_id, user_id)
);
create index report_shares_user_idx on public.report_shares (user_id);
alter table public.report_shares enable row level security;
create policy "report_shares: own or pm read" on public.report_shares for select to authenticated
    using (user_id = (select auth.uid()) or public.can_manage_project(project_id));
create policy "report_shares: pm add" on public.report_shares for insert to authenticated
    with check (public.can_manage_project(project_id));

-- ---------------------------------------------------------------------------
-- 3. Facts the report needs that the PM can't read row by row
-- ---------------------------------------------------------------------------

-- Missed check-ins on this project in a period (M15.03 Verify).
create or replace function public.report_missed_check_ins(p_project uuid, p_from date, p_to date)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
    select case when public.can_manage_project(p_project) then (
        select count(*)::integer from public.check_in_projects x join public.check_ins c on c.id = x.check_in_id
        where x.project_id = p_project and c.status = 'missed' and c.day between p_from and p_to
    ) else 0 end;
$$;
revoke execute on function public.report_missed_check_ins(uuid, date, date) from public, anon;
grant execute on function public.report_missed_check_ins(uuid, date, date) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. The portal: shared client reports sent to the viewer (M14.06, M15.04)
-- ---------------------------------------------------------------------------

create or replace function public.portal_reports(p_project uuid, p_as uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    viewer uuid := public.portal_viewer(p_project, p_as);
begin
    if viewer is null then return '[]'::jsonb; end if;
    return coalesce((
        select jsonb_agg(jsonb_build_object(
            'id', r.id, 'title', r.title, 'periodStart', r.period_start, 'periodEnd', r.period_end, 'version', r.version,
            'sharedAt', r.shared_at, 'intro', r.intro, 'summary', r.summary, 'sections', r.sections
        ) order by r.shared_at desc)
        from public.reports r
        where r.project_id = p_project and r.status = 'shared' and r.audience = 'client'
          and exists (select 1 from public.report_shares s where s.report_id = r.id and s.user_id = viewer)
    ), '[]'::jsonb);
end;
$$;
revoke execute on function public.portal_reports(uuid, uuid) from public, anon;
grant execute on function public.portal_reports(uuid, uuid) to authenticated;
