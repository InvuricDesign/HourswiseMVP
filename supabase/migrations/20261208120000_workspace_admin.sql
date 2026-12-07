-- Spec A, M02 Workspace Administration: holidays, who can create projects, AI usage by feature,
-- logo and export storage, and deleting a workspace with 30 days to restore it.
-- Every new table has row level security in this same file.

-- ---------------------------------------------------------------------------
-- A deleted workspace is locked for everyone at once: membership checks fail, so every
-- row level policy built on them hides its data (M02.07.S2).
-- ---------------------------------------------------------------------------
alter table public.companies
    add column deleted_at timestamptz,
    add column deleted_by uuid references auth.users (id) on delete set null;

create or replace function public.is_company_member(target_company uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1 from public.company_members m join public.companies c on c.id = m.company_id
        where m.company_id = target_company and m.user_id = (select auth.uid()) and m.status = 'active' and c.deleted_at is null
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
        select 1 from public.company_members m join public.companies c on c.id = m.company_id
        where m.company_id = target_company and m.user_id = (select auth.uid()) and m.status = 'active' and m.role = 'admin' and c.deleted_at is null
    );
$$;

create or replace function public.sees_all_projects(target_company uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1 from public.company_members m join public.companies c on c.id = m.company_id
        where m.company_id = target_company and m.user_id = (select auth.uid()) and m.status = 'active'
          and m.role::text in ('admin', 'leadership') and c.deleted_at is null
    );
$$;

-- Memberships now say whether the workspace was deleted, so people see "This workspace has been deleted".
drop function if exists public.my_memberships();
create or replace function public.my_memberships()
returns table (company_id uuid, company_name text, logo_url text, kind text, role text, client_org_name text, welcomed boolean, unread integer, deleted_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
    select c.id, c.name, c.logo_url, 'internal', m.role::text, null::text, m.welcomed_at is not null,
           (select count(*)::int from public.notifications n where n.company_id = c.id and n.user_id = m.user_id and n.in_app and n.read_at is null),
           c.deleted_at
    from public.company_members m join public.companies c on c.id = m.company_id
    where m.user_id = (select auth.uid()) and m.status = 'active'
    union all
    select c.id, c.name, c.logo_url, 'client', cm.role::text, o.name, cm.welcomed_at is not null,
           (select count(*)::int from public.notifications n where n.company_id = c.id and n.user_id = cm.user_id and n.in_app and n.read_at is null),
           c.deleted_at
    from public.client_memberships cm
    join public.companies c on c.id = cm.company_id
    join public.client_organisations o on o.id = cm.client_org_id
    where cm.user_id = (select auth.uid()) and cm.status = 'active'
      and not exists (select 1 from public.company_members m2 where m2.company_id = cm.company_id and m2.user_id = cm.user_id and m2.status = 'active');
$$;
revoke execute on function public.my_memberships() from public, anon;
grant execute on function public.my_memberships() to authenticated;

-- Delete: an Admin types the workspace name. Returns the other Admins to tell (ids only).
create or replace function public.delete_workspace(p_company uuid, p_confirm_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    uid uuid := (select auth.uid());
    c public.companies;
begin
    if not public.is_company_admin(p_company) then
        return jsonb_build_object('ok', false, 'reason', 'not_admin');
    end if;
    select * into c from public.companies where id = p_company for update;
    if lower(trim(p_confirm_name)) <> lower(trim(c.name)) then
        return jsonb_build_object('ok', false, 'reason', 'name_mismatch');
    end if;
    update public.companies set deleted_at = now(), deleted_by = uid where id = p_company;
    return jsonb_build_object('ok', true, 'deleted_at', now());
end;
$$;

-- Restore: any Admin of the workspace, within 30 days.
create or replace function public.restore_workspace(p_company uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    c public.companies;
begin
    if not exists (select 1 from public.company_members m where m.company_id = p_company and m.user_id = (select auth.uid()) and m.status = 'active' and m.role = 'admin') then
        return jsonb_build_object('ok', false, 'reason', 'not_admin');
    end if;
    select * into c from public.companies where id = p_company for update;
    if c.deleted_at is null then
        return jsonb_build_object('ok', true, 'already', true);
    end if;
    if c.deleted_at < now() - interval '30 days' then
        return jsonb_build_object('ok', false, 'reason', 'too_late');
    end if;
    update public.companies set deleted_at = null, deleted_by = null where id = p_company;
    return jsonb_build_object('ok', true, 'already', false);
end;
$$;

-- After 30 days everything is removed permanently (scheduled job, service role only).
create or replace function public.purge_deleted_workspaces()
returns uuid[]
language plpgsql
security definer
set search_path = ''
as $$
declare
    ids uuid[];
begin
    select coalesce(array_agg(id), '{}') into ids from public.companies where deleted_at < now() - interval '30 days';
    delete from public.companies where id = any (ids);
    return ids;
end;
$$;

revoke execute on function public.delete_workspace(uuid, text) from public, anon;
revoke execute on function public.restore_workspace(uuid) from public, anon;
revoke execute on function public.purge_deleted_workspaces() from public, anon, authenticated;
grant execute on function public.delete_workspace(uuid, text) to authenticated;
grant execute on function public.restore_workspace(uuid) to authenticated;
grant execute on function public.purge_deleted_workspaces() to service_role;

-- ---------------------------------------------------------------------------
-- Holidays (M02.02): the company's own dated list. Working day calculations skip them.
-- ---------------------------------------------------------------------------
create table public.company_holidays (
    id uuid primary key default gen_random_uuid(),
    company_id uuid not null references public.companies (id) on delete cascade,
    day date not null,
    name text not null check (char_length(trim(name)) between 1 and 120),
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    unique (company_id, day)
);

alter table public.company_holidays enable row level security;

create policy "company_holidays: members read" on public.company_holidays
    for select to authenticated using (public.is_company_member(company_id));
create policy "company_holidays: admins add" on public.company_holidays
    for insert to authenticated with check (public.is_company_admin(company_id));
create policy "company_holidays: admins change" on public.company_holidays
    for update to authenticated using (public.is_company_admin(company_id)) with check (public.is_company_admin(company_id));
create policy "company_holidays: admins remove" on public.company_holidays
    for delete to authenticated using (public.is_company_admin(company_id));

-- ---------------------------------------------------------------------------
-- Who can create projects (M02.06): all internal members, or Admins and chosen people.
-- Internal Leadership never can. Read from the workspace settings, enforced here.
-- ---------------------------------------------------------------------------
create or replace function public.can_create_project(target_company uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1 from public.company_members m join public.companies c on c.id = m.company_id
        where m.company_id = target_company and m.user_id = (select auth.uid()) and m.status = 'active' and c.deleted_at is null
          and m.role::text <> 'leadership'
          and (m.role = 'admin'
               or coalesce(c.settings #>> '{projects,whoCanCreate}', 'all') = 'all'
               or (c.settings #> '{projects,creators}') ? m.user_id::text)
    );
$$;
revoke execute on function public.can_create_project(uuid) from public, anon;
grant execute on function public.can_create_project(uuid) to authenticated;

drop policy "projects: internal members create" on public.projects;
create policy "projects: allowed members create" on public.projects for insert to authenticated
    with check (created_by = (select auth.uid()) and public.can_create_project(company_id));

-- ---------------------------------------------------------------------------
-- AI usage this month by feature (M02.05): top features by credits, for Admins.
-- ---------------------------------------------------------------------------
create or replace function public.workspace_ai_features(target_company uuid)
returns table (feature text, credits numeric, runs integer)
language sql
stable
security definer
set search_path = ''
as $$
    select r.feature, coalesce(sum(r.credits) filter (where not r.complimentary), 0), count(*)::int
    from public.ai_runs r
    where public.is_company_admin(target_company) and r.company_id = target_company
      and r.created_at >= date_trunc('month', now())
    group by r.feature
    order by 2 desc, 3 desc
    limit 3;
$$;
revoke execute on function public.workspace_ai_features(uuid) from public, anon;
grant execute on function public.workspace_ai_features(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Storage: logos are public (they appear in emails and the client portal); exports are private.
-- Files live under <company_id>/...
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('workspace-logos', 'workspace-logos', true, 2097152, array['image/png', 'image/jpeg', 'image/svg+xml'])
on conflict (id) do nothing;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('workspace-exports', 'workspace-exports', false, 524288000, array['application/zip'])
on conflict (id) do nothing;

create policy "workspace-logos: admins upload" on storage.objects for insert to authenticated
    with check (bucket_id = 'workspace-logos' and public.is_company_admin(((storage.foldername(name))[1])::uuid));
create policy "workspace-logos: admins replace" on storage.objects for update to authenticated
    using (bucket_id = 'workspace-logos' and public.is_company_admin(((storage.foldername(name))[1])::uuid));
create policy "workspace-logos: admins remove" on storage.objects for delete to authenticated
    using (bucket_id = 'workspace-logos' and public.is_company_admin(((storage.foldername(name))[1])::uuid));

create policy "workspace-exports: admins read" on storage.objects for select to authenticated
    using (bucket_id = 'workspace-exports' and public.is_company_admin(((storage.foldername(name))[1])::uuid));
create policy "workspace-exports: admins create" on storage.objects for insert to authenticated
    with check (bucket_id = 'workspace-exports' and public.is_company_admin(((storage.foldername(name))[1])::uuid));
