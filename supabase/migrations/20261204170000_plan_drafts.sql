-- An AI drafted plan waiting for the PM to keep or discard it (W02 TF02, AI is assistive).
-- While a row exists the plan on screen is a draft: "previous" holds the plan it replaced,
-- so Discard can bring it back. Keep deletes the row.
create table public.plan_drafts (
    project_id uuid primary key references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    previous jsonb not null,
    assumptions jsonb not null default '[]'::jsonb,
    created_by uuid not null references auth.users (id),
    created_at timestamptz not null default now()
);

create trigger plan_drafts_company before insert or update on public.plan_drafts for each row execute function public.check_project_company();

alter table public.plan_drafts enable row level security;

create policy "plan_drafts: members read" on public.plan_drafts for select to authenticated using (public.is_company_member(company_id));
create policy "plan_drafts: members add" on public.plan_drafts for insert to authenticated with check (public.is_company_member(company_id) and created_by = (select auth.uid()));
create policy "plan_drafts: members change" on public.plan_drafts for update to authenticated using (public.is_company_member(company_id)) with check (public.is_company_member(company_id));
create policy "plan_drafts: members remove" on public.plan_drafts for delete to authenticated using (public.is_company_member(company_id));
