-- W02 TF02: project planning. Plan items (phases, milestones, deliverables, tasks),
-- finish-to-start dependencies, and approved baselines.

create type public.plan_item_type as enum ('phase', 'milestone', 'deliverable', 'task');

create table public.plan_items (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    parent_id uuid references public.plan_items (id) on delete cascade,
    type public.plan_item_type not null,
    title text not null check (char_length(trim(title)) between 1 and 200),
    description text,
    owner_name text,
    source_requirement text,
    start_date date,
    end_date date,
    sort_order integer not null default 0,
    created_by_ai boolean not null default false,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    check (end_date is null or start_date is null or end_date >= start_date),
    check (type <> 'phase' or parent_id is null)
);
create index plan_items_project_idx on public.plan_items (project_id, sort_order);
create index plan_items_parent_idx on public.plan_items (parent_id);

create table public.plan_dependencies (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    predecessor_id uuid not null references public.plan_items (id) on delete cascade,
    successor_id uuid not null references public.plan_items (id) on delete cascade,
    created_at timestamptz not null default now(),
    unique (predecessor_id, successor_id),
    check (predecessor_id <> successor_id)
);
create index plan_dependencies_project_idx on public.plan_dependencies (project_id);

create table public.plan_baselines (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    version integer not null,
    snapshot jsonb not null,
    approved_by uuid not null references auth.users (id),
    approved_at timestamptz not null default now(),
    unique (project_id, version)
);

create trigger plan_items_updated_at before update on public.plan_items for each row execute function public.set_updated_at();
create trigger plan_items_company before insert or update on public.plan_items for each row execute function public.check_project_company();
create trigger plan_dependencies_company before insert or update on public.plan_dependencies for each row execute function public.check_project_company();
create trigger plan_baselines_company before insert or update on public.plan_baselines for each row execute function public.check_project_company();

alter table public.plan_items enable row level security;
alter table public.plan_dependencies enable row level security;
alter table public.plan_baselines enable row level security;

create policy "plan_items: members read" on public.plan_items for select to authenticated using (public.is_company_member(company_id));
create policy "plan_items: members add" on public.plan_items for insert to authenticated with check (public.is_company_member(company_id));
create policy "plan_items: members change" on public.plan_items for update to authenticated using (public.is_company_member(company_id)) with check (public.is_company_member(company_id));
create policy "plan_items: members remove" on public.plan_items for delete to authenticated using (public.is_company_member(company_id));

create policy "plan_dependencies: members read" on public.plan_dependencies for select to authenticated using (public.is_company_member(company_id));
create policy "plan_dependencies: members add" on public.plan_dependencies for insert to authenticated with check (public.is_company_member(company_id));
create policy "plan_dependencies: members remove" on public.plan_dependencies for delete to authenticated using (public.is_company_member(company_id));

-- Baselines are a permanent record: they can be added and read, never edited or deleted.
create policy "plan_baselines: members read" on public.plan_baselines for select to authenticated using (public.is_company_member(company_id));
create policy "plan_baselines: members add" on public.plan_baselines for insert to authenticated with check (public.is_company_member(company_id) and approved_by = (select auth.uid()));
