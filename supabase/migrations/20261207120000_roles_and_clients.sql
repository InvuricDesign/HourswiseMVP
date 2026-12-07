-- Roles, client organisations and project membership (Spec A groundwork; Product Definition section 3).
--
-- Also converts existing data, as a rehearsal of how real customer data will be migrated:
--   * free text project clients become client organisations, linked by client_org_id
--   * existing project contacts become suggested client contacts
--   * every project creator becomes that project's PM
-- The conversion checks itself and aborts the whole migration if any count is off.
-- Before and after checks: supabase/checks/20261207120000_roles_and_clients.sql

-- ---------------------------------------------------------------------------
-- 1. Workspace roles and membership status
-- ---------------------------------------------------------------------------

alter type public.company_role add value if not exists 'leadership';

create type public.membership_status as enum ('active', 'deactivated');

alter table public.company_members
    add column status public.membership_status not null default 'active',
    add column deactivated_at timestamptz;

-- Deactivated people can no longer reach the workspace (Spec A M03.07).
create or replace function public.is_company_member(target_company uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1 from public.company_members m
        where m.company_id = target_company and m.user_id = (select auth.uid()) and m.status = 'active'
    );
$$;

create or replace function public.is_company_admin(target_company uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1 from public.company_members m
        where m.company_id = target_company and m.user_id = (select auth.uid()) and m.status = 'active' and m.role = 'admin'
    );
$$;

-- Admins and Internal Leadership see every project in the workspace.
create or replace function public.sees_all_projects(target_company uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1 from public.company_members m
        where m.company_id = target_company and m.user_id = (select auth.uid()) and m.status = 'active'
          and m.role::text in ('admin', 'leadership')
    );
$$;

-- ---------------------------------------------------------------------------
-- 2. Client organisations
-- ---------------------------------------------------------------------------

create table public.client_organisations (
    id uuid primary key default gen_random_uuid(),
    company_id uuid not null references public.companies (id) on delete cascade,
    name text not null check (char_length(trim(name)) between 1 and 160),
    normalized_name text generated always as (lower(regexp_replace(trim(name), '\s+', ' ', 'g'))) stored,
    website text,
    domain text,
    logo_path text,
    internal_notes text,
    holidays jsonb not null default '[]'::jsonb,
    archived_at timestamptz,
    source text not null default 'manual',
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (company_id, normalized_name)
);

create index client_organisations_company_idx on public.client_organisations (company_id);
create trigger client_organisations_updated_at before update on public.client_organisations for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 3. Client memberships (client users; invites and portal access come in M03)
-- ---------------------------------------------------------------------------

create type public.client_role as enum ('executive', 'project_member');

create table public.client_memberships (
    id uuid primary key default gen_random_uuid(),
    company_id uuid not null references public.companies (id) on delete cascade,
    client_org_id uuid not null references public.client_organisations (id) on delete cascade,
    user_id uuid not null references auth.users (id) on delete cascade,
    role public.client_role not null default 'project_member',
    is_approver boolean not null default false,
    status public.membership_status not null default 'active',
    created_at timestamptz not null default now(),
    unique (client_org_id, user_id)
);

create index client_memberships_user_idx on public.client_memberships (user_id);

create or replace function public.check_client_org_company()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    if not exists (select 1 from public.client_organisations o where o.id = new.client_org_id and o.company_id = new.company_id) then
        raise exception 'client organisation does not belong to company' using errcode = '23514';
    end if;
    return new;
end;
$$;
create trigger client_memberships_company before insert or update on public.client_memberships for each row execute function public.check_client_org_company();
revoke execute on function public.check_client_org_company() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Projects link to a client organisation
-- ---------------------------------------------------------------------------

alter table public.projects add column client_org_id uuid references public.client_organisations (id) on delete set null;
create index projects_client_org_idx on public.projects (client_org_id);

-- Temporary bridge until Spec B (M05.01) rebuilds project creation around client organisations:
-- a client project saved with a free text client name is linked to the matching organisation,
-- which is created if it doesn't exist yet. Remove when creation picks organisations directly.
create or replace function public.link_project_client_org()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    org_id uuid;
begin
    if new.kind = 'client' and new.client_name is not null and trim(new.client_name) <> ''
       and (tg_op = 'INSERT' or new.client_name is distinct from old.client_name or new.client_org_id is null) then
        select o.id into org_id from public.client_organisations o
        where o.company_id = new.company_id and o.normalized_name = lower(regexp_replace(trim(new.client_name), '\s+', ' ', 'g'));
        if org_id is null then
            insert into public.client_organisations (company_id, name, source, created_by)
            values (new.company_id, trim(new.client_name), 'project', new.created_by)
            returning id into org_id;
        end if;
        new.client_org_id := org_id;
    elsif new.kind = 'internal' then
        new.client_org_id := null;
    end if;
    return new;
end;
$$;
create trigger projects_link_client_org before insert or update on public.projects for each row execute function public.link_project_client_org();
revoke execute on function public.link_project_client_org() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Project membership and project roles
-- ---------------------------------------------------------------------------

create type public.project_role as enum ('pm', 'member', 'client');

create table public.project_members (
    project_id uuid not null references public.projects (id) on delete cascade,
    user_id uuid not null references auth.users (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    role public.project_role not null default 'member',
    added_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    primary key (project_id, user_id)
);

create index project_members_user_idx on public.project_members (user_id);
create trigger project_members_company before insert or update on public.project_members for each row execute function public.check_project_company();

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
          and public.is_company_member(p.company_id)
          and (public.sees_all_projects(p.company_id)
               or exists (select 1 from public.project_members pm where pm.project_id = p.id and pm.user_id = (select auth.uid())))
    );
$$;

-- PMs of the project and workspace Admins manage it.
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
          and (public.is_company_admin(p.company_id)
               or (public.is_company_member(p.company_id)
                   and exists (select 1 from public.project_members pm where pm.project_id = p.id and pm.user_id = (select auth.uid()) and pm.role = 'pm')))
    );
$$;

-- Whoever creates a project becomes its PM (Product Definition section 3).
create or replace function public.add_creator_as_pm()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    insert into public.project_members (project_id, user_id, company_id, role, added_by)
    values (new.id, new.created_by, new.company_id, 'pm', new.created_by)
    on conflict (project_id, user_id) do update set role = 'pm';
    return new;
end;
$$;
create trigger projects_add_creator_as_pm after insert on public.projects for each row execute function public.add_creator_as_pm();
revoke execute on function public.add_creator_as_pm() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. Project contacts become suggested client contacts
-- ---------------------------------------------------------------------------

create type public.contact_status as enum ('suggested', 'invited', 'dismissed');

alter table public.project_contacts
    add column status public.contact_status not null default 'suggested',
    add column origin text not null default 'person' check (origin in ('person', 'ai')),
    add column client_org_id uuid references public.client_organisations (id) on delete set null;

-- ---------------------------------------------------------------------------
-- 7. Convert existing data, with checks
-- ---------------------------------------------------------------------------

do $$
declare
    expected_orgs int;
    client_projects_with_name int;
    projects_total int;
    contacts_total int;
begin
    select count(distinct (company_id, lower(regexp_replace(trim(client_name), '\s+', ' ', 'g'))))
      into expected_orgs
      from public.projects where kind = 'client' and nullif(trim(client_name), '') is not null;
    select count(*) into client_projects_with_name from public.projects where kind = 'client' and nullif(trim(client_name), '') is not null;
    select count(*) into projects_total from public.projects;
    select count(*) into contacts_total from public.project_contacts;

    -- Clients: firing the bridge trigger links (and creates) the organisations.
    update public.projects set client_org_id = null where kind = 'client' and nullif(trim(client_name), '') is not null;

    -- Creators become PMs.
    insert into public.project_members (project_id, user_id, company_id, role, added_by)
    select p.id, p.created_by, p.company_id, 'pm', p.created_by from public.projects p
    on conflict (project_id, user_id) do update set role = 'pm';

    -- Contacts become suggested contacts of the project's client organisation.
    update public.project_contacts c set status = 'suggested', origin = 'person', client_org_id = p.client_org_id
    from public.projects p where p.id = c.project_id;

    -- Checks: abort everything if any of these is off.
    if (select count(*) from public.client_organisations) <> expected_orgs then
        raise exception 'migration check failed: expected % client organisations, found %', expected_orgs, (select count(*) from public.client_organisations);
    end if;
    if (select count(*) from public.projects where kind = 'client' and nullif(trim(client_name), '') is not null and client_org_id is not null) <> client_projects_with_name then
        raise exception 'migration check failed: not every named client project is linked to an organisation';
    end if;
    if (select count(*) from public.projects p where exists (select 1 from public.project_members m where m.project_id = p.id and m.role = 'pm')) <> projects_total then
        raise exception 'migration check failed: a project has no PM';
    end if;
    if (select count(*) from public.project_contacts where status = 'suggested') <> contacts_total then
        raise exception 'migration check failed: not every contact became a suggested contact';
    end if;
    if (select count(*) from public.projects) <> projects_total or (select count(*) from public.project_contacts) <> contacts_total then
        raise exception 'migration check failed: rows were lost';
    end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. Row level security: project data follows project access
-- ---------------------------------------------------------------------------

alter table public.client_organisations enable row level security;
alter table public.client_memberships enable row level security;
alter table public.project_members enable row level security;

-- Client organisations: internal members read; Admins and PMs (anyone who can create projects) manage.
create policy "client_organisations: members read" on public.client_organisations for select to authenticated using (public.is_company_member(company_id));
create policy "client_organisations: admins and members add" on public.client_organisations for insert to authenticated
    with check (public.is_company_member(company_id) and not exists (select 1 from public.company_members m where m.company_id = client_organisations.company_id and m.user_id = (select auth.uid()) and m.role::text = 'leadership'));
create policy "client_organisations: admins and members change" on public.client_organisations for update to authenticated
    using (public.is_company_member(company_id)) with check (public.is_company_member(company_id));

-- Client memberships: read by internal members; managed by Admins (M03 widens this to PMs of the org's projects).
create policy "client_memberships: members read" on public.client_memberships for select to authenticated using (public.is_company_member(company_id) or user_id = (select auth.uid()));
create policy "client_memberships: admins manage" on public.client_memberships for all to authenticated using (public.is_company_admin(company_id)) with check (public.is_company_admin(company_id));

-- Project members: visible to anyone who sees the project; managed by its PMs and Admins.
create policy "project_members: read with project" on public.project_members for select to authenticated using (public.can_view_project(project_id));
create policy "project_members: pms add" on public.project_members for insert to authenticated with check (public.can_manage_project(project_id));
create policy "project_members: pms change" on public.project_members for update to authenticated using (public.can_manage_project(project_id)) with check (public.can_manage_project(project_id));
create policy "project_members: pms remove" on public.project_members for delete to authenticated using (public.can_manage_project(project_id));

-- Projects: Admins and Leadership see all; others see projects they belong to.
-- The creator check lets the creating statement return its row before the PM membership is added.
drop policy "projects: members read" on public.projects;
drop policy "projects: members update" on public.projects;
drop policy "projects: members create" on public.projects;
create policy "projects: read with access" on public.projects for select to authenticated
    using (public.is_company_member(company_id) and (public.sees_all_projects(company_id) or created_by = (select auth.uid()) or exists (select 1 from public.project_members pm where pm.project_id = projects.id and pm.user_id = (select auth.uid()))));
create policy "projects: internal members create" on public.projects for insert to authenticated
    with check (public.is_company_member(company_id) and created_by = (select auth.uid())
                and not exists (select 1 from public.company_members m where m.company_id = projects.company_id and m.user_id = (select auth.uid()) and m.role::text = 'leadership'));
create policy "projects: pms update" on public.projects for update to authenticated using (public.can_manage_project(id)) with check (public.can_manage_project(id));

-- Child tables: read with project access, change by the project's PMs and Admins.
drop policy "project_contacts: members read" on public.project_contacts;
drop policy "project_contacts: members add" on public.project_contacts;
drop policy "project_contacts: members change" on public.project_contacts;
drop policy "project_contacts: members remove" on public.project_contacts;
create policy "project_contacts: read with project" on public.project_contacts for select to authenticated using (public.can_view_project(project_id));
create policy "project_contacts: pms add" on public.project_contacts for insert to authenticated with check (public.can_manage_project(project_id));
create policy "project_contacts: pms change" on public.project_contacts for update to authenticated using (public.can_manage_project(project_id)) with check (public.can_manage_project(project_id));
create policy "project_contacts: pms remove" on public.project_contacts for delete to authenticated using (public.can_manage_project(project_id));

drop policy "project_documents: members read" on public.project_documents;
drop policy "project_documents: members add" on public.project_documents;
drop policy "project_documents: members remove" on public.project_documents;
create policy "project_documents: read with project" on public.project_documents for select to authenticated using (public.can_view_project(project_id));
create policy "project_documents: pms add" on public.project_documents for insert to authenticated with check (public.can_manage_project(project_id) and uploaded_by = (select auth.uid()));
create policy "project_documents: pms remove" on public.project_documents for delete to authenticated using (public.can_manage_project(project_id));

drop policy "plan_items: members read" on public.plan_items;
drop policy "plan_items: members add" on public.plan_items;
drop policy "plan_items: members change" on public.plan_items;
drop policy "plan_items: members remove" on public.plan_items;
create policy "plan_items: read with project" on public.plan_items for select to authenticated using (public.can_view_project(project_id));
create policy "plan_items: pms add" on public.plan_items for insert to authenticated with check (public.can_manage_project(project_id));
create policy "plan_items: pms change" on public.plan_items for update to authenticated using (public.can_manage_project(project_id)) with check (public.can_manage_project(project_id));
create policy "plan_items: pms remove" on public.plan_items for delete to authenticated using (public.can_manage_project(project_id));

drop policy "plan_dependencies: members read" on public.plan_dependencies;
drop policy "plan_dependencies: members add" on public.plan_dependencies;
drop policy "plan_dependencies: members remove" on public.plan_dependencies;
create policy "plan_dependencies: read with project" on public.plan_dependencies for select to authenticated using (public.can_view_project(project_id));
create policy "plan_dependencies: pms add" on public.plan_dependencies for insert to authenticated with check (public.can_manage_project(project_id));
create policy "plan_dependencies: pms remove" on public.plan_dependencies for delete to authenticated using (public.can_manage_project(project_id));

drop policy "plan_baselines: members read" on public.plan_baselines;
drop policy "plan_baselines: members add" on public.plan_baselines;
create policy "plan_baselines: read with project" on public.plan_baselines for select to authenticated using (public.can_view_project(project_id));
create policy "plan_baselines: pms add" on public.plan_baselines for insert to authenticated with check (public.can_manage_project(project_id) and approved_by = (select auth.uid()));

drop policy "plan_drafts: members read" on public.plan_drafts;
drop policy "plan_drafts: members add" on public.plan_drafts;
drop policy "plan_drafts: members change" on public.plan_drafts;
drop policy "plan_drafts: members remove" on public.plan_drafts;
create policy "plan_drafts: read with project" on public.plan_drafts for select to authenticated using (public.can_view_project(project_id));
create policy "plan_drafts: pms add" on public.plan_drafts for insert to authenticated with check (public.can_manage_project(project_id) and created_by = (select auth.uid()));
create policy "plan_drafts: pms change" on public.plan_drafts for update to authenticated using (public.can_manage_project(project_id)) with check (public.can_manage_project(project_id));
create policy "plan_drafts: pms remove" on public.plan_drafts for delete to authenticated using (public.can_manage_project(project_id));

-- Helper functions are for policies only.
revoke execute on function public.sees_all_projects(uuid) from public, anon;
revoke execute on function public.can_view_project(uuid) from public, anon;
revoke execute on function public.can_manage_project(uuid) from public, anon;
grant execute on function public.sees_all_projects(uuid), public.can_view_project(uuid), public.can_manage_project(uuid) to authenticated;
