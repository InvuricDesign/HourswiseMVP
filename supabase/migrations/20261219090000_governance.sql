-- Spec D Part 2: Governance and Communication (M13). Project governance overrides, escalations, digests,
-- stakeholders and the project's message log.

-- ---------------------------------------------------------------------------
-- 1. Project governance (M13.01): overrides of the workspace defaults, read with resolveGovernance.
--    { digests?: { <audience>: { mode, day } }, escalationDays?, escalateTo?: { mode: 'executives'|'chosen', userIds }, paused? }
-- ---------------------------------------------------------------------------
alter table public.projects add column governance jsonb not null default '{}'::jsonb
    check (jsonb_typeof(governance) = 'object');

-- ---------------------------------------------------------------------------
-- 2. Escalations (M13.03). Hourswise never escalates on its own: every row is sent by a PM.
-- ---------------------------------------------------------------------------
create table public.escalations (
    id uuid primary key default gen_random_uuid(),
    company_id uuid not null references public.companies (id) on delete cascade,
    project_id uuid not null references public.projects (id) on delete cascade,
    kind text not null check (kind in ('client', 'internal')),
    action_item_id uuid references public.action_items (id) on delete cascade,
    risk_id uuid references public.project_risks (id) on delete cascade,
    recipients uuid[] not null check (cardinality(recipients) between 1 and 30),
    message text not null check (char_length(trim(message)) between 1 and 4000),
    round integer not null default 1 check (round >= 1),
    days_overdue integer,
    sent_by uuid not null references auth.users (id) on delete cascade,
    sent_at timestamptz not null default now(),
    check ((action_item_id is not null) or (risk_id is not null))
);
create index escalations_project_idx on public.escalations (project_id, sent_at desc);
create index escalations_action_idx on public.escalations (action_item_id) where action_item_id is not null;
alter table public.escalations enable row level security;
create policy "escalations: team reads" on public.escalations for select to authenticated
    using (public.can_view_project(project_id));
create policy "escalations: PM sends" on public.escalations for insert to authenticated
    with check (public.can_manage_project(project_id) and sent_by = (select auth.uid())
                and company_id = (select p.company_id from public.projects p where p.id = project_id));

alter table public.action_items
    add column escalated_at timestamptz,
    add column escalation_round integer not null default 0,
    add column client_followup text check (client_followup is null or char_length(client_followup) <= 2000),
    add column client_followup_by uuid references auth.users (id) on delete set null,
    add column client_followup_at timestamptz;

-- The escalation is recorded on the client action, so the portal can show it to the Client Executive.
create or replace function public.mark_escalated()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    if new.action_item_id is not null then
        update public.action_items set escalated_at = new.sent_at, escalation_round = greatest(escalation_round, new.round)
        where id = new.action_item_id;
    end if;
    return new;
end;
$$;
revoke execute on function public.mark_escalated() from public, anon, authenticated;
create trigger escalations_mark after insert on public.escalations for each row execute function public.mark_escalated();

-- The client's follow up note joins the fields only the portal writes.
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
        if (tg_op = 'INSERT' and (new.response is not null or new.submitted_at is not null or new.client_followup is not null))
           or (tg_op = 'UPDATE' and (new.response, new.responded_by, new.answers, new.submitted_at, new.shared_link, new.client_note, new.document_ids,
                                     new.client_followup, new.client_followup_by, new.client_followup_at)
                is distinct from (old.response, old.responded_by, old.answers, old.submitted_at, old.shared_link, old.client_note, old.document_ids,
                                  old.client_followup, old.client_followup_by, old.client_followup_at)) then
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
revoke execute on function public.guard_action_item() from public, anon, authenticated;

-- Add a note (M13.03): the owner or a Client Executive answers an escalation ("Following up today").
create or replace function public.portal_add_note(p_action uuid, p_note text)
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
    if a.id is null or not public.portal_can_see(a.project_id, me)
       or (a.owner_id is distinct from me and not public.portal_is_executive(a.project_id, me)) then
        return jsonb_build_object('ok', false, 'reason', 'not_found');
    end if;
    if char_length(trim(coalesce(p_note, ''))) = 0 then return jsonb_build_object('ok', false, 'reason', 'note_needed'); end if;
    if a.status not in ('open', 'waiting') then return jsonb_build_object('ok', false, 'reason', 'answered'); end if;
    select coalesce(full_name, email) into who from public.profiles where id = me;
    perform set_config('hourswise.portal', 'on', true);
    update public.action_items set client_followup = left(trim(p_note), 2000), client_followup_by = me, client_followup_at = now() where id = a.id;
    perform set_config('hourswise.portal', '', true);
    perform public.portal_tell_pms(a.project_id, 'client_followup', who || ' added a note: ' || a.title, left(trim(p_note), 500),
        '/projects/' || a.project_id || '/team/actions?action=' || a.id);
    return jsonb_build_object('ok', true);
end;
$$;
revoke execute on function public.portal_add_note(uuid, text) from public, anon;
grant execute on function public.portal_add_note(uuid, text) to authenticated;

-- The portal's actions now carry the escalation and the follow up note.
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
            'documents', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'title', d.title)), '[]'::jsonb) from public.documents d where d.id = any (a.document_ids) and d.deleted_at is null),
            'escalatedAt', a.escalated_at, 'escalationRound', a.escalation_round,
            'escalatedToMe', exists (select 1 from public.escalations e where e.action_item_id = a.id and viewer = any (e.recipients)),
            'followUp', a.client_followup, 'followUpAt', a.client_followup_at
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
revoke execute on function public.portal_actions(uuid, uuid, uuid) from public, anon;
grant execute on function public.portal_actions(uuid, uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Stakeholders (M13.04): external contacts without a login, and a note on anyone's role in decisions.
-- ---------------------------------------------------------------------------
create table public.project_stakeholders (
    id uuid primary key default gen_random_uuid(),
    company_id uuid not null references public.companies (id) on delete cascade,
    project_id uuid not null references public.projects (id) on delete cascade,
    name text not null check (char_length(trim(name)) between 1 and 160),
    email text check (email is null or (char_length(email) <= 254 and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
    organisation text check (organisation is null or char_length(organisation) <= 160),
    role text check (role is null or char_length(role) <= 120),
    note text check (note is null or char_length(note) <= 500),
    timezone text check (timezone is null or char_length(timezone) <= 64),
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now()
);
create index project_stakeholders_project_idx on public.project_stakeholders (project_id);
alter table public.project_stakeholders enable row level security;
create policy "project_stakeholders: team reads" on public.project_stakeholders for select to authenticated using (public.can_view_project(project_id));
create policy "project_stakeholders: PM adds" on public.project_stakeholders for insert to authenticated
    with check (public.can_manage_project(project_id) and company_id = (select p.company_id from public.projects p where p.id = project_id));
create policy "project_stakeholders: PM edits" on public.project_stakeholders for update to authenticated
    using (public.can_manage_project(project_id)) with check (public.can_manage_project(project_id));
create policy "project_stakeholders: PM removes" on public.project_stakeholders for delete to authenticated using (public.can_manage_project(project_id));

create table public.project_stakeholder_notes (
    project_id uuid not null references public.projects (id) on delete cascade,
    user_id uuid not null references auth.users (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    note text not null check (char_length(trim(note)) between 1 and 500),
    updated_at timestamptz not null default now(),
    primary key (project_id, user_id)
);
alter table public.project_stakeholder_notes enable row level security;
create policy "stakeholder_notes: team reads" on public.project_stakeholder_notes for select to authenticated using (public.can_view_project(project_id));
create policy "stakeholder_notes: PM writes" on public.project_stakeholder_notes for insert to authenticated
    with check (public.can_manage_project(project_id) and company_id = (select p.company_id from public.projects p where p.id = project_id));
create policy "stakeholder_notes: PM edits" on public.project_stakeholder_notes for update to authenticated
    using (public.can_manage_project(project_id)) with check (public.can_manage_project(project_id));
create policy "stakeholder_notes: PM removes" on public.project_stakeholder_notes for delete to authenticated using (public.can_manage_project(project_id));

-- ---------------------------------------------------------------------------
-- 4. Messages (M13.05) and meetings sent from Hourswise (M13.06): the project's communication log.
-- ---------------------------------------------------------------------------
create table public.project_messages (
    id uuid primary key default gen_random_uuid(),
    company_id uuid not null references public.companies (id) on delete cascade,
    project_id uuid not null references public.projects (id) on delete cascade,
    kind text not null default 'message' check (kind in ('message', 'meeting_invite')),
    purpose text not null check (purpose in ('status_update', 'request', 'reminder', 'delay_notice', 'other', 'meeting')),
    subject text not null check (char_length(trim(subject)) between 1 and 200),
    body text not null check (char_length(body) between 1 and 20000),
    recipients jsonb not null default '[]'::jsonb check (jsonb_typeof(recipients) = 'array'),
    channel text not null check (channel in ('email', 'outside')),
    delivery text not null default 'sent' check (delivery in ('sent', 'logged', 'partly_failed', 'failed', 'recorded')),
    occurred_on date not null default current_date,
    ai_drafted boolean not null default false,
    log_entry_id uuid references public.project_log_entries (id) on delete set null,
    created_by uuid not null references auth.users (id) on delete cascade,
    created_at timestamptz not null default now()
);
create index project_messages_project_idx on public.project_messages (project_id, created_at desc);
alter table public.project_messages enable row level security;
create policy "project_messages: team reads" on public.project_messages for select to authenticated using (public.can_view_project(project_id));
create policy "project_messages: PM writes" on public.project_messages for insert to authenticated
    with check (public.can_manage_project(project_id) and created_by = (select auth.uid())
                and company_id = (select p.company_id from public.projects p where p.id = project_id));
create policy "project_messages: PM removes" on public.project_messages for delete to authenticated using (public.can_manage_project(project_id));

-- ---------------------------------------------------------------------------
-- 5. Digests (M13.02): who unsubscribed, and what was sent (so nothing goes twice and "nothing new" is skipped).
-- ---------------------------------------------------------------------------
create table public.digest_unsubscribes (
    company_id uuid not null references public.companies (id) on delete cascade,
    user_id uuid not null references auth.users (id) on delete cascade,
    created_at timestamptz not null default now(),
    primary key (company_id, user_id)
);
alter table public.digest_unsubscribes enable row level security;
create policy "digest_unsubscribes: own" on public.digest_unsubscribes for select to authenticated using (user_id = (select auth.uid()));
create policy "digest_unsubscribes: own add" on public.digest_unsubscribes for insert to authenticated with check (user_id = (select auth.uid()));
create policy "digest_unsubscribes: own remove" on public.digest_unsubscribes for delete to authenticated using (user_id = (select auth.uid()));

-- Written only by the scheduled job (service role): no policies for people.
create table public.digest_runs (
    id uuid primary key default gen_random_uuid(),
    company_id uuid not null references public.companies (id) on delete cascade,
    user_id uuid not null references auth.users (id) on delete cascade,
    audience text not null check (audience in ('teamMembers', 'clientProjectMembers', 'leadership', 'clientExecutives')),
    scope text not null,
    period text not null,
    signature text not null,
    sent boolean not null,
    created_at timestamptz not null default now(),
    unique (company_id, user_id, audience, scope, period)
);
create index digest_runs_last_idx on public.digest_runs (company_id, user_id, audience, scope, created_at desc);
alter table public.digest_runs enable row level security;
