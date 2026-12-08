-- Spec D Part 3: quality and testing (M16).
--
-- Defects, completion evidence, demos, test plans and UAT sign off live here so "done" means proven done.
-- Client users never read these tables: the portal_* functions at the end return what a client may see
-- (demos shared with them, defects their organisation reported) and take their feedback, defects and sign off.

-- ---------------------------------------------------------------------------
-- 1. Evidence for Done (M16.02): a project setting, default Deliverables only
-- ---------------------------------------------------------------------------

alter table public.projects
    add column evidence_rule text not null default 'deliverables' check (evidence_rule in ('off', 'deliverables', 'all'));

create or replace function public.set_evidence_rule(p_project uuid, p_rule text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
    if not public.can_manage_project(p_project) then return jsonb_build_object('ok', false, 'reason', 'not_allowed'); end if;
    if p_rule not in ('off', 'deliverables', 'all') then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
    update public.projects set evidence_rule = p_rule where id = p_project;
    return jsonb_build_object('ok', true);
end;
$$;
revoke execute on function public.set_evidence_rule(uuid, text) from public, anon;
grant execute on function public.set_evidence_rule(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Demos (M16.03) and the client's feedback
-- ---------------------------------------------------------------------------

create table public.demos (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    plan_item_id uuid references public.plan_items (id) on delete set null,
    title text not null check (char_length(trim(title)) between 1 and 200),
    link text check (link is null or char_length(link) <= 1000),
    file_path text,
    file_name text check (file_name is null or char_length(file_name) <= 300),
    notes text check (notes is null or char_length(notes) <= 4000),
    shared_with uuid[] not null default '{}',
    shared_at timestamptz,
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    check (link is not null or file_path is not null)
);
create index demos_project_idx on public.demos (project_id, created_at desc);
create trigger demos_updated_at before update on public.demos for each row execute function public.set_updated_at();
create trigger demos_company before insert or update on public.demos for each row execute function public.check_project_company();
alter table public.demos enable row level security;
create policy "demos: internal read" on public.demos for select to authenticated
    using (public.is_company_member(company_id) and public.can_view_project(project_id));
create policy "demos: pm add" on public.demos for insert to authenticated with check (public.can_manage_project(project_id));
create policy "demos: pm change" on public.demos for update to authenticated
    using (public.can_manage_project(project_id)) with check (public.can_manage_project(project_id));
create policy "demos: pm remove" on public.demos for delete to authenticated using (public.can_manage_project(project_id));

create table public.demo_feedback (
    id uuid primary key default gen_random_uuid(),
    demo_id uuid not null references public.demos (id) on delete cascade,
    project_id uuid not null references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    author_id uuid references auth.users (id) on delete set null,
    body text not null check (char_length(trim(body)) between 1 and 4000),
    -- What the PM made of it: noted, or turned into a defect or a change request (its id in outcome_id).
    outcome text check (outcome is null or outcome in ('noted', 'defect', 'change_request')),
    outcome_id uuid,
    outcome_by uuid references auth.users (id) on delete set null,
    outcome_at timestamptz,
    created_at timestamptz not null default now()
);
create index demo_feedback_demo_idx on public.demo_feedback (demo_id, created_at);
create trigger demo_feedback_company before insert or update on public.demo_feedback for each row execute function public.check_project_company();
alter table public.demo_feedback enable row level security;
create policy "demo_feedback: internal read" on public.demo_feedback for select to authenticated
    using (public.is_company_member(company_id) and public.can_view_project(project_id));
-- Feedback is written by the portal function only; the PM records what was done with it.
create policy "demo_feedback: pm outcome" on public.demo_feedback for update to authenticated
    using (public.can_manage_project(project_id)) with check (public.can_manage_project(project_id));

-- ---------------------------------------------------------------------------
-- 3. Test plans (M16.04): cases per deliverable, runs with one result per case
-- ---------------------------------------------------------------------------

create table public.test_cases (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    plan_item_id uuid not null references public.plan_items (id) on delete cascade,
    title text not null check (char_length(trim(title)) between 1 and 300),
    steps text check (steps is null or char_length(steps) <= 4000),
    expected text check (expected is null or char_length(expected) <= 2000),
    requirement_id uuid references public.project_requirements (id) on delete set null,
    origin text not null default 'manual' check (origin in ('manual', 'ai')),
    sort_order integer not null default 0,
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index test_cases_item_idx on public.test_cases (plan_item_id, sort_order);
create trigger test_cases_updated_at before update on public.test_cases for each row execute function public.set_updated_at();
create trigger test_cases_company before insert or update on public.test_cases for each row execute function public.check_project_company();
alter table public.test_cases enable row level security;
create policy "test_cases: internal read" on public.test_cases for select to authenticated
    using (public.is_company_member(company_id) and public.can_view_project(project_id));
create policy "test_cases: team add" on public.test_cases for insert to authenticated with check (public.can_work_on_project(project_id));
create policy "test_cases: team change" on public.test_cases for update to authenticated
    using (public.can_work_on_project(project_id)) with check (public.can_work_on_project(project_id));
create policy "test_cases: team remove" on public.test_cases for delete to authenticated using (public.can_work_on_project(project_id));

create table public.test_runs (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    plan_item_id uuid not null references public.plan_items (id) on delete cascade,
    run_by uuid references auth.users (id) on delete set null,
    passed integer not null default 0,
    failed integer not null default 0,
    blocked integer not null default 0,
    created_at timestamptz not null default now()
);
create index test_runs_item_idx on public.test_runs (plan_item_id, created_at desc);
create trigger test_runs_company before insert or update on public.test_runs for each row execute function public.check_project_company();
alter table public.test_runs enable row level security;
create policy "test_runs: internal read" on public.test_runs for select to authenticated
    using (public.is_company_member(company_id) and public.can_view_project(project_id));

create table public.test_results (
    id uuid primary key default gen_random_uuid(),
    run_id uuid not null references public.test_runs (id) on delete cascade,
    case_id uuid references public.test_cases (id) on delete set null,
    project_id uuid not null references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    -- The case as it was when run, so later edits don't rewrite history.
    title text not null,
    result text not null check (result in ('pass', 'fail', 'blocked')),
    note text check (note is null or char_length(note) <= 1000),
    defect_id uuid
);
create index test_results_run_idx on public.test_results (run_id);
alter table public.test_results enable row level security;
create policy "test_results: internal read" on public.test_results for select to authenticated
    using (public.is_company_member(company_id) and public.can_view_project(project_id));
create policy "test_results: team link defect" on public.test_results for update to authenticated
    using (public.can_work_on_project(project_id)) with check (public.can_work_on_project(project_id));

-- A run is recorded whole: every case of the deliverable gets Pass, Fail or Blocked, with the tester and date.
create or replace function public.record_test_run(p_item uuid, p_results jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    it public.plan_items;
    rid uuid;
    r jsonb;
    tc public.test_cases;
    n_pass integer := 0;
    n_fail integer := 0;
    n_blocked integer := 0;
begin
    select * into it from public.plan_items where id = p_item and review is null;
    if not found or not public.can_view_project(it.project_id) then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
    if not public.can_work_on_project(it.project_id) then return jsonb_build_object('ok', false, 'reason', 'read_only'); end if;
    if jsonb_typeof(p_results) <> 'array' or jsonb_array_length(p_results) = 0 then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
    insert into public.test_runs (project_id, company_id, plan_item_id, run_by) values (it.project_id, it.company_id, it.id, (select auth.uid()))
    returning id into rid;
    for r in select * from jsonb_array_elements(p_results) loop
        select * into tc from public.test_cases where id = (r->>'caseId')::uuid and plan_item_id = it.id;
        if not found then raise exception 'unknown_case' using errcode = '23514'; end if;
        if (r->>'result') not in ('pass', 'fail', 'blocked') then raise exception 'invalid_result' using errcode = '23514'; end if;
        insert into public.test_results (run_id, case_id, project_id, company_id, title, result, note)
        values (rid, tc.id, it.project_id, it.company_id, tc.title, r->>'result', nullif(left(trim(coalesce(r->>'note', '')), 1000), ''));
        if r->>'result' = 'pass' then n_pass := n_pass + 1; elsif r->>'result' = 'fail' then n_fail := n_fail + 1; else n_blocked := n_blocked + 1; end if;
    end loop;
    update public.test_runs set passed = n_pass, failed = n_fail, blocked = n_blocked where id = rid;
    return jsonb_build_object('ok', true, 'id', rid);
end;
$$;
revoke execute on function public.record_test_run(uuid, jsonb) from public, anon;
grant execute on function public.record_test_run(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. UAT sign off (M16.05): sent to client Approvers as an approve request
-- ---------------------------------------------------------------------------

create table public.sign_offs (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    plan_item_ids uuid[] not null check (cardinality(plan_item_ids) between 1 and 50),
    titles text[] not null default '{}',
    -- What the client saw: the test summary and open defects, as text.
    summary text not null check (char_length(summary) <= 5000),
    critical_open integer not null default 0,
    version integer not null default 1,
    status text not null default 'sent' check (status in ('sent', 'approved', 'rejected', 'withdrawn')),
    recipients uuid[] not null default '{}',
    response_by uuid references auth.users (id) on delete set null,
    response_at timestamptz,
    response_reason text check (response_reason is null or char_length(response_reason) <= 2000),
    sent_by uuid references auth.users (id) on delete set null,
    sent_at timestamptz not null default now()
);
create index sign_offs_project_idx on public.sign_offs (project_id, sent_at desc);
create trigger sign_offs_company before insert or update on public.sign_offs for each row execute function public.check_project_company();
alter table public.sign_offs enable row level security;
create policy "sign_offs: internal read" on public.sign_offs for select to authenticated
    using (public.is_company_member(company_id) and public.can_view_project(project_id));
create policy "sign_offs: pm send" on public.sign_offs for insert to authenticated
    with check (public.can_manage_project(project_id) and status = 'sent' and response_by is null);
-- The PM may only withdraw; the answer is written by portal_respond.
create policy "sign_offs: pm withdraw" on public.sign_offs for update to authenticated
    using (public.can_manage_project(project_id) and status = 'sent') with check (status = 'withdrawn');

alter table public.action_items drop constraint if exists action_items_subject_type_check;
alter table public.action_items add constraint action_items_subject_type_check
    check (subject_type is null or subject_type in ('change_request', 'baseline', 'sign_off'));
alter table public.action_items drop constraint action_items_source_check;
alter table public.action_items add constraint action_items_source_check
    check (source in ('manual', 'meeting', 'task', 'risk', 'check_in', 'next_step', 'gaps', 'change_request', 'baseline', 'sign_off'));

-- ---------------------------------------------------------------------------
-- 5. Defects (M16.01)
-- ---------------------------------------------------------------------------

create table public.defects (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    number integer not null,
    title text not null check (char_length(trim(title)) between 1 and 200),
    steps text check (steps is null or char_length(steps) <= 4000),
    expected text check (expected is null or char_length(expected) <= 2000),
    actual text check (actual is null or char_length(actual) <= 2000),
    severity text not null check (severity in ('critical', 'high', 'medium', 'low')),
    status text not null default 'open'
        check (status in ('new', 'open', 'in_progress', 'fixed', 'verified', 'closed', 'wont_fix', 'declined')),
    status_reason text check (status_reason is null or char_length(status_reason) <= 1000),
    plan_item_id uuid references public.plan_items (id) on delete set null,
    requirement_id uuid references public.project_requirements (id) on delete set null,
    owner_id uuid references auth.users (id) on delete set null,
    reported_by uuid references auth.users (id) on delete set null,
    from_client boolean not null default false,
    origin text not null default 'team' check (origin in ('team', 'demo', 'sign_off', 'test_run')),
    demo_id uuid references public.demos (id) on delete set null,
    sign_off_id uuid references public.sign_offs (id) on delete set null,
    test_result_id uuid references public.test_results (id) on delete set null,
    attachments jsonb not null default '[]'::jsonb,
    closed_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (project_id, number),
    check (status not in ('wont_fix', 'declined') or char_length(trim(coalesce(status_reason, ''))) > 0)
);
create index defects_project_idx on public.defects (project_id, status);
alter table public.test_results add constraint test_results_defect_fk foreign key (defect_id) references public.defects (id) on delete set null;
create trigger defects_updated_at before update on public.defects for each row execute function public.set_updated_at();
create trigger defects_company before insert or update on public.defects for each row execute function public.check_project_company();

create or replace function public.number_defect()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    perform pg_advisory_xact_lock(hashtext('defects:' || new.project_id::text));
    select coalesce(max(number), 0) + 1 into new.number from public.defects where project_id = new.project_id;
    return new;
end;
$$;
create trigger defects_number before insert on public.defects for each row execute function public.number_defect();
revoke execute on function public.number_defect() from public, anon, authenticated;

-- Client defects arrive as New for the PM to accept (Open) or decline with a reason. Only the reporter or the
-- PM marks Verified. Owners are internal project members. Closing stamps closed_at.
create or replace function public.guard_defect()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    me uuid := (select auth.uid());
    pm boolean := public.can_manage_project(new.project_id);
begin
    if new.owner_id is not null and new.owner_id is distinct from old.owner_id and not exists (
        select 1 from public.project_members m where m.project_id = new.project_id and m.user_id = new.owner_id and m.role in ('pm', 'member')
    ) then
        raise exception 'owner_not_member' using errcode = '23514';
    end if;
    if me is null or coalesce(current_setting('hourswise.portal', true), '') = 'on' then return new; end if;
    if new.from_client is distinct from old.from_client or new.reported_by is distinct from old.reported_by or new.number <> old.number then
        raise exception 'not_allowed' using errcode = '42501';
    end if;
    if new.status is distinct from old.status then
        if old.status = 'new' and (not pm or new.status not in ('open', 'declined')) then raise exception 'not_allowed' using errcode = '42501'; end if;
        if new.status = 'new' then raise exception 'not_allowed' using errcode = '42501'; end if;
        if new.status in ('verified', 'closed') and not pm and old.reported_by is distinct from me then raise exception 'not_allowed' using errcode = '42501'; end if;
        if new.status in ('wont_fix', 'declined') and not pm then raise exception 'not_allowed' using errcode = '42501'; end if;
        new.closed_at := case when new.status in ('closed', 'wont_fix', 'declined') then now() end;
    end if;
    return new;
end;
$$;
create trigger defects_guard before update on public.defects for each row execute function public.guard_defect();
revoke execute on function public.guard_defect() from public, anon, authenticated;

alter table public.defects enable row level security;
create policy "defects: internal read" on public.defects for select to authenticated
    using (public.is_company_member(company_id) and public.can_view_project(project_id));
create policy "defects: team report" on public.defects for insert to authenticated
    with check (public.can_work_on_project(project_id) and reported_by = (select auth.uid()) and not from_client and status = 'open');
create policy "defects: team change" on public.defects for update to authenticated
    using (public.can_work_on_project(project_id)) with check (public.can_work_on_project(project_id));
create policy "defects: pm remove" on public.defects for delete to authenticated using (public.can_manage_project(project_id));

-- ---------------------------------------------------------------------------
-- 6. Completion evidence (M16.02)
-- ---------------------------------------------------------------------------

create table public.evidence (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    plan_item_id uuid not null references public.plan_items (id) on delete cascade,
    kind text not null check (kind in ('file', 'link', 'test_run', 'demo')),
    file_path text,
    file_name text check (file_name is null or char_length(file_name) <= 300),
    link text check (link is null or char_length(link) <= 1000),
    test_run_id uuid references public.test_runs (id) on delete set null,
    demo_id uuid references public.demos (id) on delete set null,
    note text check (note is null or char_length(note) <= 2000),
    status text not null default 'submitted' check (status in ('submitted', 'verified', 'sent_back')),
    review_comment text check (review_comment is null or char_length(review_comment) <= 1000),
    added_by uuid references auth.users (id) on delete set null,
    reviewed_by uuid references auth.users (id) on delete set null,
    reviewed_at timestamptz,
    created_at timestamptz not null default now(),
    check (kind <> 'file' or file_path is not null),
    check (kind <> 'link' or link is not null),
    check (kind <> 'test_run' or test_run_id is not null),
    check (kind <> 'demo' or demo_id is not null),
    check (status <> 'sent_back' or char_length(trim(coalesce(review_comment, ''))) > 0)
);
create index evidence_item_idx on public.evidence (plan_item_id, created_at desc);
create trigger evidence_company before insert or update on public.evidence for each row execute function public.check_project_company();

-- Only the PM verifies or sends back; the person who added it may change only the note while it waits.
create or replace function public.guard_evidence()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    if (select auth.uid()) is null then return new; end if;
    if (new.status is distinct from old.status or new.review_comment is distinct from old.review_comment) then
        if not public.can_manage_project(new.project_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
        new.reviewed_by := (select auth.uid());
        new.reviewed_at := now();
    end if;
    if new.kind <> old.kind or new.file_path is distinct from old.file_path or new.link is distinct from old.link
       or new.plan_item_id <> old.plan_item_id or new.added_by is distinct from old.added_by then
        raise exception 'not_allowed' using errcode = '42501';
    end if;
    return new;
end;
$$;
create trigger evidence_guard before update on public.evidence for each row execute function public.guard_evidence();
revoke execute on function public.guard_evidence() from public, anon, authenticated;

alter table public.evidence enable row level security;
create policy "evidence: internal read" on public.evidence for select to authenticated
    using (public.is_company_member(company_id) and public.can_view_project(project_id));
create policy "evidence: team add" on public.evidence for insert to authenticated
    with check (public.can_work_on_project(project_id) and added_by = (select auth.uid()) and status = 'submitted');
create policy "evidence: review" on public.evidence for update to authenticated
    using (public.can_work_on_project(project_id)) with check (public.can_work_on_project(project_id));
create policy "evidence: remove own or pm" on public.evidence for delete to authenticated
    using (public.can_work_on_project(project_id) and status <> 'verified'
           and (added_by = (select auth.uid()) or public.can_manage_project(project_id)));

-- Whether Done needs evidence for this item (the project setting and its type) and none is there yet.
-- Evidence sent back doesn't count.
create or replace function public.waiting_for_evidence(p_item uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select coalesce((
        select case p.evidence_rule
                   when 'off' then false
                   when 'deliverables' then i.type = 'deliverable'
                   else i.type in ('deliverable', 'task')
               end
               and not exists (select 1 from public.evidence e where e.plan_item_id = i.id and e.status <> 'sent_back')
        from public.plan_items i join public.projects p on p.id = i.project_id
        where i.id = p_item
    ), false);
$$;
revoke execute on function public.waiting_for_evidence(uuid) from public, anon;
grant execute on function public.waiting_for_evidence(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 7. Files: demo videos join the allowed types (the plan's file size still applies)
-- ---------------------------------------------------------------------------

update storage.buckets
set allowed_mime_types = (
    select array(select distinct unnest(coalesce(allowed_mime_types, '{}') || array['video/mp4', 'video/quicktime', 'video/webm']))
)
where id = 'project-documents';

create policy "project-documents: clients read shared demos" on storage.objects for select to authenticated
    using (bucket_id = 'project-documents' and exists (
        select 1 from public.demos d
        where d.file_path = storage.objects.name and (select auth.uid()) = any (d.shared_with) and public.portal_can_see_me(d.project_id)));

-- ---------------------------------------------------------------------------
-- 8. The portal: demos, feedback, defects from the client
-- ---------------------------------------------------------------------------

-- Demos shared with the viewer, with every piece of feedback on them (client visible: it is theirs).
create or replace function public.portal_demos(p_project uuid, p_as uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    viewer uuid := public.portal_viewer(p_project, p_as);
begin
    if viewer is null then return '[]'::jsonb; end if;
    return coalesce((
        select jsonb_agg(jsonb_build_object(
            'id', d.id, 'title', d.title, 'link', d.link, 'fileName', d.file_name, 'hasFile', d.file_path is not null,
            'notes', d.notes, 'deliverable', (select i.title from public.plan_items i where i.id = d.plan_item_id),
            'sharedAt', coalesce(d.shared_at, d.created_at),
            'feedback', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'body', f.body, 'at', f.created_at,
                    'by', coalesce(pr.full_name, pr.email), 'mine', f.author_id = viewer,
                    'outcome', f.outcome) order by f.created_at)
                from public.demo_feedback f left join public.profiles pr on pr.id = f.author_id where f.demo_id = d.id), '[]'::jsonb)
        ) order by coalesce(d.shared_at, d.created_at) desc)
        from public.demos d
        where d.project_id = p_project and viewer = any (d.shared_with)
    ), '[]'::jsonb);
end;
$$;
revoke execute on function public.portal_demos(uuid, uuid) from public, anon;
grant execute on function public.portal_demos(uuid, uuid) to authenticated;

create or replace function public.portal_demo_feedback(p_demo uuid, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    me uuid := (select auth.uid());
    d public.demos;
    who text;
begin
    select * into d from public.demos where id = p_demo;
    if d.id is null or not (me = any (d.shared_with)) or not public.portal_can_see(d.project_id, me) then
        return jsonb_build_object('ok', false, 'reason', 'not_found');
    end if;
    if char_length(trim(coalesce(p_body, ''))) = 0 then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
    insert into public.demo_feedback (demo_id, project_id, company_id, author_id, body)
    values (d.id, d.project_id, d.company_id, me, left(trim(p_body), 4000));
    select coalesce(full_name, email) into who from public.profiles where id = me;
    perform public.portal_tell_pms(d.project_id, 'demo_feedback', who || ' left feedback on ' || d.title,
        left(trim(p_body), 300), '/projects/' || d.project_id || '/quality?tab=demos');
    return jsonb_build_object('ok', true);
end;
$$;
revoke execute on function public.portal_demo_feedback(uuid, text) from public, anon;
grant execute on function public.portal_demo_feedback(uuid, text) to authenticated;

-- A client user reports a defect from a demo shared with them or a sign off sent to them. It arrives as New.
create or replace function public.portal_report_defect(p_project uuid, p_title text, p_steps text, p_expected text, p_actual text,
                                                       p_severity text, p_demo uuid default null, p_sign_off uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    me uuid := (select auth.uid());
    p public.projects;
    item uuid;
    new_id uuid;
    new_number integer;
    who text;
begin
    if not public.portal_can_see(p_project, me) then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
    if char_length(trim(coalesce(p_title, ''))) = 0 then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
    if coalesce(p_severity, 'medium') not in ('critical', 'high', 'medium', 'low') then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
    if (p_demo is null) = (p_sign_off is null) then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
    if p_demo is not null then
        select d.plan_item_id into item from public.demos d where d.id = p_demo and d.project_id = p_project and me = any (d.shared_with);
        if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
    else
        select s.plan_item_ids[1] into item from public.sign_offs s
        where s.id = p_sign_off and s.project_id = p_project
          and exists (select 1 from public.action_items a where a.subject_type = 'sign_off' and a.subject_id = s.id and a.owner_id = me);
        if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
    end if;
    select * into p from public.projects where id = p_project;
    perform set_config('hourswise.portal', 'on', true);
    insert into public.defects (project_id, company_id, title, steps, expected, actual, severity, status, plan_item_id,
                                reported_by, from_client, origin, demo_id, sign_off_id)
    values (p.id, p.company_id, left(trim(p_title), 200), nullif(left(trim(coalesce(p_steps, '')), 4000), ''),
            nullif(left(trim(coalesce(p_expected, '')), 2000), ''), nullif(left(trim(coalesce(p_actual, '')), 2000), ''),
            coalesce(p_severity, 'medium'), 'new', item, me, true,
            case when p_demo is not null then 'demo' else 'sign_off' end, p_demo, p_sign_off)
    returning id, number into new_id, new_number;
    perform set_config('hourswise.portal', '', true);
    select coalesce(full_name, email) into who from public.profiles where id = me;
    perform public.portal_tell_pms(p.id, 'client_defect', who || ' reported a defect: ' || left(trim(p_title), 200),
        null, '/projects/' || p.id || '/quality?tab=defects&defect=' || new_id);
    return jsonb_build_object('ok', true, 'id', new_id, 'number', new_number);
end;
$$;
revoke execute on function public.portal_report_defect(uuid, text, text, text, text, text, uuid, uuid) from public, anon;
grant execute on function public.portal_report_defect(uuid, text, text, text, text, text, uuid, uuid) to authenticated;

-- Defects anyone at the viewer's client organisation reported, with status. The team's own defects stay hidden.
create or replace function public.portal_defects(p_project uuid, p_as uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    viewer uuid := public.portal_viewer(p_project, p_as);
begin
    if viewer is null then return '[]'::jsonb; end if;
    return coalesce((
        select jsonb_agg(jsonb_build_object(
            'id', x.id, 'number', x.number, 'title', x.title, 'severity', x.severity, 'status', x.status,
            'reason', case when x.status in ('wont_fix', 'declined') then x.status_reason end,
            'by', coalesce(pr.full_name, pr.email), 'mine', x.reported_by = viewer, 'at', x.created_at,
            'demo', (select d.title from public.demos d where d.id = x.demo_id)
        ) order by x.created_at desc)
        from public.defects x
        join public.projects p on p.id = x.project_id
        join public.client_memberships c on c.client_org_id = p.client_org_id and c.user_id = x.reported_by
        left join public.profiles pr on pr.id = x.reported_by
        where x.project_id = p_project and x.from_client
    ), '[]'::jsonb);
end;
$$;
revoke execute on function public.portal_defects(uuid, uuid) from public, anon;
grant execute on function public.portal_defects(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 9. Done waits for evidence: the progress guard, update_task_progress and check-ins learn the rule.
--    The client's answer to a sign off is recorded on it.
-- ---------------------------------------------------------------------------

create or replace function public.guard_task_progress()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    me uuid := (select auth.uid());
begin
    if new.status is distinct from old.status or new.percent_complete is distinct from old.percent_complete then
        if me is not null and new.owner_id is distinct from me and not public.can_manage_project(new.project_id) then
            raise exception 'not_owner' using errcode = '42501';
        end if;
        if new.status = 'done' and old.status is distinct from 'done' and new.review is null and public.waiting_for_evidence(new.id) then
            raise exception 'needs_evidence' using errcode = '23514';
        end if;
        if new.status = 'done' then new.percent_complete := 100;
        elsif new.status in ('not_started', 'cancelled') then new.percent_complete := null;
        end if;
        new.progress_updated_at := now();
        new.progress_updated_by := me;
    end if;
    return new;
end;
$$;

create or replace function public.update_task_progress(p_item uuid, p_status text, p_percent smallint, p_source text, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    it public.plan_items;
    me uuid := (select auth.uid());
begin
    select * into it from public.plan_items where id = p_item and review is null;
    if not found or not public.can_view_project(it.project_id) then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
    if not public.can_work_on_project(it.project_id) then return jsonb_build_object('ok', false, 'reason', 'read_only'); end if;
    if it.owner_id is distinct from me and not public.can_manage_project(it.project_id) then return jsonb_build_object('ok', false, 'reason', 'not_owner'); end if;
    if it.type = 'phase' then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
    if p_status not in ('not_started', 'in_progress', 'done', 'blocked', 'cancelled') then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
    if p_percent is not null and (p_percent < 0 or p_percent > 100 or p_percent % 10 <> 0) then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
    if p_source not in ('task', 'my_work', 'check_in', 'pm') then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
    if p_status = 'done' and it.status <> 'done' and public.waiting_for_evidence(it.id) then
        return jsonb_build_object('ok', false, 'reason', 'needs_evidence');
    end if;
    perform set_config('hourswise.progress_source', p_source, true);
    perform set_config('hourswise.progress_note', coalesce(left(p_note, 1000), ''), true);
    update public.plan_items
       set status = p_status,
           percent_complete = case when p_status in ('in_progress', 'blocked') then coalesce(p_percent, percent_complete) else percent_complete end
     where id = p_item;
    perform set_config('hourswise.progress_source', '', true);
    perform set_config('hourswise.progress_note', '', true);
    return jsonb_build_object('ok', true, 'project_id', it.project_id, 'company_id', it.company_id, 'owner_id', it.owner_id,
                              'previous_status', it.status, 'previous_by', it.progress_updated_by, 'title', it.title);
end;
$$;

create or replace function public.submit_check_in(p_check_in uuid, p_answer jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    c public.check_ins;
    me uuid := (select auth.uid());
    t jsonb;
    b jsonb;
    it public.plan_items;
    rid uuid;
    created jsonb := '[]'::jsonb;
    updated jsonb := '[]'::jsonb;
    asked jsonb := '[]'::jsonb;
    cp public.check_in_projects;
    new_ask text;
begin
    select * into c from public.check_ins where id = p_check_in for update;
    if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
    if me is not null then
        if me <> c.user_id then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
    elsif not public.is_service_role() then
        return jsonb_build_object('ok', false, 'reason', 'not_found');
    elsif now() >= c.link_expires_at then
        return jsonb_build_object('ok', false, 'reason', 'closed');
    end if;
    if c.closed_at is not null then return jsonb_build_object('ok', false, 'reason', 'closed'); end if;

    perform set_config('hourswise.acting_user', c.user_id::text, true);
    perform set_config('hourswise.progress_source', 'check_in', true);
    for t in select * from jsonb_array_elements(coalesce(p_answer->'tasks', '[]'::jsonb)) loop
        select i.* into it from public.plan_items i
          join public.projects p on p.id = i.project_id and p.archived_at is null and p.deleted_at is null
         where i.id = (t->>'itemId')::uuid and i.review is null and i.owner_id = c.user_id and i.type <> 'phase'
           and exists (select 1 from public.check_in_projects x where x.check_in_id = c.id and x.project_id = i.project_id and i.id = any(x.task_ids));
        if not found then continue; end if;
        if (t->>'status') not in ('not_started', 'in_progress', 'done', 'blocked') then continue; end if;
        -- Done waits for evidence (M16.02): the task stays as it was and the person is told on the page.
        if (t->>'status') = 'done' and it.status <> 'done' and public.waiting_for_evidence(it.id) then continue; end if;
        if it.status is distinct from (t->>'status')
           or ((t->>'status') in ('in_progress', 'blocked') and nullif(t->>'percent', '')::smallint is distinct from it.percent_complete and t->>'percent' is not null) then
            update public.plan_items
               set status = t->>'status',
                   percent_complete = case when (t->>'status') in ('in_progress', 'blocked') then coalesce(nullif(t->>'percent', '')::smallint, percent_complete) else percent_complete end
             where id = it.id;
            updated := updated || jsonb_build_object('id', it.id, 'project_id', it.project_id, 'title', it.title, 'status', t->>'status');
        end if;
    end loop;
    perform set_config('hourswise.progress_source', '', true);

    -- Each blocker reported becomes a blocker on the named task (M10.01), raised by the person.
    for b in select * from jsonb_array_elements(coalesce(p_answer->'blockers', '[]'::jsonb)) loop
        select i.* into it from public.plan_items i
         where i.id = (b->>'itemId')::uuid and i.project_id = (b->>'projectId')::uuid and i.review is null
           and exists (select 1 from public.check_in_projects x where x.check_in_id = c.id and x.project_id = i.project_id and i.id = any(x.task_ids));
        if not found then continue; end if;
        insert into public.project_risks (project_id, company_id, type, title, status, owner_id, severity, waiting_on, waiting_on_user, waiting_on_text, origin, created_by)
        values (it.project_id, it.company_id, 'blocker', left(trim(b->>'title'), 200), 'open', c.user_id,
                coalesce(b->>'severity', 'medium'), b->>'waitingOn', nullif(b->>'waitingOnUser', '')::uuid,
                nullif(left(trim(coalesce(b->>'waitingOnText', '')), 200), ''), 'check_in', c.user_id)
        returning id into rid;
        insert into public.risk_links (risk_id, plan_item_id) values (rid, it.id);
        update public.check_in_projects set blocker_ids = blocker_ids || rid where check_in_id = c.id and project_id = it.project_id;
        created := created || jsonb_build_object('id', rid, 'project_id', it.project_id, 'title', left(trim(b->>'title'), 200), 'waiting_on', b->>'waitingOn', 'item_title', it.title);
    end loop;

    for cp in select * from public.check_in_projects where check_in_id = c.id loop
        new_ask := nullif(left(trim(coalesce(p_answer->'askPm'->>(cp.project_id::text), '')), 1000), '');
        update public.check_in_projects
           set answers = coalesce(p_answer->'answers'->(cp.project_id::text), '{}'::jsonb),
               ask_pm = new_ask,
               ask_pm_at = case when new_ask is distinct from cp.ask_pm then (case when new_ask is null then null else now() end) else ask_pm_at end
         where check_in_id = c.id and project_id = cp.project_id;
        if new_ask is not null and new_ask is distinct from cp.ask_pm then asked := asked || to_jsonb(cp.project_id); end if;
    end loop;

    update public.check_ins
       set status = 'submitted',
           late = late or status = 'missed',
           no_change = coalesce((p_answer->>'noChange')::boolean, false),
           submitted_at = coalesce(submitted_at, now()),
           updated_at = case when submitted_at is null then null else now() end
     where id = c.id;
    perform set_config('hourswise.acting_user', '', true);
    return jsonb_build_object('ok', true, 'user_id', c.user_id, 'company_id', c.company_id, 'first', c.submitted_at is null,
                              'blockers', created, 'updated', updated, 'asked', asked);
end;
$$;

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
    end if;
    perform set_config('hourswise.portal', '', true);
    perform public.portal_tell_pms(a.project_id, 'client_responded',
        who || case p_response when 'approved' then ' approved: ' when 'acknowledged' then ' acknowledged: ' else ' rejected: ' end || a.title,
        nullif(trim(coalesce(p_reason, '')), ''), '/projects/' || a.project_id || '/team/actions');
    return jsonb_build_object('ok', true);
end;
$$;
