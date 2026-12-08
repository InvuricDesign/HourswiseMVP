-- Fix for 20261212090000: the restricted check on document versions read the documents table through its own
-- row level security, so someone who can't see a restricted document also couldn't see that it was restricted,
-- and its versions showed. The check now looks at the document directly.

create or replace function public.document_is_restricted(p_document uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (select 1 from public.documents d where d.id = p_document and d.visibility = 'restricted');
$$;
revoke execute on function public.document_is_restricted(uuid) from public, anon;
grant execute on function public.document_is_restricted(uuid) to authenticated;

drop policy if exists "project_documents: internal read" on public.project_documents;
create policy "project_documents: internal read" on public.project_documents for select to authenticated
    using (public.is_company_member(company_id) and public.can_view_project(project_id)
           and (not public.document_is_restricted(document_id) or public.can_see_budget(project_id)));
