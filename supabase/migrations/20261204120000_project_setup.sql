-- W02 TF01: project setup details, client contacts, project documents and their storage.

alter table public.projects
    add column scope_summary text,
    add column deliverables jsonb not null default '[]'::jsonb,
    add column budget text,
    add column source text not null default 'manual' check (source in ('manual', 'documents'));

-- Client contacts (a client project may be created without them; that is an outstanding setup item)
create table public.project_contacts (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    name text not null check (char_length(trim(name)) between 1 and 120),
    email text,
    role text,
    created_at timestamptz not null default now()
);
create index project_contacts_project_idx on public.project_contacts (project_id);

-- Documents (SOW, PRD...). Files live in the private "project-documents" bucket under <company_id>/...
create table public.project_documents (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    file_name text not null,
    storage_path text not null unique,
    mime_type text,
    size_bytes bigint,
    uploaded_by uuid not null references auth.users (id),
    created_at timestamptz not null default now()
);
create index project_documents_project_idx on public.project_documents (project_id);

alter table public.project_contacts enable row level security;
alter table public.project_documents enable row level security;

create policy "project_contacts: members read" on public.project_contacts for select to authenticated using (public.is_company_member(company_id));
create policy "project_contacts: members add" on public.project_contacts for insert to authenticated with check (public.is_company_member(company_id));
create policy "project_contacts: members change" on public.project_contacts for update to authenticated using (public.is_company_member(company_id)) with check (public.is_company_member(company_id));
create policy "project_contacts: members remove" on public.project_contacts for delete to authenticated using (public.is_company_member(company_id));

create policy "project_documents: members read" on public.project_documents for select to authenticated using (public.is_company_member(company_id));
create policy "project_documents: members add" on public.project_documents for insert to authenticated with check (public.is_company_member(company_id) and uploaded_by = (select auth.uid()));
create policy "project_documents: members remove" on public.project_documents for delete to authenticated using (public.is_company_member(company_id));

-- Keep company_id on child rows consistent with the parent project.
create or replace function public.check_project_company()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    if not exists (select 1 from public.projects p where p.id = new.project_id and p.company_id = new.company_id) then
        raise exception 'project does not belong to company' using errcode = '23514';
    end if;
    return new;
end;
$$;
create trigger project_contacts_company before insert or update on public.project_contacts for each row execute function public.check_project_company();
create trigger project_documents_company before insert or update on public.project_documents for each row execute function public.check_project_company();
revoke execute on function public.check_project_company() from public, anon, authenticated;

-- Storage bucket: private, 20 MB per file, document types only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
    'project-documents',
    'project-documents',
    false,
    20971520,
    array[
        'application/pdf',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/msword',
        'text/plain',
        'text/markdown'
    ]
)
on conflict (id) do nothing;

-- Files are stored under <company_id>/... and only members of that company can touch them.
create policy "project-documents: members read" on storage.objects for select to authenticated
    using (bucket_id = 'project-documents' and public.is_company_member(((storage.foldername(name))[1])::uuid));
create policy "project-documents: members upload" on storage.objects for insert to authenticated
    with check (bucket_id = 'project-documents' and public.is_company_member(((storage.foldername(name))[1])::uuid));
create policy "project-documents: members delete" on storage.objects for delete to authenticated
    using (bucket_id = 'project-documents' and public.is_company_member(((storage.foldername(name))[1])::uuid));
