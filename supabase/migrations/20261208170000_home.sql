-- Spec A, M04 Home: per person checklist state, snoozed and dismissed attention items, and one read of
-- what Home shows about the projects a person can see.
--
-- Check: supabase/checks/20261208170000_home.sql

-- ---------------------------------------------------------------------------
-- 1. Per person Home state (M04.02): hidden checklist, completion shown once, settings reviewed.
-- ---------------------------------------------------------------------------
create table public.home_state (
    user_id uuid not null references auth.users (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    checklist_hidden boolean not null default false,
    checklist_done_seen_at timestamptz,
    settings_reviewed_at timestamptz,
    updated_at timestamptz not null default now(),
    primary key (user_id, company_id)
);

alter table public.home_state enable row level security;

create policy "home_state: own rows" on public.home_state for all to authenticated
    using (user_id = (select auth.uid()))
    with check (user_id = (select auth.uid()) and public.is_company_member(company_id));

-- ---------------------------------------------------------------------------
-- 2. Snooze until tomorrow, or dismiss (M04.03). An item comes back when it gets worse: the level
-- it had when snoozed or dismissed is kept and compared.
-- ---------------------------------------------------------------------------
create table public.attention_snoozes (
    user_id uuid not null references auth.users (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    item_key text not null check (char_length(item_key) between 1 and 200),
    snoozed_until timestamptz,
    dismissed_at timestamptz,
    level integer not null default 1,
    created_at timestamptz not null default now(),
    primary key (user_id, company_id, item_key)
);

alter table public.attention_snoozes enable row level security;

create policy "attention_snoozes: own rows" on public.attention_snoozes for all to authenticated
    using (user_id = (select auth.uid()))
    with check (user_id = (select auth.uid()) and public.is_company_member(company_id));

-- ---------------------------------------------------------------------------
-- 3. The projects on Home (M04.03, M04.05): only those the person can see, with what Home needs
-- in one read: their role, the PMs, setup counts, baseline and the next milestone.
-- ---------------------------------------------------------------------------
create or replace function public.home_projects(p_company uuid)
returns table (
    id uuid,
    name text,
    kind text,
    status text,
    client_name text,
    client_org_id uuid,
    start_date date,
    end_date date,
    updated_at timestamptz,
    scope_summary text,
    deliverable_count integer,
    my_role text,
    pm_names text[],
    member_count integer,
    contact_count integer,
    document_count integer,
    has_baseline boolean,
    next_milestone text,
    next_milestone_date date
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
           m.title, m.day
    from public.projects p
    left join public.client_organisations o on o.id = p.client_org_id
    left join lateral (
        select i.title, coalesce(i.end_date, i.start_date) as day from public.plan_items i
        where i.project_id = p.id and i.type = 'milestone' and coalesce(i.end_date, i.start_date) >= current_date
        order by coalesce(i.end_date, i.start_date) limit 1
    ) m on true
    where p.company_id = p_company and public.can_view_project(p.id)
    order by p.updated_at desc;
$$;

-- ---------------------------------------------------------------------------
-- 4. Getting started checklist facts, per person (M04.02): items already true for them are ticked.
-- PMs count their own projects; Admins count the workspace.
-- ---------------------------------------------------------------------------
create or replace function public.home_checklist(p_company uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
    with me as (select (select auth.uid()) as uid, public.is_company_admin(p_company) as admin),
    mine as (
        select p.id, p.client_org_id from public.projects p, me
        where p.company_id = p_company
          and (me.admin or exists (select 1 from public.project_members pm where pm.project_id = p.id and pm.user_id = me.uid and pm.role = 'pm'))
    )
    select case when not public.is_company_member(p_company) then null else jsonb_build_object(
        'has_project', exists (select 1 from mine),
        'plan_approved', exists (select 1 from public.plan_baselines b join mine on mine.id = b.project_id),
        'team_invited', (select admin from me) and (
                (select count(*) from public.company_members m where m.company_id = p_company and m.status = 'active') > 1
                or exists (select 1 from public.invitations i where i.company_id = p_company and i.kind = 'internal' and i.status in ('sent', 'accepted')))
            or exists (select 1 from public.project_members pm join mine on mine.id = pm.project_id, me where pm.role in ('pm', 'member') and pm.user_id <> me.uid),
        'client_invited', exists (select 1 from public.client_memberships c where c.company_id = p_company and c.status = 'active'
                                   and ((select admin from me) or c.client_org_id in (select client_org_id from mine)))
            or exists (select 1 from public.invitations i, me where i.company_id = p_company and i.kind = 'client' and i.status in ('sent', 'accepted')
                       and (me.admin or i.client_org_id in (select client_org_id from mine))),
        'state', (select jsonb_build_object('hidden', s.checklist_hidden, 'done_seen_at', s.checklist_done_seen_at, 'settings_reviewed_at', s.settings_reviewed_at)
                  from public.home_state s, me where s.user_id = me.uid and s.company_id = p_company)
    ) end;
$$;

revoke execute on function public.home_projects(uuid) from public, anon;
revoke execute on function public.home_checklist(uuid) from public, anon;
grant execute on function public.home_projects(uuid) to authenticated;
grant execute on function public.home_checklist(uuid) to authenticated;
