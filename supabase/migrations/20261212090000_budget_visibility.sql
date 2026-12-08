-- Budget visibility (Ankit, 8 Dec 2026): who sees a project's budget is a setting. Workspace default in
-- companies.settings governance.budgetVisibility ('admins' default, 'pms', 'team'); projects.budget_visibility overrides it.
-- Admins and Internal Leadership always see budgets; client users never do.
--
-- Budgets live only in budget tables, protected by can_see_budget, so the database never hands them to
-- anyone else: project_budgets (the amount), reading_budgets (what AI read about money in a document),
-- comparison_budgets (money differences between versions). Money gaps and the budget summary correction are hidden the same way.
-- A document can be "restricted": only the people who see the budget see it, its file included.

-- ---------------------------------------------------------------------------
-- 1. The rule
-- ---------------------------------------------------------------------------

alter table public.projects
    add column budget_visibility text check (budget_visibility is null or budget_visibility in ('admins', 'pms', 'team'));

create or replace function public.company_budget_rule(p_company uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
    select case when c.settings -> 'governance' ->> 'budgetVisibility' in ('admins', 'pms', 'team')
                then c.settings -> 'governance' ->> 'budgetVisibility' else 'admins' end
    from public.companies c where c.id = p_company;
$$;

create or replace function public.can_see_budget(p_project uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1
        from public.projects p
        join public.company_members m on m.company_id = p.company_id and m.user_id = (select auth.uid()) and m.status = 'active'
        where p.id = p_project
          and p.deleted_at is null
          and (
              m.role in ('admin', 'leadership')
              or (coalesce(p.budget_visibility, public.company_budget_rule(p.company_id)) = 'pms'
                  and exists (select 1 from public.project_members pm where pm.project_id = p.id and pm.user_id = m.user_id and pm.role = 'pm'))
              or (coalesce(p.budget_visibility, public.company_budget_rule(p.company_id)) = 'team'
                  and exists (select 1 from public.project_members pm where pm.project_id = p.id and pm.user_id = m.user_id and pm.role in ('pm', 'member')))
          )
    );
$$;

-- Before a project exists (the setup draft): its author becomes its PM, so 'pms' and 'team' let them see it.
create or replace function public.can_see_draft_budget(p_company uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1 from public.company_members m
        where m.company_id = p_company and m.user_id = (select auth.uid()) and m.status = 'active'
          and (m.role in ('admin', 'leadership') or public.company_budget_rule(p_company) in ('pms', 'team'))
    );
$$;

-- The project's PMs and Admins who see the budget choose the project's rule (null follows the workspace).
create or replace function public.set_budget_visibility(p_project uuid, p_rule text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
    if not public.can_manage_project(p_project) then return jsonb_build_object('ok', false, 'reason', 'not_pm'); end if;
    -- Only someone who already sees the budget may change who sees it, so a PM can't widen it to themselves.
    if not public.can_see_budget(p_project) then return jsonb_build_object('ok', false, 'reason', 'not_budget_holder'); end if;
    if p_rule is not null and p_rule not in ('admins', 'pms', 'team') then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
    update public.projects set budget_visibility = p_rule where id = p_project;
    return jsonb_build_object('ok', true);
end;
$$;

-- A money words check shared by gaps and readings (kept in one place).
create or replace function public.mentions_money(t text)
returns boolean
language sql
immutable
set search_path = ''
as $$
    select coalesce(t, '') ~* '(budget|\mfees?\M|pric(e|es|ing)|\mcosts?\M|payment|invoic|rate card|retainer|\$|€|£|₹|\m(usd|eur|gbp|inr|aud|cad|sgd|nzd)\M)';
$$;

-- ---------------------------------------------------------------------------
-- 2. The project's budget
-- ---------------------------------------------------------------------------

create table public.project_budgets (
    project_id uuid primary key references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    amount numeric(14, 2) check (amount is null or amount >= 0),
    currency text check (currency is null or currency ~ '^[A-Z]{3}$'),
    note text check (note is null or char_length(note) <= 200),
    updated_by uuid references auth.users (id) on delete set null,
    updated_at timestamptz not null default now()
);
create trigger project_budgets_company before insert or update on public.project_budgets for each row execute function public.check_project_company();
alter table public.project_budgets enable row level security;
create policy "project_budgets: budget holders read" on public.project_budgets for select to authenticated
    using (public.can_see_budget(project_id));
create policy "project_budgets: budget holders who manage write" on public.project_budgets for insert to authenticated
    with check (public.can_see_budget(project_id) and public.can_manage_project(project_id));
create policy "project_budgets: budget holders who manage change" on public.project_budgets for update to authenticated
    using (public.can_see_budget(project_id) and public.can_manage_project(project_id))
    with check (public.can_see_budget(project_id) and public.can_manage_project(project_id));
create policy "project_budgets: budget holders who manage clear" on public.project_budgets for delete to authenticated
    using (public.can_see_budget(project_id) and public.can_manage_project(project_id));

insert into public.project_budgets (project_id, company_id, amount, currency, note)
select id, company_id, budget_amount, budget_currency, left(budget, 200) from public.projects
where budget_amount is not null or budget is not null
on conflict (project_id) do nothing;
-- The old columns no longer hold the budget (readable by everyone on the project); they stay empty.
update public.projects set budget_amount = null, budget_currency = null, budget = null
where budget_amount is not null or budget_currency is not null or budget is not null;
alter table public.projects add constraint projects_budget_moved check (budget_amount is null and budget_currency is null and budget is null);

-- ---------------------------------------------------------------------------
-- 3. What AI read about money in a document
-- ---------------------------------------------------------------------------

create table public.reading_budgets (
    reading_id uuid primary key references public.document_readings (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    budgets jsonb not null default '[]'::jsonb check (jsonb_typeof(budgets) = 'array'),
    gaps jsonb not null default '[]'::jsonb check (jsonb_typeof(gaps) = 'array'),
    created_at timestamptz not null default now()
);
alter table public.reading_budgets enable row level security;
create policy "reading_budgets: budget holders read" on public.reading_budgets for select to authenticated
    using (exists (
        select 1 from public.document_readings r where r.id = reading_id
          and ((r.project_id is not null and public.can_see_budget(r.project_id))
               or (r.project_id is null and r.read_by = (select auth.uid()) and public.can_see_draft_budget(r.company_id)))
    ));
-- The reader writes it with the reading, even when they can't see it afterwards.
create policy "reading_budgets: reader add" on public.reading_budgets for insert to authenticated
    with check (exists (select 1 from public.document_readings r where r.id = reading_id and r.read_by = (select auth.uid()) and r.company_id = reading_budgets.company_id));

insert into public.reading_budgets (reading_id, company_id, budgets, gaps)
select r.id, r.company_id,
       coalesce(r.reading -> 'budgets', '[]'::jsonb),
       coalesce((select jsonb_agg(g) from jsonb_array_elements(coalesce(r.reading -> 'gaps', '[]'::jsonb)) g where public.mentions_money(g ->> 'text')), '[]'::jsonb)
from public.document_readings r
where jsonb_array_length(coalesce(r.reading -> 'budgets', '[]'::jsonb)) > 0
   or exists (select 1 from jsonb_array_elements(coalesce(r.reading -> 'gaps', '[]'::jsonb)) g where public.mentions_money(g ->> 'text'));

update public.document_readings r
set reading = jsonb_set(
        jsonb_set(r.reading, '{budgets}', '[]'::jsonb),
        '{gaps}',
        coalesce((select jsonb_agg(g) from jsonb_array_elements(coalesce(r.reading -> 'gaps', '[]'::jsonb)) g where not public.mentions_money(g ->> 'text')), '[]'::jsonb))
where r.reading ? 'budgets' or r.reading ? 'gaps';

-- A reading may never carry a budget again: it lives in reading_budgets.
alter table public.document_readings add constraint document_readings_no_budget
    check (jsonb_array_length(coalesce(reading -> 'budgets', '[]'::jsonb)) = 0);

-- A budget read from the project's documents is kept as the project's budget when there is exactly one amount and none is set yet,
-- so a PM who can't see budgets still leaves it in the system (the COO sees it).
create or replace function public.adopt_reading_budget(p_project uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
    amounts jsonb;
begin
    if not public.can_manage_project(p_project) then return false; end if;
    if exists (select 1 from public.project_budgets b where b.project_id = p_project) then return false; end if;
    select jsonb_agg(distinct jsonb_build_object('amount', (e ->> 'amount')::numeric, 'currency', upper(e ->> 'currency'))) into amounts
    from public.document_readings r
    join public.reading_budgets rb on rb.reading_id = r.id
    cross join jsonb_array_elements(rb.budgets) e
    where r.project_id = p_project and r.outcome = 'read' and e ->> 'amount' ~ '^[0-9]+(\.[0-9]+)?$';
    if amounts is null or jsonb_array_length(amounts) <> 1 then return false; end if;
    insert into public.project_budgets (project_id, company_id, amount, currency)
    select p.id, p.company_id, (amounts -> 0 ->> 'amount')::numeric,
           case when amounts -> 0 ->> 'currency' ~ '^[A-Z]{3}$' then amounts -> 0 ->> 'currency' end
    from public.projects p where p.id = p_project
    on conflict (project_id) do nothing;
    return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Money differences between versions, money gaps, the budget summary part
-- ---------------------------------------------------------------------------

create table public.comparison_budgets (
    from_version uuid not null references public.project_documents (id) on delete cascade,
    to_version uuid not null references public.project_documents (id) on delete cascade,
    project_id uuid not null references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    differences jsonb not null default '[]'::jsonb check (jsonb_typeof(differences) = 'array'),
    primary key (from_version, to_version)
);
create trigger comparison_budgets_company before insert or update on public.comparison_budgets for each row execute function public.check_project_company();
alter table public.comparison_budgets enable row level security;
create policy "comparison_budgets: budget holders read" on public.comparison_budgets for select to authenticated
    using (public.can_see_budget(project_id));
create policy "comparison_budgets: team add" on public.comparison_budgets for insert to authenticated
    with check (public.can_work_on_project(project_id));

insert into public.comparison_budgets (from_version, to_version, project_id, company_id, differences)
select c.from_version, c.to_version, c.project_id, c.company_id,
       (select jsonb_agg(d) from jsonb_array_elements(c.result -> 'differences') d where d ->> 'area' = 'budget')
from public.document_comparisons c
where exists (select 1 from jsonb_array_elements(coalesce(c.result -> 'differences', '[]'::jsonb)) d where d ->> 'area' = 'budget')
on conflict do nothing;
update public.document_comparisons c
set result = jsonb_set(c.result, '{differences}',
        coalesce((select jsonb_agg(d) from jsonb_array_elements(c.result -> 'differences') d where d ->> 'area' <> 'budget'), '[]'::jsonb))
where exists (select 1 from jsonb_array_elements(coalesce(c.result -> 'differences', '[]'::jsonb)) d where d ->> 'area' = 'budget');

alter table public.project_gaps add column about_budget boolean not null default false;
create or replace function public.mark_budget_gap()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    new.about_budget := new.about_budget or new.resolved_field = 'budget' or public.mentions_money(new.text) or public.mentions_money(new.answer) or public.mentions_money(new.client_answer);
    return new;
end;
$$;
create trigger project_gaps_budget before insert or update on public.project_gaps for each row execute function public.mark_budget_gap();
update public.project_gaps set about_budget = true
where resolved_field = 'budget' or public.mentions_money(text) or public.mentions_money(answer) or public.mentions_money(client_answer);

drop policy if exists "project_gaps: internal read" on public.project_gaps;
create policy "project_gaps: internal read" on public.project_gaps for select to authenticated
    using (public.is_company_member(company_id) and public.can_view_project(project_id) and (not about_budget or public.can_see_budget(project_id)));
drop policy if exists "project_gaps: team change" on public.project_gaps;
create policy "project_gaps: team change" on public.project_gaps for update to authenticated
    using (public.can_work_on_project(project_id) and (not about_budget or public.can_see_budget(project_id)))
    with check (public.can_work_on_project(project_id) and (not about_budget or public.can_see_budget(project_id)));

drop policy if exists "summary_corrections: internal read" on public.summary_corrections;
create policy "summary_corrections: internal read" on public.summary_corrections for select to authenticated
    using (public.is_company_member(company_id) and public.can_view_project(project_id) and (part <> 'budget' or public.can_see_budget(project_id)));
drop policy if exists "summary_corrections: pms write" on public.summary_corrections;
create policy "summary_corrections: pms write" on public.summary_corrections for all to authenticated
    using (public.can_manage_project(project_id) and (part <> 'budget' or public.can_see_budget(project_id)))
    with check (public.can_manage_project(project_id) and (part <> 'budget' or public.can_see_budget(project_id)));

-- ---------------------------------------------------------------------------
-- 5. Restricted documents: only budget holders see them, their file included
-- ---------------------------------------------------------------------------

alter table public.documents drop constraint documents_visibility_check;
alter table public.documents add constraint documents_visibility_check check (visibility in ('internal', 'client', 'restricted'));

drop policy if exists "documents: internal read" on public.documents;
create policy "documents: internal read" on public.documents for select to authenticated
    using (public.is_company_member(company_id) and public.can_view_project(project_id) and (visibility <> 'restricted' or public.can_see_budget(project_id)));

-- Older read policy, wider than the internal one; the policies below replace it.
drop policy if exists "project_documents: read with project" on public.project_documents;
drop policy if exists "project_documents: internal read" on public.project_documents;
create policy "project_documents: internal read" on public.project_documents for select to authenticated
    using (public.is_company_member(company_id) and public.can_view_project(project_id)
           and (public.can_see_budget(project_id)
                or not exists (select 1 from public.documents d where d.id = project_documents.document_id and d.visibility = 'restricted')));

-- Files: a member reads a file only through a version row they can see, or a file they uploaded themselves (drafts, uploads in progress).
drop policy if exists "project-documents: members read" on storage.objects;
create policy "project-documents: members read" on storage.objects for select to authenticated
    using (bucket_id = 'project-documents'
           and public.is_company_member(((storage.foldername(name))[1])::uuid)
           and (owner_id = (select auth.uid())::text
                or exists (select 1 from public.project_documents d where d.storage_path = objects.name)));

-- What Hourswise read from a restricted document stays with the people who see that document.
drop policy if exists "document_readings: internal read" on public.document_readings;
create policy "document_readings: internal read" on public.document_readings for select to authenticated
    using (public.is_company_member(company_id)
           and ((project_id is not null and public.can_view_project(project_id)
                 and (document_id is null or exists (select 1 from public.project_documents d where d.id = document_readings.document_id)))
                or read_by = (select auth.uid())));

create or replace function public.set_document_visibility(p_document uuid, p_visibility text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    d public.documents;
begin
    select * into d from public.documents where id = p_document and deleted_at is null;
    if not found or not public.can_manage_project(d.project_id) then return jsonb_build_object('ok', false, 'reason', 'not_allowed'); end if;
    if p_visibility not in ('internal', 'client', 'restricted') then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
    -- Restricting, or opening up a restricted document, is for people who see the budget.
    if (p_visibility = 'restricted' or d.visibility = 'restricted') and not public.can_see_budget(d.project_id) then
        return jsonb_build_object('ok', false, 'reason', 'not_budget_holder');
    end if;
    -- A client never loses a file they gave (M06.03).
    if d.from_client and p_visibility <> 'client' then return jsonb_build_object('ok', false, 'reason', 'from_client'); end if;
    update public.documents set visibility = p_visibility where id = p_document;
    return jsonb_build_object('ok', true, 'project_id', d.project_id, 'company_id', d.company_id, 'before', d.visibility);
end;
$$;

revoke execute on function public.company_budget_rule(uuid) from public, anon;
revoke execute on function public.can_see_budget(uuid) from public, anon;
revoke execute on function public.can_see_draft_budget(uuid) from public, anon;
revoke execute on function public.set_budget_visibility(uuid, text) from public, anon;
revoke execute on function public.adopt_reading_budget(uuid) from public, anon;
revoke execute on function public.set_document_visibility(uuid, text) from public, anon;
grant execute on function public.can_see_budget(uuid) to authenticated;
grant execute on function public.can_see_draft_budget(uuid) to authenticated;
grant execute on function public.set_budget_visibility(uuid, text) to authenticated;
grant execute on function public.adopt_reading_budget(uuid) to authenticated;
grant execute on function public.set_document_visibility(uuid, text) to authenticated;
