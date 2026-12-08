-- Spec B M05.10: a deleted project is removed for good after 30 days, with its stored files.
-- The function now returns the file paths, gathered before the rows (and their documents) are deleted.

drop function if exists public.purge_deleted_projects();

create function public.purge_deleted_projects()
returns table (storage_path text)
language plpgsql
security definer
set search_path = ''
as $$
declare
    gone uuid[];
begin
    select coalesce(array_agg(p.id), '{}') into gone
    from public.projects p where p.deleted_at is not null and p.deleted_at < now() - interval '30 days';
    if cardinality(gone) = 0 then
        return;
    end if;
    return query select distinct d.storage_path from public.project_documents d where d.project_id = any (gone) and d.storage_path is not null;
    delete from public.projects p where p.id = any (gone);
end;
$$;
revoke execute on function public.purge_deleted_projects() from public, anon, authenticated;
