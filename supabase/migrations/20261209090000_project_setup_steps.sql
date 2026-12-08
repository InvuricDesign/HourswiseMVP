-- Spec B, M05.00 to M05.04: projects list, step by step creation, setup items, drafts.
-- Also the per document AI reading that M05.01.S2 (Fill details) and M06.04 (project summary) share:
-- a document is read once and every later feature reuses the reading.

-- ---------------------------------------------------------------------------
-- 1. Project fields from the new Details step
-- ---------------------------------------------------------------------------

alter table public.projects
    add column client_timezone text,
    add column budget_amount numeric(14, 2) check (budget_amount is null or budget_amount >= 0),
    add column budget_currency text check (budget_currency is null or budget_currency ~ '^[A-Z]{3}$'),
    -- Setup items a PM marked as not needed: {"no_documents": true, "no_checkins": true}
    add column setup_marks jsonb not null default '{}'::jsonb,
    add column archived_at timestamptz;

comment on column public.projects.budget is 'Budget as written in a document or by the PM (kept when it is not a plain amount, for example "TBD").';

-- A new project is Active from the moment it is created (M05.01). Older ones in setup or planning become Active.
alter table public.projects alter column status set default 'active';
update public.projects set status = 'active' where status in ('setup', 'planning');

-- Budgets typed as text before: keep plain amounts as amount and currency, leave the rest as written.
update public.projects
set budget_amount = replace(substring(budget from '[0-9][0-9,]*(?:\.[0-9]+)?'), ',', '')::numeric,
    budget_currency = case
        -- Specific codes first: "$29,760 AUD" is Australian dollars, not US dollars.
        when budget ~* '(usd|us\$)' then 'USD'
        when budget ~* '(aud|a\$)' then 'AUD'
        when budget ~* '(cad|c\$)' then 'CAD'
        when budget ~* '(sgd|s\$)' then 'SGD'
        when budget ~* '(nzd|nz\$)' then 'NZD'
        when budget ~* '(\$|usd)' then 'USD'
        when budget ~* '(€|eur)' then 'EUR'
        when budget ~* '(£|gbp)' then 'GBP'
        when budget ~* '(₹|inr|rs\.?\s)' then 'INR'
    end,
    budget = null
where budget is not null
  and budget ~ '^\s*\D{0,4}\s*[0-9][0-9,]*(\.[0-9]+)?\s*(k|K)?\s*\D{0,4}\s*$'
  and budget !~ '[0-9]\s*(k|K)'
  and budget ~* '(\$|usd|€|eur|£|gbp|₹|inr|rs|aud|cad|sgd|nzd)';

-- ---------------------------------------------------------------------------
-- 2. Client organisations are picked directly now (M05.01 step 1)
-- ---------------------------------------------------------------------------

-- Any client project still without an organisation is linked by name, creating it when none matches
-- (Ankit, 8 Dec 2026: convert old data automatically). The bridge trigger below does the matching.
update public.projects set client_name = client_name where kind = 'client' and client_org_id is null and coalesce(trim(client_name), '') <> '';

-- From now on the organisation is the source; client_name is kept as a copy of its name for display.
create or replace function public.link_project_client_org()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    org record;
begin
    if new.kind = 'internal' then
        new.client_org_id := null;
        new.client_name := null;
        return new;
    end if;
    if new.client_org_id is not null then
        select o.id, o.name into org from public.client_organisations o where o.id = new.client_org_id and o.company_id = new.company_id;
        if org.id is null then
            raise exception 'client organisation does not belong to company' using errcode = '23514';
        end if;
        new.client_name := org.name;
    elsif new.client_name is not null and trim(new.client_name) <> '' then
        -- Older callers still send a name: match it, or create the organisation.
        select o.id, o.name into org from public.client_organisations o
        where o.company_id = new.company_id and o.normalized_name = lower(regexp_replace(trim(new.client_name), '\s+', ' ', 'g'));
        if org.id is null then
            insert into public.client_organisations (company_id, name, source, created_by)
            values (new.company_id, trim(new.client_name), 'project', new.created_by)
            returning id, name into org;
        end if;
        new.client_org_id := org.id;
        new.client_name := org.name;
    end if;
    return new;
end;
$$;

-- Renaming an organisation renames it on its projects.
create or replace function public.sync_client_name_to_projects()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    if new.name is distinct from old.name then
        update public.projects set client_name = new.name where client_org_id = new.id;
    end if;
    return new;
end;
$$;
create trigger client_organisations_sync_name after update on public.client_organisations for each row execute function public.sync_client_name_to_projects();
revoke execute on function public.sync_client_name_to_projects() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. The active project limit, also enforced by the database (the app checks first, with a plain message)
-- ---------------------------------------------------------------------------

create or replace function public.active_project_room(p_company uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
    -- Projects still allowed; null means no limit.
    select case
        when lim is null then null
        else greatest(lim - (select count(*)::int from public.projects p where p.company_id = p_company and p.status <> 'closed'), 0)
    end
    from (
        select case when jsonb_typeof(coalesce(c.limit_overrides -> 'active_projects', pl.limits -> 'active_projects')) = 'number'
                    then (coalesce(c.limit_overrides -> 'active_projects', pl.limits -> 'active_projects'))::text::int end as lim
        from public.companies c join public.plans pl on pl.key = c.plan_key
        where c.id = p_company
    ) x;
$$;
revoke execute on function public.active_project_room(uuid) from public, anon, authenticated;

create or replace function public.enforce_project_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    if new.status <> 'closed' and coalesce(public.active_project_room(new.company_id), 1) <= 0 then
        raise exception 'project_limit' using errcode = 'P0001';
    end if;
    return new;
end;
$$;
create trigger projects_limit before insert on public.projects for each row execute function public.enforce_project_limit();
revoke execute on function public.enforce_project_limit() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Project setup drafts (M05.04): private to their author, kept 30 days, never counted as projects
-- ---------------------------------------------------------------------------

create table public.project_setup_drafts (
    id uuid primary key default gen_random_uuid(),
    company_id uuid not null references public.companies (id) on delete cascade,
    user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
    step text not null default 'client' check (step in ('client', 'details', 'documents', 'people', 'review')),
    route text not null default 'manual' check (route in ('manual', 'documents')),
    title text,
    "values" jsonb not null default '{}'::jsonb,
    -- The last "Fill details from these documents" result: suggestions with sources, gaps, problems.
    fill jsonb,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index project_setup_drafts_user_idx on public.project_setup_drafts (user_id, company_id, updated_at desc);
create trigger project_setup_drafts_updated_at before update on public.project_setup_drafts for each row execute function public.set_updated_at();

alter table public.project_setup_drafts enable row level security;
create policy "project_setup_drafts: own read" on public.project_setup_drafts for select to authenticated
    using (user_id = (select auth.uid()) and public.is_company_member(company_id));
create policy "project_setup_drafts: own add" on public.project_setup_drafts for insert to authenticated
    with check (user_id = (select auth.uid()) and public.can_create_project(company_id));
create policy "project_setup_drafts: own change" on public.project_setup_drafts for update to authenticated
    using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and public.is_company_member(company_id));
create policy "project_setup_drafts: own remove" on public.project_setup_drafts for delete to authenticated
    using (user_id = (select auth.uid()));

-- Drafts older than 30 days are removed by the jobs runner; it returns them so their files go too.
create or replace function public.purge_old_setup_drafts()
returns table (company_id uuid, draft_id uuid)
language sql
security definer
set search_path = ''
as $$
    delete from public.project_setup_drafts d where d.updated_at < now() - interval '30 days'
    returning d.company_id, d.id;
$$;
revoke execute on function public.purge_old_setup_drafts() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Document readings: what AI understood from one document, read once (M05.01.S2, M06.04)
-- ---------------------------------------------------------------------------

create table public.document_readings (
    id uuid primary key default gen_random_uuid(),
    company_id uuid not null references public.companies (id) on delete cascade,
    draft_id uuid references public.project_setup_drafts (id) on delete set null,
    project_id uuid references public.projects (id) on delete cascade,
    document_id uuid references public.project_documents (id) on delete cascade,
    storage_path text not null,
    file_name text not null,
    outcome text not null check (outcome in ('read', 'not_project', 'unreadable')),
    reading jsonb not null default '{}'::jsonb,
    read_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now()
);
create index document_readings_project_idx on public.document_readings (project_id);
create index document_readings_draft_idx on public.document_readings (draft_id);

alter table public.document_readings enable row level security;
-- Readings hold the budget, which is always internal: only internal members of the project (or the reader, before the project exists).
create policy "document_readings: internal read" on public.document_readings for select to authenticated
    using (public.is_company_member(company_id)
           and ((project_id is not null and public.can_view_project(project_id)) or read_by = (select auth.uid())));
create policy "document_readings: reader add" on public.document_readings for insert to authenticated
    with check (read_by = (select auth.uid()) and public.is_company_member(company_id)
                and (project_id is null or public.can_view_project(project_id)));
create policy "document_readings: reader or pm link" on public.document_readings for update to authenticated
    using (public.is_company_member(company_id) and (read_by = (select auth.uid()) or (project_id is not null and public.can_manage_project(project_id))))
    with check (public.is_company_member(company_id) and (project_id is null or public.can_manage_project(project_id)));

-- ---------------------------------------------------------------------------
-- 6. Projects list rows (M05.00) and setup facts (M05.03), one round trip each
-- ---------------------------------------------------------------------------

create or replace function public.project_rows(p_company uuid)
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
    archived_at timestamptz,
    pm_ids uuid[],
    pm_names text[],
    has_baseline boolean,
    next_milestone text,
    next_milestone_date date
)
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
        where i.project_id = p.id and i.type = 'milestone' and coalesce(i.end_date, i.start_date) >= current_date
        order by coalesce(i.end_date, i.start_date) limit 1
    ) m on true
    where p.company_id = p_company and public.is_company_member(p_company) and public.can_view_project(p.id)
    order by p.updated_at desc;
$$;
revoke execute on function public.project_rows(uuid) from public, anon;
grant execute on function public.project_rows(uuid) to authenticated;

-- What the Setup card needs (M05.03). Items tick themselves: everything is counted, nothing stored.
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
        'marks', p.setup_marks
    ) end
    from public.projects p where p.id = p_project;
$$;
revoke execute on function public.project_setup_facts(uuid) from public, anon;
grant execute on function public.project_setup_facts(uuid) to authenticated;

-- Home reads the same setup facts as the overview (one rule for both): client people and marks join home_projects.
drop function public.home_projects(uuid);
create function public.home_projects(p_company uuid)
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
    next_milestone_date date,
    client_people integer,
    setup_marks jsonb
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
           p.setup_marks
    from public.projects p
    left join public.client_organisations o on o.id = p.client_org_id
    left join lateral (
        select i.title, coalesce(i.end_date, i.start_date) as day from public.plan_items i
        where i.project_id = p.id and i.type = 'milestone' and coalesce(i.end_date, i.start_date) >= current_date
        order by coalesce(i.end_date, i.start_date) limit 1
    ) m on true
    where p.company_id = p_company and p.archived_at is null and public.can_view_project(p.id)
    order by p.updated_at desc;
$$;
revoke execute on function public.home_projects(uuid) from public, anon;
grant execute on function public.home_projects(uuid) to authenticated;

-- The People step (M05.01 step 4): who can be added. Anyone allowed to create a project sees active
-- internal people and active client users, even a Team Member who doesn't lead a project yet.
create or replace function public.project_setup_people(p_company uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
    select case when not (public.can_create_project(p_company) or public.sees_people(p_company)) then null else jsonb_build_object(
        'members', coalesce((
            select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'name', pr.full_name, 'email', pr.email, 'role', m.role) order by coalesce(pr.full_name, pr.email))
            from public.company_members m join public.profiles pr on pr.id = m.user_id
            where m.company_id = p_company and m.status = 'active'), '[]'::jsonb),
        'clients', coalesce((
            select jsonb_agg(jsonb_build_object('org_id', c.client_org_id, 'user_id', c.user_id, 'name', pr.full_name, 'email', pr.email, 'role', c.role) order by coalesce(pr.full_name, pr.email))
            from public.client_memberships c join public.profiles pr on pr.id = c.user_id
            join public.client_organisations o on o.id = c.client_org_id and o.archived_at is null
            where c.company_id = p_company and c.status = 'active'), '[]'::jsonb)
    ) end;
$$;
revoke execute on function public.project_setup_people(uuid) from public, anon;
grant execute on function public.project_setup_people(uuid) to authenticated;
