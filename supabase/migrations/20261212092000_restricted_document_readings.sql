-- Ankit, 8 Dec 2026: a restricted document (budget holders only) hides its file, never its substance. Everyone on the
-- project still gets what Hourswise read from it (scope, requirements, dates); money was already kept apart
-- (reading_budgets), so the fee stays hidden. This undoes the document check added to readings in 20261212090000.

drop policy if exists "document_readings: internal read" on public.document_readings;
create policy "document_readings: internal read" on public.document_readings for select to authenticated
    using (public.is_company_member(company_id)
           and ((project_id is not null and public.can_view_project(project_id)) or read_by = (select auth.uid())));

-- Restricted documents a person can't open, named so their reading can be used and credited ("Contract, restricted").
-- Only the title, type and current version id: never the file, its path or other versions. Empty for budget holders,
-- who see these documents in full.
create or replace function public.restricted_document_sources(p_project uuid)
returns table (document_id uuid, title text, doc_type text, version_id uuid, version_created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
    select d.id, d.title, d.doc_type, v.id, v.created_at
    from public.documents d
    join lateral (
        select pd.id, pd.created_at from public.project_documents pd where pd.document_id = d.id order by pd.version desc limit 1
    ) v on true
    where d.project_id = p_project and d.visibility = 'restricted' and d.deleted_at is null
      and public.is_company_member(d.company_id) and public.can_view_project(p_project) and not public.can_see_budget(p_project)
    order by d.created_at;
$$;
revoke execute on function public.restricted_document_sources(uuid) from public, anon;
grant execute on function public.restricted_document_sources(uuid) to authenticated;
