-- Spec D Part 4: insights (M15.05). Insights are calculated in code on every view, never stored. Only the AI
-- wording is kept, per project and per signature of the facts, so the same facts are never worded twice.

create table public.insight_wordings (
    project_id uuid not null references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    signature text not null check (char_length(signature) <= 200),
    wording jsonb not null check (jsonb_typeof(wording) = 'object'),
    created_at timestamptz not null default now(),
    primary key (project_id, signature)
);
create trigger insight_wordings_company before insert or update on public.insight_wordings for each row execute function public.check_project_company();
alter table public.insight_wordings enable row level security;
create policy "insight_wordings: viewers read" on public.insight_wordings for select to authenticated
    using (public.is_company_member(company_id) and public.can_view_project(project_id));
create policy "insight_wordings: viewers add" on public.insight_wordings for insert to authenticated
    with check (public.is_company_member(company_id) and public.can_view_project(project_id));

-- Check-ins on a project since a day: how many there were and how many were missed (Update health).
-- Project level only: no person is named.
create or replace function public.project_check_in_counts(p_project uuid, p_from date)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
    select case when public.can_view_project(p_project) and exists (select 1 from public.projects p where p.id = p_project and public.is_company_member(p.company_id)) then (
        select jsonb_build_object('total', count(*) filter (where c.status in ('submitted', 'missed')), 'missed', count(*) filter (where c.status = 'missed'))
        from public.check_in_projects x join public.check_ins c on c.id = x.check_in_id
        where x.project_id = p_project and c.day >= p_from
    ) else jsonb_build_object('total', 0, 'missed', 0) end;
$$;
revoke execute on function public.project_check_in_counts(uuid, date) from public, anon;
grant execute on function public.project_check_in_counts(uuid, date) to authenticated;
