-- The latest file of a client visible document, for the portal's download link (M14.04, M14.06) and the PM's preview.
create or replace function public.portal_document_file(p_document uuid, p_as uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    d public.documents;
begin
    select * into d from public.documents where id = p_document and visibility = 'client' and deleted_at is null;
    if d.id is null or public.portal_viewer(d.project_id, p_as) is null then return null; end if;
    return (select jsonb_build_object('path', v.storage_path, 'fileName', v.file_name) from public.project_documents v
            where v.document_id = d.id order by v.version desc limit 1);
end;
$$;
revoke execute on function public.portal_document_file(uuid, uuid) from public, anon;
grant execute on function public.portal_document_file(uuid, uuid) to authenticated;
