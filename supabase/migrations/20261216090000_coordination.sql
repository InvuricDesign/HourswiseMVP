-- Spec C Part 4: Decision and Meeting Log (M09.01), action items (M09.02), Priority Board (M09.04),
-- coordination gaps (M09.05), and replies to questions asked in check-ins (M08.03, M09.05).

-- ---------------------------------------------------------------------------
-- 1. Decision and Meeting Log (M09.01)
-- ---------------------------------------------------------------------------

create table public.project_log_entries (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    kind text not null check (kind in ('meeting', 'decision')),
    -- A decision taken in a meeting points at the meeting.
    meeting_id uuid references public.project_log_entries (id) on delete cascade,
    title text not null check (char_length(trim(title)) between 1 and 200),
    occurred_on date not null,
    attendees jsonb not null default '[]'::jsonb check (jsonb_typeof(attendees) = 'array'),
    notes text check (notes is null or char_length(notes) <= 50000),
    decided_by text check (decided_by is null or char_length(decided_by) <= 200),
    decided_by_user uuid references auth.users (id) on delete set null,
    context text check (context is null or char_length(context) <= 4000),
    source_document_id uuid references public.documents (id) on delete set null,
    source_link text check (source_link is null or (char_length(source_link) <= 500 and (source_link ~ '^/[^/\\]' or source_link ~* '^https?://'))),
    client_visible boolean not null default false,
    origin text not null default 'manual' check (origin in ('manual', 'apply_now', 'meeting_notes')),
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index project_log_entries_project_idx on public.project_log_entries (project_id, occurred_on desc);
create trigger project_log_entries_updated_at before update on public.project_log_entries for each row execute function public.set_updated_at();
create trigger project_log_entries_company before insert or update on public.project_log_entries for each row execute function public.check_project_company();

-- Links from an entry to tasks, risks, documents and (later) change requests.
create table public.log_entry_links (
    entry_id uuid not null references public.project_log_entries (id) on delete cascade,
    plan_item_id uuid references public.plan_items (id) on delete cascade,
    risk_id uuid references public.project_risks (id) on delete cascade,
    document_id uuid references public.documents (id) on delete cascade,
    check (num_nonnulls(plan_item_id, risk_id, document_id) = 1)
);
create unique index log_entry_links_unique on public.log_entry_links (entry_id, coalesce(plan_item_id, risk_id, document_id));

-- Only the author and the PM edit an entry; only the PM makes it client visible (M09.01).
create or replace function public.guard_log_entry()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    if (select auth.uid()) is not null and not public.can_manage_project(new.project_id) then
        if tg_op = 'UPDATE' and old.created_by is distinct from (select auth.uid()) then
            raise exception 'not_author' using errcode = '42501';
        end if;
        if new.client_visible and (tg_op = 'INSERT' or not old.client_visible) then
            raise exception 'pm_only' using errcode = '42501';
        end if;
    end if;
    return new;
end;
$$;
create trigger project_log_entries_guard before insert or update on public.project_log_entries for each row execute function public.guard_log_entry();

alter table public.project_log_entries enable row level security;
alter table public.log_entry_links enable row level security;
create policy "project_log_entries: internal read" on public.project_log_entries for select to authenticated
    using (public.is_company_member(company_id) and public.can_view_project(project_id));
create policy "project_log_entries: team add" on public.project_log_entries for insert to authenticated
    with check (public.can_work_on_project(project_id) and created_by = (select auth.uid()));
create policy "project_log_entries: author or pm edit" on public.project_log_entries for update to authenticated
    using (public.can_work_on_project(project_id) and (created_by = (select auth.uid()) or public.can_manage_project(project_id)))
    with check (public.can_work_on_project(project_id));
create policy "project_log_entries: author or pm delete" on public.project_log_entries for delete to authenticated
    using (public.can_work_on_project(project_id) and (created_by = (select auth.uid()) or public.can_manage_project(project_id)));
create policy "log_entry_links: read" on public.log_entry_links for select to authenticated
    using (exists (select 1 from public.project_log_entries e where e.id = entry_id));
create policy "log_entry_links: change" on public.log_entry_links for all to authenticated
    using (exists (select 1 from public.project_log_entries e where e.id = entry_id and public.can_work_on_project(e.project_id)))
    with check (exists (
        select 1 from public.project_log_entries e where e.id = entry_id and public.can_work_on_project(e.project_id)
          and (plan_item_id is null or exists (select 1 from public.plan_items i where i.id = plan_item_id and i.project_id = e.project_id))
          and (risk_id is null or exists (select 1 from public.project_risks r where r.id = risk_id and r.project_id = e.project_id))
          and (document_id is null or exists (select 1 from public.documents d where d.id = document_id and d.project_id = e.project_id))));

-- ---------------------------------------------------------------------------
-- 2. Action items (M09.02)
-- ---------------------------------------------------------------------------

create table public.action_items (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    title text not null check (char_length(trim(title)) between 1 and 300),
    -- An internal person or a client user on the project; a name that matched no one stays as text to fix.
    owner_id uuid references auth.users (id) on delete set null,
    owner_name text check (owner_name is null or char_length(owner_name) <= 200),
    due_date date,
    status text not null default 'open' check (status in ('open', 'done', 'cancelled')),
    source text not null default 'manual' check (source in ('manual', 'meeting', 'task', 'risk', 'check_in', 'next_step')),
    log_entry_id uuid references public.project_log_entries (id) on delete set null,
    plan_item_id uuid references public.plan_items (id) on delete set null,
    risk_id uuid references public.project_risks (id) on delete set null,
    source_quote text check (source_quote is null or char_length(source_quote) <= 1000),
    completed_at timestamptz,
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index action_items_project_idx on public.action_items (project_id, status);
create index action_items_owner_idx on public.action_items (owner_id, status);
create trigger action_items_updated_at before update on public.action_items for each row execute function public.set_updated_at();
create trigger action_items_company before insert or update on public.action_items for each row execute function public.check_project_company();

-- The owner is on the project (internal or client); an owner who isn't the creator or a PM only changes the status.
create or replace function public.guard_action_item()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    me uuid := (select auth.uid());
begin
    if new.owner_id is not null and (tg_op = 'INSERT' or new.owner_id is distinct from old.owner_id) and not exists (
        select 1 from public.project_members pm where pm.project_id = new.project_id and pm.user_id = new.owner_id
    ) then
        raise exception 'owner_not_member' using errcode = '23514';
    end if;
    if tg_op = 'UPDATE' and me is not null and not public.can_manage_project(new.project_id) and old.created_by is distinct from me then
        if (new.title, new.owner_id, new.owner_name, new.due_date, new.source, new.log_entry_id, new.plan_item_id, new.risk_id)
           is distinct from (old.title, old.owner_id, old.owner_name, old.due_date, old.source, old.log_entry_id, old.plan_item_id, old.risk_id) then
            raise exception 'status_only' using errcode = '42501';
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
create trigger action_items_guard before insert or update on public.action_items for each row execute function public.guard_action_item();

alter table public.action_items enable row level security;
-- Internal people on the project read them; a client user reads the ones they own (their client actions, Spec D portal).
create policy "action_items: read" on public.action_items for select to authenticated
    using ((public.is_company_member(company_id) and public.can_view_project(project_id)) or owner_id = (select auth.uid()));
create policy "action_items: team add" on public.action_items for insert to authenticated
    with check (public.can_work_on_project(project_id) and created_by = (select auth.uid()));
create policy "action_items: change" on public.action_items for update to authenticated
    using (public.can_work_on_project(project_id) and (public.can_manage_project(project_id) or created_by = (select auth.uid()) or owner_id = (select auth.uid())))
    with check (public.can_work_on_project(project_id));
create policy "action_items: pm or author delete" on public.action_items for delete to authenticated
    using (public.can_work_on_project(project_id) and (public.can_manage_project(project_id) or created_by = (select auth.uid())));

-- ---------------------------------------------------------------------------
-- 3. Priority Board (M09.04): where the PM placed a card. Cards without a row are placed by the rules.
-- ---------------------------------------------------------------------------

create table public.priority_placements (
    project_id uuid not null references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    item_kind text not null check (item_kind in ('task', 'action')),
    item_id uuid not null,
    board_column text not null check (board_column in ('now', 'next', 'later')),
    rank double precision not null,
    placed_by uuid references auth.users (id) on delete set null,
    placed_at timestamptz not null default now(),
    primary key (project_id, item_kind, item_id)
);
create trigger priority_placements_company before insert or update on public.priority_placements for each row execute function public.check_project_company();
alter table public.priority_placements enable row level security;
create policy "priority_placements: read" on public.priority_placements for select to authenticated
    using (public.is_company_member(company_id) and public.can_view_project(project_id));
-- Only the PM reorders (Ankit, 7 Dec 2026).
create policy "priority_placements: pm writes" on public.priority_placements for all to authenticated
    using (public.can_manage_project(project_id)) with check (public.can_manage_project(project_id));

-- ---------------------------------------------------------------------------
-- 4. Coordination gaps (M09.05): dismissed gaps, per project
-- ---------------------------------------------------------------------------

create table public.coordination_dismissals (
    project_id uuid not null references public.projects (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    gap_key text not null check (char_length(gap_key) <= 200),
    dismissed_by uuid references auth.users (id) on delete set null,
    dismissed_at timestamptz not null default now(),
    primary key (project_id, gap_key)
);
create trigger coordination_dismissals_company before insert or update on public.coordination_dismissals for each row execute function public.check_project_company();
alter table public.coordination_dismissals enable row level security;
create policy "coordination_dismissals: read" on public.coordination_dismissals for select to authenticated
    using (public.is_company_member(company_id) and public.can_view_project(project_id));
create policy "coordination_dismissals: pm writes" on public.coordination_dismissals for all to authenticated
    using (public.can_manage_project(project_id)) with check (public.can_manage_project(project_id));

-- ---------------------------------------------------------------------------
-- 5. The PM replies to a question asked in a check-in (M08.03, M09.05 "Unanswered question")
-- ---------------------------------------------------------------------------

alter table public.check_in_projects
    add column pm_reply text check (pm_reply is null or char_length(pm_reply) <= 2000),
    add column replied_at timestamptz,
    add column replied_by uuid references auth.users (id) on delete set null;

create or replace function public.reply_check_in_question(p_check_in uuid, p_project uuid, p_reply text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    cp public.check_in_projects;
begin
    if not public.can_manage_project(p_project) then return jsonb_build_object('ok', false, 'reason', 'not_pm'); end if;
    select * into cp from public.check_in_projects where check_in_id = p_check_in and project_id = p_project;
    if not found or cp.ask_pm is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
    if char_length(trim(coalesce(p_reply, ''))) = 0 then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
    update public.check_in_projects set pm_reply = left(trim(p_reply), 2000), replied_at = now(), replied_by = (select auth.uid())
     where check_in_id = p_check_in and project_id = p_project;
    return jsonb_build_object('ok', true, 'user_id', public.check_in_owner(p_check_in), 'question', cp.ask_pm);
end;
$$;
revoke execute on function public.reply_check_in_question(uuid, uuid, text) from public, anon;
grant execute on function public.reply_check_in_question(uuid, uuid, text) to authenticated;
