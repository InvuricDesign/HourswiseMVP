-- Spec D Part 5: closure and handover (M17).
--
-- The checklist is worked out in code from the project on every view (never stored). Stored here: exceptions,
-- the closing summaries, the client's (or an internal Approver's) acceptance, the handover pack and the close.
-- A closed project is read only for everyone: the access functions below leave closed projects out, the same way
-- they leave out archived ones. Closed projects don't count toward the active project limit (already so).

-- ---------------------------------------------------------------------------
-- 1. Closed is read only
-- ---------------------------------------------------------------------------

alter table public.projects
    add column closed_at timestamptz,
    add column closed_by uuid references auth.users (id) on delete set null,
    add column closed_without_acceptance text check (closed_without_acceptance is null or char_length(closed_without_acceptance) <= 1000),
    add column reopened_at timestamptz,
    add column reopen_reason text check (reopen_reason is null or char_length(reopen_reason) <= 1000);

create or replace function public.can_manage_project(target_project uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1 from public.projects p
        where p.id = target_project
          and p.archived_at is null and p.deleted_at is null and p.status <> 'closed'
          and (public.is_company_admin(p.company_id)
               or (public.is_company_member(p.company_id)
                   and exists (select 1 from public.project_members pm where pm.project_id = p.id and pm.user_id = (select auth.uid()) and pm.role = 'pm')))
    );
$$;

create or replace function public.can_work_on_project(target_project uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1 from public.projects p
        where p.id = target_project
          and p.archived_at is null and p.deleted_at is null and p.status <> 'closed'
          and public.is_company_member(p.company_id)
          and public.can_view_project(p.id)
          and coalesce(public.my_role_in(p.company_id), '') <> 'leadership'
    );
$$;

create or replace function public.can_edit_plan(target_project uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select public.can_manage_project(target_project)
        or exists (
            select 1 from public.projects p
            join public.project_members pm on pm.project_id = p.id
            where p.id = target_project and p.archived_at is null and p.deleted_at is null and p.status <> 'closed'
              and public.is_company_member(p.company_id)
              and pm.user_id = (select auth.uid()) and pm.role = 'member' and pm.can_edit_plan
        );
$$;

-- Whoever leads the project (PM or Admin), whether or not it is closed: reads the closure record.
create or replace function public.leads_project(target_project uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1 from public.projects p
        where p.id = target_project and p.deleted_at is null
          and (public.is_company_admin(p.company_id)
               or (public.is_company_member(p.company_id)
                   and exists (select 1 from public.project_members pm where pm.project_id = p.id and pm.user_id = (select auth.uid()) and pm.role = 'pm')))
    );
$$;
revoke execute on function public.leads_project(uuid) from public, anon;
grant execute on function public.leads_project(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. The closure record (M17.02 to M17.05)
-- ---------------------------------------------------------------------------

create table public.project_closures (
    project_id uuid primary key references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    started_at timestamptz not null default now(),
    started_by uuid references auth.users (id) on delete set null,
    internal_summary text check (internal_summary is null or char_length(internal_summary) <= 10000),
    client_summary text check (client_summary is null or char_length(client_summary) <= 10000),
    lessons text check (lessons is null or char_length(lessons) <= 10000),
    -- Which texts are AI drafted and not yet reviewed: e.g. {"internal": true}.
    ai_drafted jsonb not null default '{}'::jsonb,
    -- Client acceptance (M17.04): an approve request; internal projects use an internal Approver.
    acceptance_status text not null default 'not_sent' check (acceptance_status in ('not_sent', 'pending', 'accepted', 'rejected')),
    acceptance_version integer not null default 0,
    acceptance_approver uuid references auth.users (id) on delete set null,
    acceptance_reason text check (acceptance_reason is null or char_length(acceptance_reason) <= 2000),
    acceptance_by uuid references auth.users (id) on delete set null,
    acceptance_at timestamptz,
    -- Handover (M17.05).
    handover_notes text check (handover_notes is null or char_length(handover_notes) <= 10000),
    handover_receiver uuid references auth.users (id) on delete set null,
    handover_status text not null default 'not_sent' check (handover_status in ('not_sent', 'sent', 'accepted', 'question')),
    handover_question text check (handover_question is null or char_length(handover_question) <= 2000),
    handover_sent_at timestamptz,
    handover_answered_at timestamptz,
    updated_at timestamptz not null default now()
);
create trigger project_closures_updated_at before update on public.project_closures for each row execute function public.set_updated_at();
create trigger project_closures_company before insert or update on public.project_closures for each row execute function public.check_project_company();

-- The answers are written by the respond functions only; the PM changes everything else while the project is open.
create or replace function public.guard_closure()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    if coalesce(current_setting('hourswise.closure_answer', true), '') = 'on' then return new; end if;
    if (select auth.uid()) is null then return new; end if;
    if tg_op = 'UPDATE' and (
        new.acceptance_by is distinct from old.acceptance_by or new.acceptance_at is distinct from old.acceptance_at
        or (new.acceptance_status in ('accepted', 'rejected') and new.acceptance_status is distinct from old.acceptance_status)
        or new.handover_answered_at is distinct from old.handover_answered_at
        or (new.handover_status in ('accepted', 'question') and new.handover_status is distinct from old.handover_status)
    ) then
        raise exception 'not_allowed' using errcode = '42501';
    end if;
    return new;
end;
$$;
create trigger project_closures_guard before insert or update on public.project_closures for each row execute function public.guard_closure();
revoke execute on function public.guard_closure() from public, anon, authenticated;

alter table public.project_closures enable row level security;
create policy "project_closures: team read" on public.project_closures for select to authenticated
    using (public.is_company_member(company_id) and public.can_view_project(project_id));
create policy "project_closures: pm start" on public.project_closures for insert to authenticated
    with check (public.can_manage_project(project_id));
create policy "project_closures: pm change" on public.project_closures for update to authenticated
    using (public.can_manage_project(project_id)) with check (public.can_manage_project(project_id));

create table public.closure_exceptions (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    -- The checklist item it accepts, e.g. "defect:<id>".
    item_key text not null check (char_length(item_key) <= 200),
    item_title text not null check (char_length(item_title) <= 300),
    reason text not null check (char_length(trim(reason)) between 1 and 2000),
    impact text not null check (char_length(trim(impact)) between 1 and 2000),
    client_facing boolean not null default false,
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    unique (project_id, item_key)
);
create trigger closure_exceptions_company before insert or update on public.closure_exceptions for each row execute function public.check_project_company();
alter table public.closure_exceptions enable row level security;
create policy "closure_exceptions: team read" on public.closure_exceptions for select to authenticated
    using (public.is_company_member(company_id) and public.can_view_project(project_id));
create policy "closure_exceptions: pm add" on public.closure_exceptions for insert to authenticated with check (public.can_manage_project(project_id));
create policy "closure_exceptions: pm change" on public.closure_exceptions for update to authenticated
    using (public.can_manage_project(project_id)) with check (public.can_manage_project(project_id));
create policy "closure_exceptions: pm remove" on public.closure_exceptions for delete to authenticated using (public.can_manage_project(project_id));

alter table public.action_items drop constraint action_items_subject_type_check;
alter table public.action_items add constraint action_items_subject_type_check
    check (subject_type is null or subject_type in ('change_request', 'baseline', 'sign_off', 'closure'));
alter table public.action_items drop constraint action_items_source_check;
alter table public.action_items add constraint action_items_source_check
    check (source in ('manual', 'meeting', 'task', 'risk', 'check_in', 'next_step', 'gaps', 'change_request', 'baseline', 'sign_off', 'closure'));

-- ---------------------------------------------------------------------------
-- 3. Answers: acceptance (internal Approver) and handover (internal receiver)
-- ---------------------------------------------------------------------------

-- An internal project's Approver accepts or rejects the closure (M17.04); client projects answer in the portal.
create or replace function public.respond_closure(p_project uuid, p_response text, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    c public.project_closures;
begin
    select * into c from public.project_closures where project_id = p_project for update;
    if c.project_id is null or c.acceptance_approver is distinct from (select auth.uid()) then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
    if c.acceptance_status <> 'pending' then return jsonb_build_object('ok', false, 'reason', 'answered'); end if;
    if p_response not in ('accepted', 'rejected') then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
    if p_response = 'rejected' and char_length(trim(coalesce(p_reason, ''))) = 0 then return jsonb_build_object('ok', false, 'reason', 'reason_needed'); end if;
    perform set_config('hourswise.closure_answer', 'on', true);
    update public.project_closures
       set acceptance_status = p_response, acceptance_reason = nullif(trim(coalesce(p_reason, '')), ''),
           acceptance_by = (select auth.uid()), acceptance_at = now()
     where project_id = p_project;
    perform set_config('hourswise.closure_answer', '', true);
    return jsonb_build_object('ok', true);
end;
$$;
revoke execute on function public.respond_closure(uuid, text, text) from public, anon;
grant execute on function public.respond_closure(uuid, text, text) to authenticated;

-- The receiving owner accepts the handover pack, or asks a question (M17.05). Works for team members and client users.
create or replace function public.respond_handover(p_project uuid, p_response text, p_question text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    c public.project_closures;
    who text;
begin
    select * into c from public.project_closures where project_id = p_project for update;
    if c.project_id is null or c.handover_receiver is distinct from (select auth.uid()) or c.handover_status = 'not_sent' then
        return jsonb_build_object('ok', false, 'reason', 'not_found');
    end if;
    if p_response not in ('accepted', 'question') then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
    if p_response = 'question' and char_length(trim(coalesce(p_question, ''))) = 0 then return jsonb_build_object('ok', false, 'reason', 'note_needed'); end if;
    perform set_config('hourswise.closure_answer', 'on', true);
    update public.project_closures
       set handover_status = p_response, handover_question = case when p_response = 'question' then left(trim(p_question), 2000) else handover_question end,
           handover_answered_at = now()
     where project_id = p_project;
    perform set_config('hourswise.closure_answer', '', true);
    select coalesce(full_name, email) into who from public.profiles where id = (select auth.uid());
    perform public.portal_tell_pms(p_project, 'handover_answer',
        who || case when p_response = 'accepted' then ' accepted the handover' else ' asked about the handover' end,
        case when p_response = 'question' then left(trim(p_question), 300) end, '/projects/' || p_project || '/closure');
    return jsonb_build_object('ok', true);
end;
$$;
revoke execute on function public.respond_handover(uuid, text, text) from public, anon;
grant execute on function public.respond_handover(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Close and reopen (M17.06)
-- ---------------------------------------------------------------------------

-- The checklist is checked by the app; the database insists on acceptance or a recorded reason.
create or replace function public.close_project(p_project uuid, p_without_acceptance text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    c public.project_closures;
begin
    if not public.can_manage_project(p_project) then return jsonb_build_object('ok', false, 'reason', 'not_allowed'); end if;
    select * into c from public.project_closures where project_id = p_project;
    if c.project_id is null then return jsonb_build_object('ok', false, 'reason', 'not_started'); end if;
    if c.acceptance_status <> 'accepted' and char_length(trim(coalesce(p_without_acceptance, ''))) = 0 then
        return jsonb_build_object('ok', false, 'reason', 'acceptance_needed');
    end if;
    update public.projects
       set status = 'closed', closed_at = now(), closed_by = (select auth.uid()),
           closed_without_acceptance = case when c.acceptance_status = 'accepted' then null else left(trim(p_without_acceptance), 1000) end
     where id = p_project;
    -- Open requests to the client about this project's closure stop.
    update public.action_items set status = 'cancelled' where project_id = p_project and status in ('open', 'waiting') and subject_type = 'closure';
    return jsonb_build_object('ok', true);
end;
$$;
revoke execute on function public.close_project(uuid, text) from public, anon;
grant execute on function public.close_project(uuid, text) to authenticated;

-- An Admin reopens a closed project with a reason; it counts toward the limit again, so there must be room.
create or replace function public.reopen_project(p_project uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    p public.projects;
    room integer;
begin
    select * into p from public.projects where id = p_project and deleted_at is null;
    if p.id is null or not public.is_company_admin(p.company_id) then return jsonb_build_object('ok', false, 'reason', 'not_allowed'); end if;
    if p.status <> 'closed' then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
    if char_length(trim(coalesce(p_reason, ''))) = 0 then return jsonb_build_object('ok', false, 'reason', 'reason_needed'); end if;
    room := public.active_project_room(p.company_id);
    if room is not null and room <= 0 then return jsonb_build_object('ok', false, 'reason', 'limit'); end if;
    update public.projects set status = 'active', reopened_at = now(), reopen_reason = left(trim(p_reason), 1000) where id = p_project;
    return jsonb_build_object('ok', true);
end;
$$;
revoke execute on function public.reopen_project(uuid, text) from public, anon;
grant execute on function public.reopen_project(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. The portal: the final record, acceptance and the handover pack for client users
-- ---------------------------------------------------------------------------

create or replace function public.portal_closure(p_project uuid, p_as uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    viewer uuid := public.portal_viewer(p_project, p_as);
    c public.project_closures;
    p public.projects;
begin
    if viewer is null then return null; end if;
    select * into c from public.project_closures where project_id = p_project;
    select * into p from public.projects where id = p_project;
    if c.project_id is null then return null; end if;
    return jsonb_build_object(
        'closedAt', p.closed_at,
        'summary', case when c.acceptance_status <> 'not_sent' or p.status = 'closed' then c.client_summary end,
        'acceptance', c.acceptance_status,
        'exceptions', coalesce((select jsonb_agg(jsonb_build_object('title', e.item_title, 'reason', e.reason, 'impact', e.impact) order by e.created_at)
                from public.closure_exceptions e where e.project_id = p_project and e.client_facing), '[]'::jsonb),
        'handover', case when c.handover_receiver = viewer and c.handover_status <> 'not_sent' then jsonb_build_object(
                'status', c.handover_status, 'notes', c.handover_notes, 'question', c.handover_question, 'sentAt', c.handover_sent_at) end
    );
end;
$$;
revoke execute on function public.portal_closure(uuid, uuid) from public, anon;
grant execute on function public.portal_closure(uuid, uuid) to authenticated;

-- The client's answer to a closure acceptance request is recorded on the closure (M17.04).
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
    elsif a.subject_type = 'sign_off' then
        update public.sign_offs
        set status = case p_response when 'approved' then 'approved' else 'rejected' end,
            response_by = me, response_at = now(), response_reason = nullif(trim(coalesce(p_reason, '')), '')
        where id = a.subject_id and status = 'sent' and version = a.subject_version;
    elsif a.subject_type = 'closure' then
        perform set_config('hourswise.closure_answer', 'on', true);
        update public.project_closures
        set acceptance_status = case p_response when 'approved' then 'accepted' else 'rejected' end,
            acceptance_by = me, acceptance_at = now(), acceptance_reason = nullif(trim(coalesce(p_reason, '')), '')
        where project_id = a.project_id and acceptance_status = 'pending' and acceptance_version = a.subject_version;
        perform set_config('hourswise.closure_answer', '', true);
    end if;
    perform set_config('hourswise.portal', '', true);
    perform public.portal_tell_pms(a.project_id, 'client_responded',
        who || case p_response when 'approved' then ' approved: ' when 'acknowledged' then ' acknowledged: ' else ' rejected: ' end || a.title,
        nullif(trim(coalesce(p_reason, '')), ''), '/projects/' || a.project_id || '/team/actions');
    return jsonb_build_object('ok', true);
end;
$$;
