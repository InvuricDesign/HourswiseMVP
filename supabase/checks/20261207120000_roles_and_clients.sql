-- Before and after check for migration 20261207120000_roles_and_clients.
-- Run the BEFORE query, apply the migration, run the AFTER query, and compare.
-- The numbers that must match are marked "= before".

-- BEFORE
select
    (select count(*) from auth.users) as users,
    (select count(*) from public.companies) as workspaces,
    (select count(*) from public.projects) as projects,
    (select count(*) from public.projects where kind = 'client' and nullif(trim(client_name), '') is not null) as named_client_projects,
    (select count(distinct (company_id, lower(trim(client_name)))) from public.projects where kind = 'client' and nullif(trim(client_name), '') is not null) as distinct_clients,
    (select count(*) from public.project_contacts) as contacts,
    (select count(*) from public.project_documents) as documents,
    (select count(*) from public.plan_items) as plan_items,
    (select count(*) from public.plan_baselines) as baselines;

-- AFTER
select
    (select count(*) from auth.users) as users,                                   -- = before
    (select count(*) from public.companies) as workspaces,                        -- = before
    (select count(*) from public.projects) as projects,                           -- = before
    (select count(*) from public.client_organisations) as client_organisations,   -- = before.distinct_clients
    (select count(*) from public.projects where client_org_id is not null) as linked_projects, -- = before.named_client_projects
    (select count(*) from public.project_contacts where status = 'suggested') as suggested_contacts, -- = before.contacts
    (select count(*) from public.project_documents) as documents,                 -- = before
    (select count(*) from public.plan_items) as plan_items,                       -- = before
    (select count(*) from public.plan_baselines) as baselines,                    -- = before
    (select count(*) from public.projects p where not exists (select 1 from public.project_members m where m.project_id = p.id and m.role = 'pm')) as projects_without_pm; -- = 0

-- RESULT, 7 Dec 2026, Hourswise MVP Mumbai (after removing the stray test account and its workspace):
-- before: users 1, workspaces 1, projects 2, named_client_projects 2, distinct_clients 2, contacts 1, documents 2, plan_items 1, baselines 0
-- after:  users 1, workspaces 1, projects 2, client_organisations 2 (Flick Anticimex Pty Ltd, Lew Innovation), linked_projects 2,
--         suggested_contacts 1, documents 2, plan_items 1, baselines 0, projects_without_pm 0
-- Access check as the workspace Admin: sees 2 projects, 1 plan item, 2 documents, 2 client organisations; can manage both projects.
