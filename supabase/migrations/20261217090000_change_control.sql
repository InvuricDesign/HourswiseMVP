-- Spec C Part 5: change control (M11) and the AI risk scan (M10.05).
--
-- A change request is internal until it is sent to the client. Its cost change is money, so it
-- lives in its own table that only budget holders read (8 Dec 2026 budget rule). The client's
-- answer is written only by respond_change_request (the portal, Spec D), never by the PM.

-- ---------------------------------------------------------------------------
-- 1. Change requests (M11.01 to M11.07)
-- ---------------------------------------------------------------------------

create table public.change_requests (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    number integer not null,
    title text not null check (char_length(trim(title)) between 1 and 200),
    description text check (description is null or char_length(description) <= 5000),
    requested_by_user uuid references auth.users (id) on delete set null,
    requested_by_name text check (requested_by_name is null or char_length(requested_by_name) <= 160),
    requested_on date not null default current_date,
    reason text check (reason is null or char_length(reason) <= 2000),
    types text[] not null default '{}' check (types <@ array['scope', 'schedule', 'cost', 'people']::text[]),
    source text not null default 'manual' check (source in ('manual', 'plan', 'document', 'meeting', 'portal')),
    source_document_id uuid references public.documents (id) on delete set null,
    source_log_entry_id uuid references public.project_log_entries (id) on delete set null,
    -- Scope note, plan changes (add, move, remove), effort, people and requirements; checked by the server.
    impact jsonb not null default '{}'::jsonb,
    -- Plan items the request touches, for "This may duplicate CR-04".
    affected_item_ids uuid[] not null default '{}',
    -- Working days the plan end moves when applied, worked out from the preview (not AI).
    end_effect_days integer,
    status text not null default 'captured' check (status in (
        'captured', 'assessed', 'proceeding', 'rejected', 'deferred', 'sent', 'approved', 'acknowledged', 'client_rejected', 'applied')),
    decided_by uuid references auth.users (id) on delete set null,
    decided_at timestamptz,
    decision_reason text check (decision_reason is null or char_length(decision_reason) <= 2000),
    defer_until date,
    -- Raised by one each time the request is revised after the client said no.
    version integer not null default 1 check (version >= 1),
    send_kind text check (send_kind is null or send_kind in ('acknowledge', 'approve')),
    sent_version integer,
    sent_at timestamptz,
    sent_by uuid references auth.users (id) on delete set null,
    recipients uuid[] not null default '{}',
    due_on date,
    show_cost boolean not null default false,
    client_summary text check (client_summary is null or char_length(client_summary) <= 5000),
    response text check (response is null or response in ('approved', 'acknowledged', 'rejected')),
    response_by uuid references auth.users (id) on delete set null,
    response_version integer,
    response_at timestamptz,
    response_reason text check (response_reason is null or char_length(response_reason) <= 2000),
    applied_at timestamptz,
    applied_by uuid references auth.users (id) on delete set null,
    baseline_version integer,
    -- How it was agreed: approved or acknowledged in Hourswise, or outside (who, how, when, attachment).
    agreed jsonb,
    created_item_ids uuid[] not null default '{}',
    broadcast_at timestamptz,
    attachments jsonb not null default '[]'::jsonb,
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (project_id, number),
    check (requested_by_user is not null or char_length(trim(coalesce(requested_by_name, ''))) > 0),
    check (status <> 'rejected' or char_length(trim(coalesce(decision_reason, ''))) > 0),
    check (status <> 'deferred' or defer_until is not null),
    check (status <> 'applied' or (baseline_version is not null and agreed is not null))
);
create index change_requests_project_idx on public.change_requests (project_id, status);
create index change_requests_deferred_idx on public.change_requests (defer_until) where status = 'deferred';
create trigger change_requests_updated_at before update on public.change_requests for each row execute function public.set_updated_at();
create trigger change_requests_company before insert or update on public.change_requests for each row execute function public.check_project_company();

create or replace function public.number_change_request()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    perform pg_advisory_xact_lock(hashtext('cr:' || new.project_id::text));
    select coalesce(max(number), 0) + 1 into new.number from public.change_requests where project_id = new.project_id;
    return new;
end;
$$;
create trigger change_requests_number before insert on public.change_requests for each row execute function public.number_change_request();
revoke execute on function public.number_change_request() from public, anon, authenticated;

-- Only the PM (or an Admin) moves a request through its lifecycle; only the client answers it;
-- an applied request is final apart from its broadcast.
create or replace function public.guard_change_request()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    if (select auth.uid()) is null then
        return new;
    end if;
    if tg_op = 'INSERT' then
        if new.status <> 'captured' or new.response is not null or new.applied_at is not null then
            raise exception 'starts_captured' using errcode = '42501';
        end if;
        return new;
    end if;
    if (new.response, new.response_by, new.response_version, new.response_at, new.response_reason)
       is distinct from (old.response, old.response_by, old.response_version, old.response_at, old.response_reason)
       and coalesce(current_setting('hourswise.cr_response', true), '') <> 'on' then
        raise exception 'client_only' using errcode = '42501';
    end if;
    if new.status is distinct from old.status and not public.can_manage_project(new.project_id)
       and coalesce(current_setting('hourswise.cr_response', true), '') <> 'on' then
        raise exception 'pm_only' using errcode = '42501';
    end if;
    if old.status = 'applied' and (to_jsonb(new) - 'broadcast_at' - 'updated_at') is distinct from (to_jsonb(old) - 'broadcast_at' - 'updated_at') then
        raise exception 'applied_final' using errcode = '42501';
    end if;
    return new;
end;
$$;
create trigger change_requests_guard before insert or update on public.change_requests for each row execute function public.guard_change_request();

alter table public.change_requests enable row level security;
-- Internal only: client users get the client facing summary through the portal (Spec D), not this table.
create policy "change_requests: internal read" on public.change_requests for select to authenticated
    using (public.is_company_member(company_id) and public.can_view_project(project_id));
create policy "change_requests: team capture" on public.change_requests for insert to authenticated
    with check (public.can_work_on_project(project_id) and created_by = (select auth.uid()));
create policy "change_requests: pm or author change" on public.change_requests for update to authenticated
    using (public.can_work_on_project(project_id)
           and (public.can_manage_project(project_id) or (created_by = (select auth.uid()) and status in ('captured', 'assessed'))))
    with check (public.can_work_on_project(project_id));
create policy "change_requests: pm or author remove captured" on public.change_requests for delete to authenticated
    using (public.can_work_on_project(project_id) and status = 'captured'
           and (public.can_manage_project(project_id) or created_by = (select auth.uid())));

-- The cost change is money: only people who can see the project budget read or write it.
create table public.change_request_costs (
    change_request_id uuid primary key references public.change_requests (id) on delete cascade,
    project_id uuid not null references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    amount numeric(14, 2) not null,
    currency text check (currency is null or currency ~ '^[A-Z]{3}$'),
    note text check (note is null or char_length(note) <= 200),
    updated_by uuid references auth.users (id) on delete set null,
    updated_at timestamptz not null default now()
);
create trigger change_request_costs_company before insert or update on public.change_request_costs for each row execute function public.check_project_company();
create or replace function public.check_change_cost()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    if not exists (select 1 from public.change_requests c where c.id = new.change_request_id and c.project_id = new.project_id) then
        raise exception 'wrong_project' using errcode = '23514';
    end if;
    if exists (select 1 from public.change_requests c where c.id = new.change_request_id and c.status = 'applied') then
        raise exception 'applied_final' using errcode = '42501';
    end if;
    return new;
end;
$$;
create trigger change_request_costs_check before insert or update on public.change_request_costs for each row execute function public.check_change_cost();
alter table public.change_request_costs enable row level security;
create policy "change_request_costs: budget holders read" on public.change_request_costs for select to authenticated
    using (public.can_see_budget(project_id));
create policy "change_request_costs: budget holders write" on public.change_request_costs for insert to authenticated
    with check (public.can_see_budget(project_id) and public.can_work_on_project(project_id));
create policy "change_request_costs: budget holders change" on public.change_request_costs for update to authenticated
    using (public.can_see_budget(project_id) and public.can_work_on_project(project_id))
    with check (public.can_see_budget(project_id) and public.can_work_on_project(project_id));
create policy "change_request_costs: budget holders clear" on public.change_request_costs for delete to authenticated
    using (public.can_see_budget(project_id) and public.can_work_on_project(project_id));

-- The client's answer (M11.04): a client user the request was sent to answers the exact version
-- they saw. Approve requests are approved or rejected; Acknowledge requests are acknowledged.
create or replace function public.respond_change_request(p_change uuid, p_version integer, p_response text, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    cr public.change_requests;
    me uuid := (select auth.uid());
begin
    select * into cr from public.change_requests where id = p_change for update;
    if cr.id is null or me is null or not (me = any (cr.recipients)) or not exists (
        select 1 from public.project_members pm where pm.project_id = cr.project_id and pm.user_id = me and pm.role = 'client') then
        return jsonb_build_object('ok', false, 'reason', 'not_found');
    end if;
    if cr.status <> 'sent' then
        return jsonb_build_object('ok', false, 'reason', 'not_waiting');
    end if;
    if p_version is distinct from cr.sent_version then
        return jsonb_build_object('ok', false, 'reason', 'old_version');
    end if;
    if (cr.send_kind = 'approve' and p_response not in ('approved', 'rejected'))
       or (cr.send_kind = 'acknowledge' and p_response <> 'acknowledged') then
        return jsonb_build_object('ok', false, 'reason', 'invalid');
    end if;
    if p_response = 'rejected' and char_length(trim(coalesce(p_reason, ''))) = 0 then
        return jsonb_build_object('ok', false, 'reason', 'reason_needed');
    end if;
    perform set_config('hourswise.cr_response', 'on', true);
    update public.change_requests
    set response = p_response, response_by = me, response_version = p_version, response_at = now(),
        response_reason = nullif(trim(coalesce(p_reason, '')), ''),
        status = case p_response when 'approved' then 'approved' when 'acknowledged' then 'acknowledged' else 'client_rejected' end
    where id = p_change;
    perform set_config('hourswise.cr_response', '', true);
    return jsonb_build_object('ok', true);
end;
$$;
revoke execute on function public.respond_change_request(uuid, integer, text, text) from public, anon;
grant execute on function public.respond_change_request(uuid, integer, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Baselines saved by an applied change request (M11.05)
-- ---------------------------------------------------------------------------

alter table public.plan_baselines add column change_request_id uuid references public.change_requests (id) on delete set null;

create or replace function public.save_baseline(target_project uuid, snapshot jsonb, baseline_kind text, record jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    company uuid;
    next_version integer;
    agreed_user uuid := nullif(record ->> 'agreedByUser', '')::uuid;
    cr_id uuid := nullif(record ->> 'changeRequestId', '')::uuid;
    cr_status text;
    outside_complete boolean := coalesce(trim(record ->> 'reason'), '') <> ''
        and coalesce(record ->> 'agreedHow', '') in ('email', 'call', 'meeting', 'other')
        and coalesce(record ->> 'agreedOn', '') <> ''
        and (agreed_user is not null or coalesce(trim(record ->> 'agreedByName'), '') <> '');
begin
    select p.company_id into company from public.projects p where p.id = target_project;
    if company is null then
        return jsonb_build_object('ok', false, 'reason', 'not_found');
    end if;
    if not public.can_manage_project(target_project) then
        return jsonb_build_object('ok', false, 'reason', 'not_pm');
    end if;
    if baseline_kind not in ('approval', 'apply_now', 'change_request') then
        return jsonb_build_object('ok', false, 'reason', 'invalid');
    end if;
    if baseline_kind = 'apply_now' and not outside_complete then
        return jsonb_build_object('ok', false, 'reason', 'record_incomplete');
    end if;
    if baseline_kind = 'change_request' then
        select c.status into cr_status from public.change_requests c where c.id = cr_id and c.project_id = target_project;
        -- Approved or acknowledged in Hourswise, or agreed outside with the full record.
        if cr_status is null or cr_status in ('applied', 'rejected', 'client_rejected', 'deferred')
           or (cr_status not in ('approved', 'acknowledged') and not outside_complete) then
            return jsonb_build_object('ok', false, 'reason', 'record_incomplete');
        end if;
    elsif cr_id is not null then
        return jsonb_build_object('ok', false, 'reason', 'invalid');
    end if;
    if agreed_user is not null and not exists (
        select 1 from public.project_members pm where pm.project_id = target_project and pm.user_id = agreed_user) then
        return jsonb_build_object('ok', false, 'reason', 'invalid');
    end if;
    perform pg_advisory_xact_lock(hashtext('baseline:' || target_project::text));
    select coalesce(max(b.version), 0) + 1 into next_version from public.plan_baselines b where b.project_id = target_project;
    if baseline_kind <> 'approval' and next_version = 1 then
        return jsonb_build_object('ok', false, 'reason', 'no_baseline');
    end if;
    insert into public.plan_baselines (project_id, company_id, version, snapshot, approved_by, kind, reason,
                                       agreed_by_user, agreed_by_name, agreed_how, agreed_on, attachment_path, changes, change_request_id)
    values (target_project, company, next_version, snapshot, (select auth.uid()), baseline_kind,
            nullif(trim(record ->> 'reason'), ''),
            agreed_user,
            nullif(trim(record ->> 'agreedByName'), ''),
            nullif(record ->> 'agreedHow', ''),
            nullif(record ->> 'agreedOn', '')::date,
            nullif(record ->> 'attachmentPath', ''),
            coalesce(record -> 'changes', '[]'::jsonb),
            cr_id);
    return jsonb_build_object('ok', true, 'version', next_version);
end;
$$;
revoke execute on function public.save_baseline(uuid, jsonb, text, jsonb) from public, anon;
grant execute on function public.save_baseline(uuid, jsonb, text, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. AI risk scan (M10.05)
-- ---------------------------------------------------------------------------

create table public.risk_scans (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    -- The facts the scan read, and their fingerprint: the same facts give the same scan without AI.
    facts_hash text not null,
    facts jsonb not null default '[]'::jsonb,
    suggestions jsonb not null default '[]'::jsonb,
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now()
);
create index risk_scans_project_idx on public.risk_scans (project_id, created_at desc);
create trigger risk_scans_company before insert or update on public.risk_scans for each row execute function public.check_project_company();

-- A dismissed suggestion is not suggested again while the facts behind it read the same.
create table public.risk_scan_dismissals (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    signature text not null,
    title text not null check (char_length(title) <= 300),
    reason text check (reason is null or char_length(reason) <= 1000),
    dismissed_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    unique (project_id, signature)
);
create trigger risk_scan_dismissals_company before insert or update on public.risk_scan_dismissals for each row execute function public.check_project_company();

alter table public.risk_scans enable row level security;
alter table public.risk_scan_dismissals enable row level security;
create policy "risk_scans: pm read" on public.risk_scans for select to authenticated using (public.can_manage_project(project_id));
create policy "risk_scans: pm add" on public.risk_scans for insert to authenticated
    with check (public.can_manage_project(project_id) and created_by = (select auth.uid()));
create policy "risk_scans: pm change" on public.risk_scans for update to authenticated
    using (public.can_manage_project(project_id)) with check (public.can_manage_project(project_id));
create policy "risk_scan_dismissals: pm read" on public.risk_scan_dismissals for select to authenticated using (public.can_manage_project(project_id));
create policy "risk_scan_dismissals: pm add" on public.risk_scan_dismissals for insert to authenticated
    with check (public.can_manage_project(project_id) and dismissed_by = (select auth.uid()));
