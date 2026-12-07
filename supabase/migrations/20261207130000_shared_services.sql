-- Shared services every module uses (Product Definition sections 7, 8 and 11):
-- plans and limits, AI runs, notifications, outgoing email, change history.

-- ---------------------------------------------------------------------------
-- 1. Plans and limits: limits are data, never code (Product Definition 4, 8.9, 11)
-- ---------------------------------------------------------------------------

create table public.plans (
    key text primary key,
    name text not null,
    limits jsonb not null default '{}'::jsonb,
    created_at timestamptz not null default now()
);

-- A limit missing or null means "no limit". Numbers are not final (decided with the business model).
insert into public.plans (key, name, limits) values
    ('free', 'Free', '{"active_projects": 2, "ai_credits_per_month": null, "internal_seats": null, "file_size_mb": 50}');

alter table public.plans enable row level security;
create policy "plans: signed in read" on public.plans for select to authenticated using (true);

alter table public.companies
    add column plan_key text not null default 'free' references public.plans (key),
    add column limit_overrides jsonb not null default '{}'::jsonb;

-- ---------------------------------------------------------------------------
-- 2. AI runs: every AI call is recorded (Product Definition 8.1 rule 8)
-- ---------------------------------------------------------------------------

create type public.ai_outcome as enum ('success', 'partial', 'failed');

create table public.ai_runs (
    id uuid primary key default gen_random_uuid(),
    company_id uuid references public.companies (id) on delete cascade,
    user_id uuid references auth.users (id) on delete set null,
    feature text not null,
    input_ref text,
    model text,
    input_tokens integer not null default 0,
    output_tokens integer not null default 0,
    credits numeric(12, 2) not null default 0,
    complimentary boolean not null default false,
    duration_ms integer not null default 0,
    outcome public.ai_outcome not null,
    reason text,
    created_at timestamptz not null default now()
);

create index ai_runs_company_month_idx on public.ai_runs (company_id, created_at);

alter table public.ai_runs enable row level security;
-- Recorded by the person whose action ran it; read by Admins (usage view).
create policy "ai_runs: record own" on public.ai_runs for insert to authenticated
    with check (user_id = (select auth.uid()) and (company_id is null or public.is_company_member(company_id)));
create policy "ai_runs: admins read" on public.ai_runs for select to authenticated using (public.is_company_admin(company_id) or user_id = (select auth.uid()));

-- Usage for the limits service: counted inside the database so it is one round trip.
create or replace function public.workspace_usage(target_company uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
    select case when public.is_company_member(target_company) then jsonb_build_object(
        'active_projects', (select count(*) from public.projects p where p.company_id = target_company and p.status <> 'closed'),
        'ai_credits_per_month', (select coalesce(sum(r.credits), 0) from public.ai_runs r
                                 where r.company_id = target_company and not r.complimentary
                                   and r.created_at >= date_trunc('month', now())),
        'internal_seats', (select count(*) from public.company_members m where m.company_id = target_company and m.status = 'active')
    ) end;
$$;
revoke execute on function public.workspace_usage(uuid) from public, anon;
grant execute on function public.workspace_usage(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Notifications (in app) and outgoing email (Product Definition 8.2)
-- ---------------------------------------------------------------------------

create type public.email_status as enum ('none', 'pending', 'sent', 'logged', 'bounced', 'failed');

create table public.notifications (
    id uuid primary key default gen_random_uuid(),
    company_id uuid not null references public.companies (id) on delete cascade,
    user_id uuid not null references auth.users (id) on delete cascade,
    project_id uuid references public.projects (id) on delete cascade,
    type text not null,
    title text not null,
    body text,
    link text,
    in_app boolean not null default true,
    read_at timestamptz,
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now()
);

create index notifications_inbox_idx on public.notifications (user_id, company_id, created_at desc);

alter table public.notifications enable row level security;
create policy "notifications: recipient reads" on public.notifications for select to authenticated using (user_id = (select auth.uid()));
create policy "notifications: recipient marks read" on public.notifications for update to authenticated
    using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create table public.email_messages (
    id uuid primary key default gen_random_uuid(),
    company_id uuid references public.companies (id) on delete cascade,
    notification_id uuid references public.notifications (id) on delete set null,
    to_user_id uuid references auth.users (id) on delete set null,
    to_email text not null,
    from_name text not null,
    reply_to text,
    subject text not null,
    html text not null,
    text_body text not null,
    group_key text,
    send_after timestamptz not null default now(),
    status public.email_status not null default 'pending',
    provider_id text,
    error text,
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    sent_at timestamptz
);

create index email_messages_pending_idx on public.email_messages (status, send_after);
create index email_messages_group_idx on public.email_messages (group_key, created_at desc);

alter table public.email_messages enable row level security;
-- The sender sees delivery status of what they sent ("Email to Charito bounced"); Admins see all.
create policy "email_messages: sender or admin reads" on public.email_messages for select to authenticated
    using (created_by = (select auth.uid()) or public.is_company_admin(company_id));
create policy "email_messages: sender updates status" on public.email_messages for update to authenticated
    using (created_by = (select auth.uid())) with check (created_by = (select auth.uid()));

-- Creating notifications and emails for other people goes through this function, which checks
-- that every recipient belongs to the same workspace as the sender (or is invited by email only).
create or replace function public.create_notifications(target_company uuid, items jsonb)
returns setof public.notifications
language plpgsql
security definer
set search_path = ''
as $$
declare
    item jsonb;
    created public.notifications;
begin
    if not public.is_company_member(target_company) then
        raise exception 'not a member of this workspace' using errcode = '42501';
    end if;
    for item in select * from jsonb_array_elements(items) loop
        if not exists (select 1 from public.company_members m where m.company_id = target_company and m.user_id = (item->>'user_id')::uuid and m.status = 'active')
           and not exists (select 1 from public.client_memberships c where c.company_id = target_company and c.user_id = (item->>'user_id')::uuid and c.status = 'active') then
            continue; -- not in this workspace: skipped, never notified
        end if;
        insert into public.notifications (company_id, user_id, project_id, type, title, body, link, in_app, created_by)
        values (target_company, (item->>'user_id')::uuid, nullif(item->>'project_id', '')::uuid, item->>'type', item->>'title',
                item->>'body', item->>'link', coalesce((item->>'in_app')::boolean, true), (select auth.uid()))
        returning * into created;
        return next created;
    end loop;
end;
$$;
revoke execute on function public.create_notifications(uuid, jsonb) from public, anon;
grant execute on function public.create_notifications(uuid, jsonb) to authenticated;

-- Recipient emails for notification emails (only people in the same workspace).
create or replace function public.recipient_emails(target_company uuid, user_ids uuid[])
returns table (user_id uuid, email text, full_name text)
language sql
stable
security definer
set search_path = ''
as $$
    select p.id, p.email, p.full_name from public.profiles p
    where public.is_company_member(target_company) and p.id = any(user_ids)
      and (exists (select 1 from public.company_members m where m.company_id = target_company and m.user_id = p.id)
           or exists (select 1 from public.client_memberships c where c.company_id = target_company and c.user_id = p.id));
$$;
revoke execute on function public.recipient_emails(uuid, uuid[]) from public, anon;
grant execute on function public.recipient_emails(uuid, uuid[]) to authenticated;

-- Queue an email. Grouping (Product Definition 8.2): several notification emails for one person
-- on one project within 15 minutes become one email. The first goes at once; later ones in the
-- window are merged into one pending email sent when the window closes.
create or replace function public.queue_email(target_company uuid, message jsonb)
returns public.email_messages
language plpgsql
security definer
set search_path = ''
as $$
declare
    pending public.email_messages;
    last_sent timestamptz;
    result public.email_messages;
    g text := nullif(message->>'group_key', '');
begin
    if target_company is not null and not public.is_company_member(target_company) then
        raise exception 'not a member of this workspace' using errcode = '42501';
    end if;
    if g is not null then
        select * into pending from public.email_messages
        where group_key = g and status = 'pending' and send_after > now() order by created_at desc limit 1 for update;
        if found then
            update public.email_messages
            set html = html || '<hr style="border:none;border-top:1px solid #EAECF0;margin:24px 0" />' || (message->>'html'),
                text_body = text_body || E'\n\n' || (message->>'text_body'),
                subject = coalesce(message->>'group_subject', subject)
            where id = pending.id
            returning * into result;
            return result;
        end if;
        select max(sent_at) into last_sent from public.email_messages where group_key = g and status in ('sent', 'logged');
    end if;
    insert into public.email_messages (company_id, notification_id, to_user_id, to_email, from_name, reply_to, subject, html, text_body,
                                       group_key, send_after, created_by)
    values (target_company, nullif(message->>'notification_id', '')::uuid, nullif(message->>'to_user_id', '')::uuid,
            lower(trim(message->>'to_email')), message->>'from_name', nullif(message->>'reply_to', ''), message->>'subject',
            message->>'html', message->>'text_body', g,
            case when last_sent is not null and last_sent > now() - interval '15 minutes' then last_sent + interval '15 minutes' else now() end,
            (select auth.uid()))
    returning * into result;
    return result;
end;
$$;
revoke execute on function public.queue_email(uuid, jsonb) from public, anon;
grant execute on function public.queue_email(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Change history (Product Definition 8.4)
-- ---------------------------------------------------------------------------

create table public.change_history (
    id uuid primary key default gen_random_uuid(),
    company_id uuid not null references public.companies (id) on delete cascade,
    project_id uuid references public.projects (id) on delete cascade,
    record_type text not null,
    record_id uuid not null,
    field text not null,
    old_value jsonb,
    new_value jsonb,
    via_ai boolean not null default false,
    changed_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now()
);

create index change_history_record_idx on public.change_history (record_type, record_id, created_at desc);
create index change_history_project_idx on public.change_history (project_id, created_at desc);

alter table public.change_history enable row level security;
create policy "change_history: record own changes" on public.change_history for insert to authenticated
    with check (changed_by = (select auth.uid()) and public.is_company_member(company_id)
                and (project_id is null or public.can_view_project(project_id)));
-- The PM and Admin can see a record's history (Product Definition 8.4).
create policy "change_history: pms and admins read" on public.change_history for select to authenticated
    using (public.is_company_admin(company_id) or (project_id is not null and public.can_manage_project(project_id)));
