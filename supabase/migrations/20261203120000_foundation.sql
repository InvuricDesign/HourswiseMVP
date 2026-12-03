-- Hourswise foundation schema: profiles, companies, company members, projects.
-- Every table has row level security. A user only ever sees data of companies they belong to.

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------
create type public.company_role as enum ('admin', 'member');
create type public.project_kind as enum ('client', 'internal');
create type public.project_status as enum ('setup', 'planning', 'active', 'on_hold', 'closed');

-- ---------------------------------------------------------------------------
-- Profiles (one per auth user)
-- ---------------------------------------------------------------------------
create table public.profiles (
    id uuid primary key references auth.users (id) on delete cascade,
    email text not null,
    full_name text,
    job_title text,
    avatar_url text,
    timezone text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Companies (workspaces)
-- ---------------------------------------------------------------------------
create table public.companies (
    id uuid primary key default gen_random_uuid(),
    name text not null check (char_length(trim(name)) between 2 and 120),
    normalized_name text generated always as (lower(regexp_replace(trim(name), '\s+', ' ', 'g'))) stored,
    website text,
    email_domain text,
    industry text,
    size_band text,
    country text,
    timezone text,
    settings jsonb not null default '{}'::jsonb,
    created_by uuid not null references auth.users (id),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index companies_normalized_name_idx on public.companies (normalized_name);
create index companies_email_domain_idx on public.companies (email_domain);

create table public.company_members (
    company_id uuid not null references public.companies (id) on delete cascade,
    user_id uuid not null references auth.users (id) on delete cascade,
    role public.company_role not null default 'member',
    created_at timestamptz not null default now(),
    primary key (company_id, user_id)
);

create index company_members_user_idx on public.company_members (user_id);

-- ---------------------------------------------------------------------------
-- Projects
-- ---------------------------------------------------------------------------
create table public.projects (
    id uuid primary key default gen_random_uuid(),
    company_id uuid not null references public.companies (id) on delete cascade,
    name text not null check (char_length(trim(name)) between 2 and 160),
    kind public.project_kind not null default 'client',
    status public.project_status not null default 'setup',
    description text,
    client_name text,
    start_date date,
    end_date date,
    timezone text,
    created_by uuid not null references auth.users (id),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    check (end_date is null or start_date is null or end_date >= start_date)
);

create index projects_company_idx on public.projects (company_id);

-- ---------------------------------------------------------------------------
-- Helpers (security definer so policies can check membership without recursion)
-- ---------------------------------------------------------------------------
create or replace function public.is_company_member(target_company uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1 from public.company_members m
        where m.company_id = target_company and m.user_id = (select auth.uid())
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
        where m.company_id = target_company and m.user_id = (select auth.uid()) and m.role = 'admin'
    );
$$;

create or replace function public.shares_company_with(other_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1
        from public.company_members a
        join public.company_members b on a.company_id = b.company_id
        where a.user_id = (select auth.uid()) and b.user_id = other_user
    );
$$;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    new.updated_at = now();
    return new;
end;
$$;

create trigger profiles_updated_at before update on public.profiles for each row execute function public.set_updated_at();
create trigger companies_updated_at before update on public.companies for each row execute function public.set_updated_at();
create trigger projects_updated_at before update on public.projects for each row execute function public.set_updated_at();

-- New auth user -> profile row
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    insert into public.profiles (id, email, full_name)
    values (new.id, new.email, nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''));
    return new;
end;
$$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- Create a company and make the caller its admin, in one transaction.
create or replace function public.create_company(
    p_name text,
    p_website text default null,
    p_email_domain text default null,
    p_industry text default null,
    p_size_band text default null,
    p_country text default null,
    p_timezone text default null,
    p_settings jsonb default '{}'::jsonb
)
returns public.companies
language plpgsql
security definer
set search_path = ''
as $$
declare
    uid uuid := (select auth.uid());
    created public.companies;
begin
    if uid is null then
        raise exception 'not_authenticated' using errcode = '28000';
    end if;

    insert into public.companies (name, website, email_domain, industry, size_band, country, timezone, settings, created_by)
    values (trim(p_name), p_website, lower(p_email_domain), p_industry, p_size_band, p_country, p_timezone, coalesce(p_settings, '{}'::jsonb), uid)
    returning * into created;

    insert into public.company_members (company_id, user_id, role) values (created.id, uid, 'admin');

    return created;
end;
$$;

-- Duplicate check before creating a workspace. Returns only names, never data.
create or replace function public.find_possible_duplicate_companies(p_name text, p_email_domain text default null)
returns table (company_name text, match_reason text)
language sql
stable
security definer
set search_path = ''
as $$
    select c.name,
           case when c.normalized_name = lower(regexp_replace(trim(p_name), '\s+', ' ', 'g')) then 'same_name' else 'same_email_domain' end
    from public.companies c
    where c.normalized_name = lower(regexp_replace(trim(p_name), '\s+', ' ', 'g'))
       or (p_email_domain is not null and c.email_domain = lower(p_email_domain))
    limit 5;
$$;

revoke execute on function public.create_company from anon;
revoke execute on function public.find_possible_duplicate_companies from anon;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.companies enable row level security;
alter table public.company_members enable row level security;
alter table public.projects enable row level security;

create policy "profiles: read own or teammates" on public.profiles
    for select to authenticated
    using (id = (select auth.uid()) or public.shares_company_with(id));

create policy "profiles: update own" on public.profiles
    for update to authenticated
    using (id = (select auth.uid()))
    with check (id = (select auth.uid()));

create policy "companies: members read" on public.companies
    for select to authenticated
    using (public.is_company_member(id));

create policy "companies: admins update" on public.companies
    for update to authenticated
    using (public.is_company_admin(id))
    with check (public.is_company_admin(id));

create policy "company_members: members read" on public.company_members
    for select to authenticated
    using (public.is_company_member(company_id));

create policy "company_members: admins add" on public.company_members
    for insert to authenticated
    with check (public.is_company_admin(company_id));

create policy "company_members: admins change" on public.company_members
    for update to authenticated
    using (public.is_company_admin(company_id))
    with check (public.is_company_admin(company_id));

create policy "company_members: admins remove" on public.company_members
    for delete to authenticated
    using (public.is_company_admin(company_id));

create policy "projects: members read" on public.projects
    for select to authenticated
    using (public.is_company_member(company_id));

create policy "projects: members create" on public.projects
    for insert to authenticated
    with check (public.is_company_member(company_id) and created_by = (select auth.uid()));

create policy "projects: members update" on public.projects
    for update to authenticated
    using (public.is_company_member(company_id))
    with check (public.is_company_member(company_id));
