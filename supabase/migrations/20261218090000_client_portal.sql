-- Spec D Part 1: the client portal (M14) and client actions.
--
-- Client users are not workspace members, so they can't read internal tables. Everything the portal shows
-- comes from the portal_* functions below, which check portal access and return client visible data only.
-- A client action is an action item owned by a client user (Spec C M09.02) with a kind: something to do,
-- a file to upload, questions to answer, or a request to acknowledge or approve (Product Definition 3).

-- ---------------------------------------------------------------------------
-- 1. Who may use the portal for a project
-- ---------------------------------------------------------------------------

-- A client user sees a project of their organisation: every one as a Client Executive, the ones they are
-- added to as a Client Project Member. The organisation and workspace must be live, the project not deleted.
create or replace function public.portal_can_see(p_project uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1
        from public.projects p
        join public.client_memberships c on c.client_org_id = p.client_org_id and c.user_id = p_user and c.status = 'active'
        join public.client_organisations o on o.id = c.client_org_id and o.archived_at is null
        join public.companies co on co.id = p.company_id and co.deleted_at is null
        where p.id = p_project and p.deleted_at is null
          and (c.role = 'executive' or exists (select 1 from public.project_members pm where pm.project_id = p.id and pm.user_id = p_user))
    );
$$;
revoke execute on function public.portal_can_see(uuid, uuid) from public, anon, authenticated;

-- The same check for the signed in person, for storage policies (they run as the person).
create or replace function public.portal_can_see_me(p_project uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select public.portal_can_see(p_project, (select auth.uid()));
$$;
revoke execute on function public.portal_can_see_me(uuid) from public, anon;
grant execute on function public.portal_can_see_me(uuid) to authenticated;

-- Who the portal is shown as: the signed in client user, or (Preview as client, M14.07) a client user of
-- the project chosen by its PM. Preview is read only: write functions never take p_as.
create or replace function public.portal_viewer(p_project uuid, p_as uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if p_as is null then
        return case when public.portal_can_see(p_project, (select auth.uid())) then (select auth.uid()) end;
    end if;
    if public.can_manage_project(p_project) and public.portal_can_see(p_project, p_as) then
        return p_as;
    end if;
    return null;
end;
$$;
revoke execute on function public.portal_viewer(uuid, uuid) from public, anon, authenticated;

create or replace function public.portal_is_executive(p_project uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1 from public.projects p
        join public.client_memberships c on c.client_org_id = p.client_org_id and c.user_id = p_user and c.status = 'active' and c.role = 'executive'
        where p.id = p_project
    );
$$;
revoke execute on function public.portal_is_executive(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Client actions: kinds, responses and confirmation
-- ---------------------------------------------------------------------------

alter table public.action_items
    add column kind text not null default 'task' check (kind in ('task', 'upload', 'information', 'acknowledge', 'approve')),
    add column details text check (details is null or char_length(details) <= 4000),
    -- Questions to answer: [{ "gapId": uuid or null, "text": "..." }], and the answers in the same order.
    add column questions jsonb not null default '[]'::jsonb,
    add column answers jsonb,
    -- What an Acknowledge or Approve request is about, and the exact version sent.
    add column subject_type text check (subject_type is null or subject_type in ('change_request', 'baseline')),
    add column subject_id uuid,
    add column subject_version integer,
    add column summary text check (summary is null or char_length(summary) <= 5000),
    add column response text check (response is null or response in ('approved', 'acknowledged', 'rejected')),
    add column response_reason text check (response_reason is null or char_length(response_reason) <= 2000),
    add column responded_by uuid references auth.users (id) on delete set null,
    add column responded_at timestamptz,
    -- Upload or Shared elsewhere (M14.04), waiting for the PM to confirm receipt.
    add column shared_link text check (shared_link is null or char_length(shared_link) <= 1000),
    add column client_note text check (client_note is null or char_length(client_note) <= 2000),
    add column document_ids uuid[] not null default '{}',
    add column submitted_by uuid references auth.users (id) on delete set null,
    add column submitted_at timestamptz,
    add column confirmed_by uuid references auth.users (id) on delete set null,
    add column confirmed_at timestamptz,
    add column reassigned_from uuid references auth.users (id) on delete set null;
alter table public.action_items drop constraint action_items_status_check;
alter table public.action_items add constraint action_items_status_check check (status in ('open', 'waiting', 'done', 'cancelled'));
alter table public.action_items drop constraint action_items_source_check;
alter table public.action_items add constraint action_items_source_check
    check (source in ('manual', 'meeting', 'task', 'risk', 'check_in', 'next_step', 'gaps', 'change_request', 'baseline'));
alter table public.action_items add constraint action_items_request_check
    check ((kind in ('acknowledge', 'approve')) = (subject_type is not null and subject_id is not null and subject_version is not null));
create index action_items_subject_idx on public.action_items (subject_type, subject_id) where subject_id is not null;

-- The owner is on the project: a team member or client user added to it, or a Client Executive of its client.
-- A non PM owner who didn't create it changes only the status; the client's answer is written by the portal only.
create or replace function public.guard_action_item()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    me uuid := (select auth.uid());
    portal boolean := coalesce(current_setting('hourswise.portal', true), '') = 'on';
begin
    if new.owner_id is not null and (tg_op = 'INSERT' or new.owner_id is distinct from old.owner_id)
       and not exists (select 1 from public.project_members pm where pm.project_id = new.project_id and pm.user_id = new.owner_id)
       and not public.portal_is_executive(new.project_id, new.owner_id) then
        raise exception 'owner_not_member' using errcode = '23514';
    end if;
    if me is not null and not portal then
        if (tg_op = 'INSERT' and (new.response is not null or new.submitted_at is not null))
           or (tg_op = 'UPDATE' and (new.response, new.responded_by, new.answers, new.submitted_at, new.shared_link, new.client_note, new.document_ids)
                is distinct from (old.response, old.responded_by, old.answers, old.submitted_at, old.shared_link, old.client_note, old.document_ids)) then
            raise exception 'client_only' using errcode = '42501';
        end if;
        if tg_op = 'UPDATE' and not public.can_manage_project(new.project_id) and old.created_by is distinct from me then
            if (new.title, new.owner_id, new.owner_name, new.due_date, new.source, new.log_entry_id, new.plan_item_id, new.risk_id, new.kind, new.details)
               is distinct from (old.title, old.owner_id, old.owner_name, old.due_date, old.source, old.log_entry_id, old.plan_item_id, old.risk_id, old.kind, old.details) then
                raise exception 'status_only' using errcode = '42501';
            end if;
        end if;
    end if;
    if new.status = 'done' then
        new.completed_at := coalesce(case when tg_op = 'UPDATE' and old.status = 'done' then old.completed_at end, now());
    else
        new.completed_at := null;
    end if;
    return new;
end;
$$;

-- A blocker caused by a client action is client visible (Product Definition 3): project_risks.client_visible (Spec C Part 1).

-- Backup approvers for away periods (M14.05): approval requests during the period also go to the backup.
alter table public.client_memberships
    add column away_from date,
    add column away_until date,
    add column backup_user uuid references auth.users (id) on delete set null,
    add check (away_until is null or away_from is null or away_until >= away_from);

-- The PM can hide the status label from clients (M14.02, Decision).
alter table public.projects add column client_status_hidden boolean not null default false;

-- A client's change request carries how urgent it is (M14.08).
alter table public.change_requests add column urgency text check (urgency is null or urgency in ('low', 'normal', 'high'));

-- ---------------------------------------------------------------------------
-- 3. What the client sees as status: saved when the team views the project (Ankit, 8 Dec 2026)
-- ---------------------------------------------------------------------------

create table public.project_client_status (
    project_id uuid primary key references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    level text not null check (level in ('on_track', 'at_risk', 'off_track', 'planning', 'not_started', 'done')),
    planned integer check (planned is null or planned between 0 and 100),
    actual integer check (actual is null or actual between 0 and 100),
    computed_at timestamptz not null default now()
);
alter table public.project_client_status enable row level security;
create policy "project_client_status: internal read" on public.project_client_status for select to authenticated
    using (public.is_company_member(company_id) and public.can_view_project(project_id));

-- Anyone on the team who sees the project refreshes it; written only when it changed or is 15 minutes old.
create or replace function public.save_client_status(p_project uuid, p_level text, p_planned integer, p_actual integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    co uuid;
begin
    if not public.can_view_project(p_project) then
        return;
    end if;
    select company_id into co from public.projects where id = p_project;
    insert into public.project_client_status (project_id, company_id, level, planned, actual, computed_at)
    values (p_project, co, p_level, p_planned, p_actual, now())
    on conflict (project_id) do update set level = excluded.level, planned = excluded.planned, actual = excluded.actual, computed_at = now()
    where (project_client_status.level, project_client_status.planned, project_client_status.actual) is distinct from (excluded.level, excluded.planned, excluded.actual)
       or project_client_status.computed_at < now() - interval '15 minutes';
end;
$$;
revoke execute on function public.save_client_status(uuid, text, integer, integer) from public, anon;
grant execute on function public.save_client_status(uuid, text, integer, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Portal reads (client visible data only)
-- ---------------------------------------------------------------------------

-- Portal home (M14.01): the person's projects with status, current phase, next milestone and pending count.
create or replace function public.portal_projects(p_company uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
    with mine as (
        select p.* from public.projects p
        where p.company_id = p_company and public.portal_can_see(p.id, (select auth.uid()))
    )
    select coalesce(jsonb_agg(jsonb_build_object(
        'id', m.id, 'name', m.name, 'status', m.status, 'startDate', m.start_date, 'endDate', m.end_date,
        'statusHidden', m.client_status_hidden,
        'level', case when m.client_status_hidden then null else s.level end,
        'statusAt', case when m.client_status_hidden then null else s.computed_at end,
        'planned', s.planned, 'actual', s.actual,
        'phase', (select i.title from public.plan_items i where i.project_id = m.id and i.type = 'phase' and i.review is null and i.client_visible
                    and exists (select 1 from public.plan_items k where k.parent_id = i.id and k.start_date <= current_date and coalesce(k.end_date, k.start_date) >= current_date)
                  order by i.sort_order limit 1),
        'nextMilestone', (select jsonb_build_object('title', i.title, 'date', i.start_date) from public.plan_items i
                  where i.project_id = m.id and i.type = 'milestone' and i.review is null and i.client_visible and i.status <> 'done' and i.start_date >= current_date
                  order by i.start_date limit 1),
        'pending', (select count(*) from public.action_items a where a.project_id = m.id and a.status in ('open', 'waiting')
                  and exists (select 1 from public.client_memberships c where c.user_id = a.owner_id and c.client_org_id = m.client_org_id))
    ) order by m.name), '[]'::jsonb)
    from mine m left join public.project_client_status s on s.project_id = m.id;
$$;

-- Client actions the viewer may see: on their projects, owned by people of their organisation. A Client
-- Executive sees everyone's; a Client Project Member sees the ones on their projects (their own first).
create or replace function public.portal_actions(p_company uuid, p_project uuid default null, p_as uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    viewer uuid;
begin
    if p_project is not null then
        viewer := public.portal_viewer(p_project, p_as);
        if viewer is null then return '[]'::jsonb; end if;
    else
        viewer := (select auth.uid());
    end if;
    return coalesce((
        select jsonb_agg(jsonb_build_object(
            'id', a.id, 'projectId', a.project_id, 'projectName', p.name, 'kind', a.kind, 'title', a.title, 'details', a.details,
            'ownerId', a.owner_id, 'ownerName', coalesce(pr.full_name, pr.email), 'mine', a.owner_id = viewer, 'dueDate', a.due_date,
            'status', a.status, 'questions', a.questions, 'answers', a.answers, 'summary', a.summary,
            'subjectType', a.subject_type, 'subjectId', a.subject_id, 'subjectVersion', a.subject_version,
            'response', a.response, 'responseReason', a.response_reason, 'respondedAt', a.responded_at,
            'sharedLink', a.shared_link, 'clientNote', a.client_note, 'submittedAt', a.submitted_at,
            'askedBy', coalesce(cb.full_name, cb.email), 'createdAt', a.created_at,
            'blocks', (select r.title from public.project_risks r where r.id = a.risk_id),
            'documents', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'title', d.title)), '[]'::jsonb) from public.documents d where d.id = any (a.document_ids) and d.deleted_at is null)
        ) order by (a.owner_id = viewer) desc, (a.status = 'open') desc, a.due_date nulls last, a.created_at)
        from public.action_items a
        join public.projects p on p.id = a.project_id
        join public.client_memberships c on c.user_id = a.owner_id and c.client_org_id = p.client_org_id
        left join public.profiles pr on pr.id = a.owner_id
        left join public.profiles cb on cb.id = a.created_by
        where p.company_id = p_company and (p_project is null or a.project_id = p_project)
          and public.portal_can_see(a.project_id, viewer)
          and (public.portal_is_executive(a.project_id, viewer) or a.owner_id = viewer
               or exists (select 1 from public.project_members pm where pm.project_id = a.project_id and pm.user_id = viewer))
          and a.status <> 'cancelled'
    ), '[]'::jsonb);
end;
$$;

-- A project as the client sees it (M14.02, M14.04, M14.08): status, client visible plan with first baseline
-- dates, client visible blockers, documents, changes sent or requested, and recent updates.
create or replace function public.portal_project(p_project uuid, p_as uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    viewer uuid := public.portal_viewer(p_project, p_as);
    p public.projects;
    first_snapshot jsonb;
begin
    if viewer is null then return null; end if;
    select * into p from public.projects where id = p_project;
    select b.snapshot into first_snapshot from public.plan_baselines b where b.project_id = p_project order by b.version limit 1;
    return jsonb_build_object(
        'id', p.id, 'name', p.name, 'status', p.status, 'startDate', p.start_date, 'endDate', p.end_date,
        'statusHidden', p.client_status_hidden, 'executive', public.portal_is_executive(p_project, viewer), 'viewer', viewer,
        'approver', exists (select 1 from public.client_memberships c where c.client_org_id = p.client_org_id and c.user_id = viewer and c.is_approver and c.status = 'active'),
        'clientStatus', case when p.client_status_hidden then null else (select jsonb_build_object('level', s.level, 'planned', s.planned, 'actual', s.actual, 'at', s.computed_at) from public.project_client_status s where s.project_id = p_project) end,
        'hasBaseline', first_snapshot is not null,
        'plan', coalesce((select jsonb_agg(jsonb_build_object(
                    'id', i.id, 'parentId', i.parent_id, 'type', i.type, 'title', i.title, 'startDate', i.start_date, 'endDate', i.end_date,
                    'status', i.status, 'sortOrder', i.sort_order,
                    'firstStart', (select f->>'startDate' from jsonb_array_elements(first_snapshot->'items') f where f->>'id' = i.id::text),
                    'firstEnd', (select f->>'endDate' from jsonb_array_elements(first_snapshot->'items') f where f->>'id' = i.id::text)
                ) order by i.sort_order)
                from public.plan_items i where i.project_id = p_project and i.review is null and i.client_visible), '[]'::jsonb),
        'blockers', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'title', r.title, 'openedAt', r.opened_at, 'waitingOnClient', r.waiting_on = 'client'))
                from public.project_risks r where r.project_id = p_project and r.client_visible and r.status in ('open', 'mitigating')), '[]'::jsonb),
        'documents', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'title', d.title, 'fromClient', d.from_client, 'addedAt', d.created_at,
                    'version', (select max(v.version) from public.project_documents v where v.document_id = d.id)) order by d.created_at desc)
                from public.documents d where d.project_id = p_project and d.visibility = 'client' and d.deleted_at is null), '[]'::jsonb),
        'changes', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'number', c.number, 'title', c.title, 'summary', c.client_summary,
                    'status', c.status, 'source', c.source, 'requestedOn', c.requested_on, 'sentAt', c.sent_at, 'appliedAt', c.applied_at,
                    'mine', c.requested_by_user = viewer) order by c.number desc)
                from public.change_requests c where c.project_id = p_project and (c.sent_at is not null or c.source = 'portal')), '[]'::jsonb)
    );
end;
$$;

-- Recent updates are listed newest first, at most 12 (kept apart so the order is simple to read).
create or replace function public.portal_updates(p_project uuid, p_as uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if public.portal_viewer(p_project, p_as) is null then return '[]'::jsonb; end if;
    return coalesce((select jsonb_agg(jsonb_build_object('kind', kind, 'text', text, 'at', at) order by at desc) from (
        select 'milestone' as kind, 'Milestone completed: ' || i.title as text, coalesce(i.progress_updated_at, i.updated_at) as at
            from public.plan_items i where i.project_id = p_project and i.type = 'milestone' and i.status = 'done' and i.client_visible and i.review is null
        union all
        select 'change', 'Change agreed: ' || c.title, c.applied_at
            from public.change_requests c where c.project_id = p_project and c.status = 'applied' and c.sent_at is not null
        union all
        select 'document', 'Document shared: ' || d.title, d.created_at
            from public.documents d where d.project_id = p_project and d.visibility = 'client' and d.deleted_at is null
        union all
        select 'decision', e.title, e.created_at
            from public.project_log_entries e where e.project_id = p_project and e.client_visible
        order by at desc limit 12
    ) x), '[]'::jsonb);
end;
$$;

-- Client users of a project, for reassigning (Client Executive) and the PM's Preview as client.
create or replace function public.portal_people(p_project uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
    select coalesce(jsonb_agg(jsonb_build_object('userId', c.user_id, 'name', coalesce(pr.full_name, pr.email), 'role', c.role, 'approver', c.is_approver,
                'awayFrom', c.away_from, 'awayUntil', c.away_until, 'backup', c.backup_user) order by coalesce(pr.full_name, pr.email)), '[]'::jsonb)
    from public.projects p
    join public.client_memberships c on c.client_org_id = p.client_org_id and c.status = 'active'
    left join public.profiles pr on pr.id = c.user_id
    where p.id = p_project
      and (public.can_view_project(p_project) or public.portal_can_see(p_project, (select auth.uid())))
      and public.portal_can_see(p_project, c.user_id);
$$;

-- ---------------------------------------------------------------------------
-- 5. Portal writes (the signed in client user only; never in preview)
-- ---------------------------------------------------------------------------

-- Tells the project's PMs in Hourswise (the bell). Email follows when the server has its own key.
create or replace function public.portal_tell_pms(p_project uuid, p_type text, p_title text, p_body text, p_link text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    co uuid;
begin
    select company_id into co from public.projects where id = p_project;
    insert into public.notifications (company_id, user_id, project_id, type, title, body, link, in_app, created_by)
    select co, pm.user_id, p_project, p_type, left(p_title, 300), left(p_body, 2000), p_link, true, (select auth.uid())
    from public.project_members pm where pm.project_id = p_project and pm.role = 'pm';
end;
$$;
revoke execute on function public.portal_tell_pms(uuid, text, text, text, text) from public, anon, authenticated;

create or replace function public.portal_tell(p_project uuid, p_user uuid, p_type text, p_title text, p_body text, p_link text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    insert into public.notifications (company_id, user_id, project_id, type, title, body, link, in_app, created_by)
    select p.company_id, p_user, p_project, p_type, left(p_title, 300), left(p_body, 2000), p_link, true, (select auth.uid())
    from public.projects p where p.id = p_project;
end;
$$;
revoke execute on function public.portal_tell(uuid, uuid, text, text, text, text) from public, anon, authenticated;

-- Acknowledge, or Approve or Reject with a reason (M14.05). The answer is recorded with who, when and the exact
-- version; a change request or baseline records it too. Requests sent to several people close when one answers.
create or replace function public.portal_respond(p_action uuid, p_response text, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    me uuid := (select auth.uid());
    a public.action_items;
    who text;
begin
    select * into a from public.action_items where id = p_action for update;
    if a.id is null or a.owner_id is distinct from me or not public.portal_can_see(a.project_id, me) then
        return jsonb_build_object('ok', false, 'reason', 'not_found');
    end if;
    if a.kind not in ('acknowledge', 'approve') then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
    if a.status <> 'open' then return jsonb_build_object('ok', false, 'reason', 'answered'); end if;
    if (a.kind = 'approve' and p_response not in ('approved', 'rejected')) or (a.kind = 'acknowledge' and p_response <> 'acknowledged') then
        return jsonb_build_object('ok', false, 'reason', 'invalid');
    end if;
    if p_response = 'rejected' and char_length(trim(coalesce(p_reason, ''))) = 0 then
        return jsonb_build_object('ok', false, 'reason', 'reason_needed');
    end if;
    if a.kind = 'approve' and not exists (
        select 1 from public.projects p join public.client_memberships c on c.client_org_id = p.client_org_id and c.user_id = me and c.is_approver and c.status = 'active'
        where p.id = a.project_id) then
        return jsonb_build_object('ok', false, 'reason', 'not_approver');
    end if;
    select coalesce(full_name, email) into who from public.profiles where id = me;
    perform set_config('hourswise.portal', 'on', true);
    update public.action_items set response = p_response, response_reason = nullif(trim(coalesce(p_reason, '')), ''),
        responded_by = me, responded_at = now(), status = 'done'
    where id = a.id;
    -- The same request sent to others (or to a backup approver) is closed.
    update public.action_items set status = 'cancelled'
    where id <> a.id and subject_type = a.subject_type and subject_id = a.subject_id and subject_version = a.subject_version and status = 'open';
    if a.subject_type = 'change_request' then
        perform set_config('hourswise.cr_response', 'on', true);
        update public.change_requests
        set response = p_response, response_by = me, response_version = a.subject_version, response_at = now(),
            response_reason = nullif(trim(coalesce(p_reason, '')), ''),
            status = case p_response when 'approved' then 'approved' when 'acknowledged' then 'acknowledged' else 'client_rejected' end
        where id = a.subject_id and status = 'sent' and sent_version = a.subject_version;
        perform set_config('hourswise.cr_response', '', true);
    elsif a.subject_type = 'baseline' then
        update public.plan_baselines set client_response = jsonb_build_object('response', p_response, 'by', who, 'byUser', me, 'at', now(),
                'reason', nullif(trim(coalesce(p_reason, '')), ''))
        where project_id = a.project_id and version = a.subject_version;
    end if;
    perform set_config('hourswise.portal', '', true);
    perform public.portal_tell_pms(a.project_id, 'client_responded',
        who || case p_response when 'approved' then ' approved: ' when 'acknowledged' then ' acknowledged: ' else ' rejected: ' end || a.title,
        nullif(trim(coalesce(p_reason, '')), ''), '/projects/' || a.project_id || '/team/actions');
    return jsonb_build_object('ok', true);
end;
$$;
revoke execute on function public.portal_respond(uuid, text, text) from public, anon;
grant execute on function public.portal_respond(uuid, text, text) to authenticated;

-- Upload, Shared elsewhere, answers, or Done (M14.03, M14.04). Uploads and Shared elsewhere wait for the PM to
-- confirm receipt; answers go to the requirement gaps they came from; a plain action is done.
create or replace function public.portal_submit(p_action uuid, p_link text, p_note text, p_answers jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    me uuid := (select auth.uid());
    a public.action_items;
    who text;
    q jsonb;
    n integer := 0;
begin
    select * into a from public.action_items where id = p_action for update;
    if a.id is null or not public.portal_can_see(a.project_id, me)
       or (a.owner_id is distinct from me and not public.portal_is_executive(a.project_id, me)) then
        return jsonb_build_object('ok', false, 'reason', 'not_found');
    end if;
    if a.kind in ('acknowledge', 'approve') then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
    if a.status not in ('open', 'waiting') then return jsonb_build_object('ok', false, 'reason', 'answered'); end if;
    if a.kind = 'upload' and coalesce(trim(p_link), '') = '' and cardinality(a.document_ids) = 0 then
        return jsonb_build_object('ok', false, 'reason', 'nothing_shared');
    end if;
    if coalesce(trim(p_link), '') <> '' and p_link !~* '^https?://' then
        return jsonb_build_object('ok', false, 'reason', 'bad_link');
    end if;
    if a.kind = 'information' and (p_answers is null or jsonb_typeof(p_answers) <> 'array'
        or exists (select 1 from jsonb_array_elements(p_answers) x where jsonb_typeof(x) <> 'string' or char_length(x #>> '{}') > 4000)) then
        return jsonb_build_object('ok', false, 'reason', 'invalid');
    end if;
    select coalesce(full_name, email) into who from public.profiles where id = me;
    perform set_config('hourswise.portal', 'on', true);
    update public.action_items set
        shared_link = nullif(trim(coalesce(p_link, '')), ''), client_note = nullif(trim(coalesce(p_note, '')), ''),
        answers = case when a.kind = 'information' then p_answers else answers end,
        submitted_by = me, submitted_at = now(),
        status = case when a.kind = 'upload' then 'waiting' else 'done' end
    where id = a.id;
    perform set_config('hourswise.portal', '', true);
    -- Answers reach the requirement gaps the questions came from (M06.06).
    if a.kind = 'information' then
        for q in select * from jsonb_array_elements(a.questions) loop
            if q->>'gapId' is not null and coalesce(trim(p_answers->>n), '') <> '' then
                update public.project_gaps set client_answer = left(p_answers->>n, 4000) where id = (q->>'gapId')::uuid and project_id = a.project_id;
            end if;
            n := n + 1;
        end loop;
    end if;
    perform public.portal_tell_pms(a.project_id, case when a.kind = 'upload' then 'client_shared' else 'client_completed' end,
        who || case when a.kind = 'upload' then ' shared: ' when a.kind = 'information' then ' answered: ' else ' finished: ' end || a.title,
        coalesce(nullif(trim(coalesce(p_link, '')), ''), nullif(trim(coalesce(p_note, '')), '')), '/projects/' || a.project_id || '/team/actions');
    return jsonb_build_object('ok', true, 'waiting', a.kind = 'upload');
end;
$$;
revoke execute on function public.portal_submit(uuid, text, text, jsonb) from public, anon;
grant execute on function public.portal_submit(uuid, text, text, jsonb) to authenticated;

-- A client's upload becomes a project document "From client", client visible (Spec B M06.01). The file is
-- already in storage under <company>/client/<project>/...
create or replace function public.portal_add_upload(p_action uuid, p_file_name text, p_path text, p_mime text, p_size bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    me uuid := (select auth.uid());
    a public.action_items;
    p public.projects;
    doc uuid;
begin
    select * into a from public.action_items where id = p_action for update;
    if a.id is null or a.kind <> 'upload' or a.status not in ('open', 'waiting') or not public.portal_can_see(a.project_id, me)
       or (a.owner_id is distinct from me and not public.portal_is_executive(a.project_id, me)) then
        return jsonb_build_object('ok', false, 'reason', 'not_found');
    end if;
    select * into p from public.projects where id = a.project_id;
    if p_path not like p.company_id::text || '/client/' || p.id::text || '/%' or cardinality(a.document_ids) >= 20 then
        return jsonb_build_object('ok', false, 'reason', 'invalid');
    end if;
    insert into public.documents (project_id, company_id, title, visibility, from_client, created_by)
    values (p.id, p.company_id, left(coalesce(nullif(trim(p_file_name), ''), 'Upload'), 255), 'client', true, me) returning id into doc;
    insert into public.project_documents (project_id, company_id, document_id, version, file_name, storage_path, mime_type, size_bytes, uploaded_by)
    values (p.id, p.company_id, doc, 1, left(p_file_name, 255), p_path, p_mime, p_size, me);
    perform set_config('hourswise.portal', 'on', true);
    update public.action_items set document_ids = document_ids || doc where id = a.id;
    perform set_config('hourswise.portal', '', true);
    return jsonb_build_object('ok', true, 'documentId', doc);
end;
$$;
revoke execute on function public.portal_add_upload(uuid, text, text, text, bigint) from public, anon;
grant execute on function public.portal_add_upload(uuid, text, text, text, bigint) to authenticated;

-- A Client Executive reassigns a client action within their organisation (M14.03); the new owner and the PM are told.
create or replace function public.portal_reassign(p_action uuid, p_to uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    me uuid := (select auth.uid());
    a public.action_items;
    who text;
    to_name text;
begin
    select * into a from public.action_items where id = p_action for update;
    if a.id is null or not public.portal_is_executive(a.project_id, me) or not public.portal_can_see(a.project_id, me) then
        return jsonb_build_object('ok', false, 'reason', 'not_executive');
    end if;
    if a.status not in ('open', 'waiting') then return jsonb_build_object('ok', false, 'reason', 'answered'); end if;
    if a.kind = 'approve' and not exists (
        select 1 from public.projects p join public.client_memberships c on c.client_org_id = p.client_org_id and c.user_id = p_to and c.is_approver and c.status = 'active'
        where p.id = a.project_id) then
        return jsonb_build_object('ok', false, 'reason', 'not_approver');
    end if;
    if not public.portal_can_see(a.project_id, p_to) then return jsonb_build_object('ok', false, 'reason', 'no_access'); end if;
    select coalesce(full_name, email) into who from public.profiles where id = me;
    select coalesce(full_name, email) into to_name from public.profiles where id = p_to;
    perform set_config('hourswise.portal', 'on', true);
    update public.action_items set owner_id = p_to, owner_name = null, reassigned_from = a.owner_id where id = a.id;
    perform set_config('hourswise.portal', '', true);
    perform public.portal_tell(a.project_id, p_to, 'client_action_assigned', who || ' gave you: ' || a.title, null, '/portal');
    perform public.portal_tell_pms(a.project_id, 'client_action_reassigned', who || ' gave "' || a.title || '" to ' || to_name, null, '/projects/' || a.project_id || '/team/actions');
    return jsonb_build_object('ok', true);
end;
$$;
revoke execute on function public.portal_reassign(uuid, uuid) from public, anon;
grant execute on function public.portal_reassign(uuid, uuid) to authenticated;

-- Request a change (M14.08): arrives as a Captured change request for the PM.
create or replace function public.portal_request_change(p_project uuid, p_title text, p_why text, p_urgency text, p_attachments jsonb default '[]'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    me uuid := (select auth.uid());
    p public.projects;
    who text;
    cr uuid;
    num integer;
begin
    if not public.portal_can_see(p_project, me) then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
    if char_length(trim(coalesce(p_title, ''))) = 0 then return jsonb_build_object('ok', false, 'reason', 'title_needed'); end if;
    if p_urgency not in ('low', 'normal', 'high') then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
    if jsonb_typeof(p_attachments) <> 'array' or jsonb_array_length(p_attachments) > 5 then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
    select * into p from public.projects where id = p_project;
    if exists (select 1 from jsonb_array_elements(p_attachments) x where x->>'path' not like p.company_id::text || '/client/' || p.id::text || '/%') then
        return jsonb_build_object('ok', false, 'reason', 'invalid');
    end if;
    select coalesce(full_name, email) into who from public.profiles where id = me;
    insert into public.change_requests (project_id, company_id, number, title, description, reason, requested_by_user, source, urgency, attachments, created_by)
    values (p.id, p.company_id, 0, left(trim(p_title), 200), left(nullif(trim(coalesce(p_why, '')), ''), 5000), null, me, 'portal', p_urgency, p_attachments, me)
    returning id, number into cr, num;
    perform public.portal_tell_pms(p_project, 'change_requested', who || ' requested a change: ' || left(trim(p_title), 200),
        case p_urgency when 'high' then 'Marked urgent.' else null end, '/projects/' || p_project || '/changes/' || cr);
    return jsonb_build_object('ok', true, 'id', cr, 'number', num);
end;
$$;
revoke execute on function public.portal_request_change(uuid, text, text, text, jsonb) from public, anon;
grant execute on function public.portal_request_change(uuid, text, text, text, jsonb) to authenticated;

-- An Approver sets an away period with a backup Approver from their organisation (M14.05).
create or replace function public.portal_set_away(p_company uuid, p_from date, p_until date, p_backup uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    me uuid := (select auth.uid());
    m public.client_memberships;
begin
    select * into m from public.client_memberships where company_id = p_company and user_id = me and status = 'active';
    if m.id is null or not m.is_approver then return jsonb_build_object('ok', false, 'reason', 'not_approver'); end if;
    if p_from is null or p_until is null or p_backup is null then
        update public.client_memberships set away_from = null, away_until = null, backup_user = null where id = m.id;
        return jsonb_build_object('ok', true);
    end if;
    if p_until < p_from then return jsonb_build_object('ok', false, 'reason', 'dates'); end if;
    if p_backup = me or not exists (select 1 from public.client_memberships b where b.client_org_id = m.client_org_id and b.user_id = p_backup and b.is_approver and b.status = 'active') then
        return jsonb_build_object('ok', false, 'reason', 'backup_not_approver');
    end if;
    update public.client_memberships set away_from = p_from, away_until = p_until, backup_user = p_backup where id = m.id;
    return jsonb_build_object('ok', true);
end;
$$;
revoke execute on function public.portal_set_away(uuid, date, date, uuid) from public, anon;
grant execute on function public.portal_set_away(uuid, date, date, uuid) to authenticated;

-- The signed in client user's own approver settings.
create or replace function public.portal_me(p_company uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
    select jsonb_build_object('approver', c.is_approver, 'role', c.role, 'awayFrom', c.away_from, 'awayUntil', c.away_until, 'backup', c.backup_user,
        'colleagues', coalesce((select jsonb_agg(jsonb_build_object('userId', b.user_id, 'name', coalesce(pr.full_name, pr.email)) order by coalesce(pr.full_name, pr.email))
            from public.client_memberships b left join public.profiles pr on pr.id = b.user_id
            where b.client_org_id = c.client_org_id and b.is_approver and b.status = 'active' and b.user_id <> c.user_id), '[]'::jsonb))
    from public.client_memberships c where c.company_id = p_company and c.user_id = (select auth.uid()) and c.status = 'active'
    limit 1;
$$;

-- Approvers who are away on a date, with their backup (used when an approval request is sent).
create or replace function public.backup_approvers(p_project uuid, p_users uuid[], p_on date)
returns table (user_id uuid, backup_user uuid)
language sql
stable
security definer
set search_path = ''
as $$
    select c.user_id, c.backup_user from public.projects p
    join public.client_memberships c on c.client_org_id = p.client_org_id and c.status = 'active'
    join public.client_memberships b on b.client_org_id = c.client_org_id and b.user_id = c.backup_user and b.status = 'active' and b.is_approver
    where p.id = p_project and public.can_manage_project(p_project) and c.user_id = any (p_users)
      and p_on between c.away_from and c.away_until;
$$;

do $$
declare f text;
begin
    foreach f in array array['portal_projects(uuid)', 'portal_actions(uuid, uuid, uuid)', 'portal_project(uuid, uuid)', 'portal_updates(uuid, uuid)',
                             'portal_people(uuid)', 'portal_me(uuid)', 'backup_approvers(uuid, uuid[], date)'] loop
        execute format('revoke execute on function public.%s from public, anon', f);
        execute format('grant execute on function public.%s to authenticated', f);
    end loop;
end $$;

-- The old direct answer function is replaced by portal_respond (an answer is always to a sent request).
drop function if exists public.respond_change_request(uuid, integer, text, text);

-- ---------------------------------------------------------------------------
-- 6. Files: clients upload under <company>/client/<project>/ and open client visible documents
-- ---------------------------------------------------------------------------

create policy "project-documents: client uploads" on storage.objects for insert to authenticated
    with check (bucket_id = 'project-documents' and (storage.foldername(name))[2] = 'client'
                and public.portal_can_see_me(((storage.foldername(name))[3])::uuid)
                and exists (select 1 from public.projects p where p.id = ((storage.foldername(name))[3])::uuid and p.company_id = ((storage.foldername(name))[1])::uuid));
create policy "project-documents: clients read shared files" on storage.objects for select to authenticated
    using (bucket_id = 'project-documents' and exists (
        select 1 from public.project_documents v join public.documents d on d.id = v.document_id
        where v.storage_path = storage.objects.name and d.visibility = 'client' and d.deleted_at is null
          and public.portal_can_see_me(d.project_id)));
