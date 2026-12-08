-- Spec B, M06 Documents and Requirements: typed and versioned documents, client visibility, the project summary
-- (readings plus the PM's corrections), the Gap Checker, client questions and requirements.

-- ---------------------------------------------------------------------------
-- 1. Files (Product Definition 8.5): PDF, Word, Excel, PowerPoint, images, text, CSV, ZIP, up to 50 MB.
--    The plan's file_size_mb is checked by the app; the bucket holds the hard ceiling.
-- ---------------------------------------------------------------------------

update storage.buckets
set file_size_limit = 52428800,
    allowed_mime_types = array[
        'application/pdf',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/msword',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.ms-excel',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'application/vnd.ms-powerpoint',
        'image/png',
        'image/jpeg',
        'image/gif',
        'image/webp',
        'text/plain',
        'text/markdown',
        'text/csv',
        'application/zip'
    ]
where id = 'project-documents';

-- ---------------------------------------------------------------------------
-- 2. Documents and their versions. A document holds the type and visibility for all its versions (M06.03);
--    project_documents rows are its versions. Restore makes an older file current again as a new version,
--    so a file can sit under two versions: storage paths are no longer unique.
-- ---------------------------------------------------------------------------

create table public.documents (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    title text not null check (char_length(trim(title)) between 1 and 255),
    doc_type text not null default 'other' check (doc_type in ('sow', 'prd', 'proposal', 'contract', 'design', 'meeting_notes', 'other')),
    visibility text not null default 'internal' check (visibility in ('internal', 'client')),
    -- Uploaded by a client user through the portal (Spec D): always client visible.
    from_client boolean not null default false,
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    deleted_at timestamptz,
    deleted_by uuid references auth.users (id) on delete set null,
    check (not from_client or visibility = 'client')
);
create index documents_project_idx on public.documents (project_id) where deleted_at is null;
create trigger documents_updated_at before update on public.documents for each row execute function public.set_updated_at();
create trigger documents_company before insert or update on public.documents for each row execute function public.check_project_company();

alter table public.project_documents drop constraint if exists project_documents_storage_path_key;
alter table public.project_documents
    add column document_id uuid references public.documents (id) on delete cascade,
    add column version integer not null default 1 check (version >= 1),
    add column note text check (note is null or char_length(note) <= 300);

-- Every existing file becomes version 1 of its own document, typed from its name.
do $$
declare
    r record;
    doc uuid;
begin
    for r in select * from public.project_documents where document_id is null loop
        insert into public.documents (project_id, company_id, title, doc_type, created_by, created_at)
        values (r.project_id, r.company_id, r.file_name,
                case
                    when lower(r.file_name) ~ '(^|[^a-z])sow([^a-z]|$)|statement.of.work' then 'sow'
                    when lower(r.file_name) ~ '(^|[^a-z])prd([^a-z]|$)|requirement' then 'prd'
                    when lower(r.file_name) ~ 'proposal|quote|quotation|pitch' then 'proposal'
                    when lower(r.file_name) ~ 'contract|agreement' then 'contract'
                    when lower(r.file_name) ~ 'design|wireframe|mockup' then 'design'
                    when lower(r.file_name) ~ 'minutes|meeting|notes' then 'meeting_notes'
                    else 'other'
                end,
                r.uploaded_by, r.created_at)
        returning id into doc;
        update public.project_documents set document_id = doc, version = 1 where id = r.id;
    end loop;
end $$;

alter table public.project_documents alter column document_id set not null;
create unique index project_documents_version_idx on public.project_documents (document_id, version);

-- Who may upload: the project's own choice, else the workspace default (Spec A M02.06): PMs and Team Members, or PMs only.
alter table public.projects add column document_uploaders text check (document_uploaders is null or document_uploaders in ('pms_and_members', 'pms_only'));

create or replace function public.can_work_on_project(target_project uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    -- Internal people on the project (Admins included); Internal Leadership only reads.
    select exists (
        select 1 from public.projects p
        where p.id = target_project
          and public.is_company_member(p.company_id)
          and public.can_view_project(p.id)
          and coalesce(public.my_role_in(p.company_id), '') <> 'leadership'
    );
$$;

create or replace function public.can_upload_document(target_project uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select public.can_work_on_project(p.id)
       and (public.can_manage_project(p.id)
            or coalesce(p.document_uploaders, c.settings #>> '{projects,uploaders}', 'pms_and_members') = 'pms_and_members')
    from public.projects p join public.companies c on c.id = p.company_id
    where p.id = target_project;
$$;
revoke execute on function public.can_work_on_project(uuid) from public, anon;
revoke execute on function public.can_upload_document(uuid) from public, anon;
grant execute on function public.can_work_on_project(uuid) to authenticated;
grant execute on function public.can_upload_document(uuid) to authenticated;

alter table public.documents enable row level security;

-- Internal people on the project see every document; client users of the project see client visible ones (portal, Spec D).
create policy "documents: internal read" on public.documents for select to authenticated
    using (public.is_company_member(company_id) and public.can_view_project(project_id));
create policy "documents: client read shared" on public.documents for select to authenticated
    using (visibility = 'client' and deleted_at is null and not public.is_company_member(company_id) and public.can_view_project(project_id));
create policy "documents: uploaders add" on public.documents for insert to authenticated
    with check (created_by = (select auth.uid()) and public.can_upload_document(project_id) and not from_client);
-- Type, title, visibility and delete go through the functions below, which check who may do what.

drop policy if exists "project_documents: members read" on public.project_documents;
drop policy if exists "project_documents: members add" on public.project_documents;
drop policy if exists "project_documents: members remove" on public.project_documents;
create policy "project_documents: internal read" on public.project_documents for select to authenticated
    using (public.is_company_member(company_id) and public.can_view_project(project_id));
create policy "project_documents: client read shared" on public.project_documents for select to authenticated
    using (not public.is_company_member(company_id)
           and exists (select 1 from public.documents d where d.id = project_documents.document_id and d.visibility = 'client' and d.deleted_at is null)
           and public.can_view_project(project_id));
create policy "project_documents: uploaders add" on public.project_documents for insert to authenticated
    with check (uploaded_by = (select auth.uid()) and public.can_upload_document(project_id)
                and exists (select 1 from public.documents d where d.id = project_documents.document_id and d.project_id = project_documents.project_id and d.deleted_at is null));

-- Readings follow the same rule as before; they now also name the version they read.
alter table public.document_readings add column reason text;

-- ---------------------------------------------------------------------------
-- 3. Changing documents: one function per action, answering { ok, reason } (M06.01 to M06.03)
-- ---------------------------------------------------------------------------

create or replace function public.set_document_details(p_document uuid, p_title text, p_type text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    d public.documents;
begin
    select * into d from public.documents where id = p_document and deleted_at is null;
    if not found or not public.can_work_on_project(d.project_id) then return jsonb_build_object('ok', false, 'reason', 'not_allowed'); end if;
    -- The uploader or a PM of the project.
    if d.created_by is distinct from (select auth.uid()) and not public.can_manage_project(d.project_id) then
        return jsonb_build_object('ok', false, 'reason', 'not_yours');
    end if;
    if p_type is not null and p_type not in ('sow', 'prd', 'proposal', 'contract', 'design', 'meeting_notes', 'other') then
        return jsonb_build_object('ok', false, 'reason', 'invalid');
    end if;
    update public.documents set
        title = coalesce(nullif(trim(p_title), ''), title),
        doc_type = coalesce(p_type, doc_type)
    where id = p_document;
    return jsonb_build_object('ok', true, 'project_id', d.project_id, 'company_id', d.company_id, 'before', jsonb_build_object('title', d.title, 'doc_type', d.doc_type));
end;
$$;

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
    if p_visibility not in ('internal', 'client') then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
    -- A client never loses a file they gave (M06.03).
    if d.from_client and p_visibility = 'internal' then return jsonb_build_object('ok', false, 'reason', 'from_client'); end if;
    update public.documents set visibility = p_visibility where id = p_document;
    return jsonb_build_object('ok', true, 'project_id', d.project_id, 'company_id', d.company_id, 'before', d.visibility);
end;
$$;

-- Team Members delete only what they uploaded; PMs and Admins delete any. Deleted documents can be restored for 30 days.
create or replace function public.delete_document(p_document uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    d public.documents;
begin
    select * into d from public.documents where id = p_document and deleted_at is null;
    if not found or not public.can_work_on_project(d.project_id) then return jsonb_build_object('ok', false, 'reason', 'not_allowed'); end if;
    if d.created_by is distinct from (select auth.uid()) and not public.can_manage_project(d.project_id) then
        return jsonb_build_object('ok', false, 'reason', 'not_yours');
    end if;
    update public.documents set deleted_at = now(), deleted_by = (select auth.uid()) where id = p_document;
    return jsonb_build_object('ok', true, 'project_id', d.project_id, 'company_id', d.company_id);
end;
$$;

create or replace function public.restore_document(p_document uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    d public.documents;
begin
    select * into d from public.documents where id = p_document and deleted_at is not null;
    if not found or not public.can_manage_project(d.project_id) then return jsonb_build_object('ok', false, 'reason', 'not_allowed'); end if;
    if d.deleted_at < now() - interval '30 days' then return jsonb_build_object('ok', false, 'reason', 'too_late'); end if;
    update public.documents set deleted_at = null, deleted_by = null where id = p_document;
    return jsonb_build_object('ok', true, 'project_id', d.project_id, 'company_id', d.company_id);
end;
$$;

-- Removed for good after 30 days, by the jobs runner; returns the storage paths so the files go too.
create or replace function public.purge_deleted_documents()
returns table (storage_path text)
language sql
security definer
set search_path = ''
as $$
    with gone as (
        delete from public.documents d where d.deleted_at < now() - interval '30 days' returning d.id
    )
    select v.storage_path from public.project_documents v where v.document_id in (select id from gone)
      and not exists (select 1 from public.project_documents o where o.storage_path = v.storage_path and o.document_id not in (select id from gone));
$$;

revoke execute on function public.set_document_details(uuid, text, text) from public, anon;
revoke execute on function public.set_document_visibility(uuid, text) from public, anon;
revoke execute on function public.delete_document(uuid) from public, anon;
revoke execute on function public.restore_document(uuid) from public, anon;
revoke execute on function public.purge_deleted_documents() from public, anon, authenticated;
grant execute on function public.set_document_details(uuid, text, text) to authenticated;
grant execute on function public.set_document_visibility(uuid, text) to authenticated;
grant execute on function public.delete_document(uuid) to authenticated;
grant execute on function public.restore_document(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. The project summary: readings plus the PM's corrections (M06.04). A corrected part keeps what AI said
--    at the time, so Read again can tell whether the new text contradicts the correction.
-- ---------------------------------------------------------------------------

create table public.summary_corrections (
    project_id uuid not null references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    part text not null check (part in ('scope', 'deliverables', 'milestones', 'dates', 'budget', 'people', 'assumptions', 'exclusions')),
    value jsonb not null,
    ai_value jsonb,
    corrected_by uuid references auth.users (id) on delete set null,
    corrected_at timestamptz not null default now(),
    primary key (project_id, part)
);
create trigger summary_corrections_company before insert or update on public.summary_corrections for each row execute function public.check_project_company();
alter table public.summary_corrections enable row level security;
create policy "summary_corrections: internal read" on public.summary_corrections for select to authenticated
    using (public.is_company_member(company_id) and public.can_view_project(project_id));
create policy "summary_corrections: pms write" on public.summary_corrections for all to authenticated
    using (public.can_manage_project(project_id)) with check (public.can_manage_project(project_id));

-- ---------------------------------------------------------------------------
-- 5. Gaps (M06.05) and client questions (M06.06)
-- ---------------------------------------------------------------------------

create table public.project_gaps (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    gap_type text not null check (gap_type in ('missing', 'unclear', 'conflicting', 'assumption')),
    text text not null check (char_length(trim(text)) between 1 and 600),
    sources jsonb not null default '[]'::jsonb,
    importance text not null default 'important' check (importance in ('blocks_start', 'important', 'minor')),
    -- AI gaps start Suggested until the PM keeps or dismisses them.
    status text not null default 'open' check (status in ('suggested', 'open', 'resolved', 'dismissed')),
    origin text not null default 'manual' check (origin in ('ai', 'manual')),
    reading_id uuid references public.document_readings (id) on delete set null,
    question text check (question is null or char_length(question) <= 1000),
    asked_at timestamptz,
    asked_how text check (asked_how is null or asked_how in ('copied', 'client_action')),
    client_answer text,
    answer text check (answer is null or char_length(answer) <= 2000),
    resolved_field text check (resolved_field is null or resolved_field in ('start_date', 'end_date', 'budget', 'requirement')),
    requirement_id uuid,
    dismiss_reason text check (dismiss_reason is null or char_length(dismiss_reason) <= 500),
    created_by uuid references auth.users (id) on delete set null,
    resolved_by uuid references auth.users (id) on delete set null,
    resolved_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    check (status <> 'dismissed' or dismiss_reason is not null),
    check (status <> 'resolved' or answer is not null)
);
create index project_gaps_project_idx on public.project_gaps (project_id, status);
create trigger project_gaps_updated_at before update on public.project_gaps for each row execute function public.set_updated_at();
create trigger project_gaps_company before insert or update on public.project_gaps for each row execute function public.check_project_company();
alter table public.project_gaps enable row level security;
create policy "project_gaps: internal read" on public.project_gaps for select to authenticated
    using (public.is_company_member(company_id) and public.can_view_project(project_id));
create policy "project_gaps: team add" on public.project_gaps for insert to authenticated
    with check (public.can_work_on_project(project_id) and created_by = (select auth.uid()));
create policy "project_gaps: team change" on public.project_gaps for update to authenticated
    using (public.can_work_on_project(project_id)) with check (public.can_work_on_project(project_id));

-- ---------------------------------------------------------------------------
-- 6. Requirements (M06.07): R01, R02 numbered per project, linked to the plan items that deliver them
-- ---------------------------------------------------------------------------

create table public.project_requirements (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    number integer not null,
    statement text not null check (char_length(trim(statement)) between 1 and 1000),
    source text,
    priority text not null default 'should' check (priority in ('must', 'should', 'could')),
    status text not null default 'open' check (status in ('open', 'delivered', 'verified')),
    -- AI requirements are Suggested until the PM keeps them (AI rulebook rule 2).
    suggested boolean not null default false,
    origin text not null default 'manual' check (origin in ('ai', 'manual')),
    reading_id uuid references public.document_readings (id) on delete set null,
    resolved_from_gap uuid,
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (project_id, number)
);
create trigger project_requirements_updated_at before update on public.project_requirements for each row execute function public.set_updated_at();
create trigger project_requirements_company before insert or update on public.project_requirements for each row execute function public.check_project_company();

create or replace function public.number_requirement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    -- One at a time per project, so two people adding at once never get the same number.
    perform pg_advisory_xact_lock(hashtext(new.project_id::text));
    select coalesce(max(number), 0) + 1 into new.number from public.project_requirements where project_id = new.project_id;
    return new;
end;
$$;
create trigger project_requirements_number before insert on public.project_requirements for each row execute function public.number_requirement();
revoke execute on function public.number_requirement() from public, anon, authenticated;

alter table public.project_gaps add constraint project_gaps_requirement_fk foreign key (requirement_id) references public.project_requirements (id) on delete set null;
alter table public.project_requirements add constraint project_requirements_gap_fk foreign key (resolved_from_gap) references public.project_gaps (id) on delete set null;

alter table public.project_requirements enable row level security;
create policy "project_requirements: internal read" on public.project_requirements for select to authenticated
    using (public.is_company_member(company_id) and public.can_view_project(project_id));
create policy "project_requirements: team add" on public.project_requirements for insert to authenticated
    with check (public.can_work_on_project(project_id) and created_by = (select auth.uid()));
create policy "project_requirements: team change" on public.project_requirements for update to authenticated
    using (public.can_work_on_project(project_id)) with check (public.can_work_on_project(project_id));
create policy "project_requirements: pms remove" on public.project_requirements for delete to authenticated
    using (public.can_manage_project(project_id));

create table public.requirement_links (
    requirement_id uuid not null references public.project_requirements (id) on delete cascade,
    plan_item_id uuid not null references public.plan_items (id) on delete cascade,
    project_id uuid not null references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    created_at timestamptz not null default now(),
    primary key (requirement_id, plan_item_id)
);
create index requirement_links_item_idx on public.requirement_links (plan_item_id);
create trigger requirement_links_company before insert or update on public.requirement_links for each row execute function public.check_project_company();
alter table public.requirement_links enable row level security;
create policy "requirement_links: internal read" on public.requirement_links for select to authenticated
    using (public.is_company_member(company_id) and public.can_view_project(project_id));
create policy "requirement_links: team add" on public.requirement_links for insert to authenticated
    with check (public.can_work_on_project(project_id));
create policy "requirement_links: team remove" on public.requirement_links for delete to authenticated
    using (public.can_work_on_project(project_id));

-- ---------------------------------------------------------------------------
-- 7. What changed between two versions (M06.02), kept so the same comparison is never paid for twice
-- ---------------------------------------------------------------------------

create table public.document_comparisons (
    from_version uuid not null references public.project_documents (id) on delete cascade,
    to_version uuid not null references public.project_documents (id) on delete cascade,
    project_id uuid not null references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    result jsonb not null,
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    primary key (from_version, to_version)
);
create trigger document_comparisons_company before insert or update on public.document_comparisons for each row execute function public.check_project_company();
alter table public.document_comparisons enable row level security;
create policy "document_comparisons: internal read" on public.document_comparisons for select to authenticated
    using (public.is_company_member(company_id) and public.can_view_project(project_id));
create policy "document_comparisons: team add" on public.document_comparisons for insert to authenticated
    with check (public.can_work_on_project(project_id) and created_by = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 8. Who will see a document made client visible (M06.03 confirmation): the project's client users
--    and the client's Executives (who see every project of their organisation).
-- ---------------------------------------------------------------------------

create or replace function public.document_audience(p_project uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
    select case when not public.can_work_on_project(p_project) then null else coalesce(array(
        select distinct coalesce(pr.full_name, pr.email)
        from public.projects p
        join public.client_memberships c on c.client_org_id = p.client_org_id and c.status = 'active'
        join public.profiles pr on pr.id = c.user_id
        where p.id = p_project
          and (c.role = 'executive' or exists (select 1 from public.project_members pm where pm.project_id = p.id and pm.user_id = c.user_id and pm.role = 'client'))
        order by 1
    ), '{}') end;
$$;
revoke execute on function public.document_audience(uuid) from public, anon;
grant execute on function public.document_audience(uuid) to authenticated;
