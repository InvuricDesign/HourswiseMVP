-- Spec A, M01 Onboarding: duplicate matching, saved setup progress, current workspace,
-- invitations, join requests, welcome flags, rate limits, system notifications that need email.
-- Every new table has row level security in this same file.

-- ---------------------------------------------------------------------------
-- Company matching (M01.09): names compared ignoring case, spaces, punctuation and legal suffixes.
-- ---------------------------------------------------------------------------
create or replace function public.company_match_key(raw text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
    select nullif(trim(regexp_replace(
        regexp_replace(
            regexp_replace(lower(coalesce(raw, '')), '[^a-z0-9 ]+', ' ', 'g'),
            '\m(pvt|private|ltd|limited|llc|llp|inc|incorporated|corp|corporation|co|company|gmbh|plc|pty|sa|bv|ag|srl|sas|oy|ab|kk)\M', ' ', 'g'),
        '\s+', ' ', 'g')), '');
$$;

-- Public email and website hosts never count as a company match.
create or replace function public.is_public_domain(domain text)
returns boolean
language sql
immutable
parallel safe
set search_path = ''
as $$
    select lower(coalesce(domain, '')) = any (array[
        'gmail.com','googlemail.com','outlook.com','hotmail.com','live.com','msn.com','yahoo.com','yahoo.co.in','yahoo.co.uk',
        'icloud.com','me.com','mac.com','aol.com','proton.me','protonmail.com','zoho.com','zohomail.com','gmx.com','gmx.net',
        'mail.com','yandex.com','rediffmail.com','hey.com','fastmail.com','linkedin.com','facebook.com','instagram.com'
    ]);
$$;

alter table public.companies
    add column match_key text generated always as (public.company_match_key(name)) stored,
    add column website_domain text,
    add column logo_url text;

update public.companies
set website_domain = lower(regexp_replace(regexp_replace(website, '^https?://(www\.)?', ''), '/.*$', ''))
where website is not null;

create index companies_match_key_idx on public.companies (match_key);
create index companies_website_domain_idx on public.companies (website_domain);

-- ---------------------------------------------------------------------------
-- Profiles: saved setup progress (M01.08) and the last workspace used (M01.03.S3).
-- ---------------------------------------------------------------------------
alter table public.profiles
    add column last_company_id uuid references public.companies (id) on delete set null,
    add column setup_draft jsonb;

-- Welcome shown once per person per workspace (M01.07, M01.11).
alter table public.company_members add column welcomed_at timestamptz;
alter table public.client_memberships add column welcomed_at timestamptz;

-- Existing members have already seen everything.
update public.company_members set welcomed_at = created_at;

-- System notifications that also want an email (sent by the scheduled job).
alter table public.notifications
    add column email_requested boolean not null default false,
    add column emailed_at timestamptz;

create index notifications_email_due_idx on public.notifications (created_at) where email_requested and emailed_at is null;

-- ---------------------------------------------------------------------------
-- Duplicate check (replaces the foundation version): name, website domain or work email domain.
-- Returns the workspace id (needed to request to join) and its name, nothing else.
-- ---------------------------------------------------------------------------
drop function if exists public.find_possible_duplicate_companies(text, text);

create or replace function public.find_possible_duplicate_companies(p_name text, p_website_domain text default null, p_email_domain text default null)
returns table (company_id uuid, company_name text, match_reason text)
language sql
stable
security definer
set search_path = ''
as $$
    select c.id, c.name,
           case when c.match_key = public.company_match_key(p_name) then 'same_name'
                when p_website_domain is not null and c.website_domain = lower(p_website_domain) then 'same_website'
                else 'same_email_domain' end
    from public.companies c
    where not exists (select 1 from public.company_members m where m.company_id = c.id and m.user_id = (select auth.uid()))
      and (
          (public.company_match_key(p_name) is not null and c.match_key = public.company_match_key(p_name))
          or (p_website_domain is not null and not public.is_public_domain(p_website_domain) and c.website_domain = lower(p_website_domain))
          or (p_email_domain is not null and not public.is_public_domain(p_email_domain) and c.email_domain = lower(p_email_domain))
      )
    order by c.created_at
    limit 3;
$$;

revoke execute on function public.find_possible_duplicate_companies(text, text, text) from public, anon;
grant execute on function public.find_possible_duplicate_companies(text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Create a workspace (replaces the foundation version): Free plan, caller becomes Admin,
-- setup progress cleared, workspace remembered. One transaction: never half created.
-- ---------------------------------------------------------------------------
drop function if exists public.create_company(text, text, text, text, text, text, text, jsonb);

create or replace function public.create_company(
    p_name text,
    p_website text default null,
    p_website_domain text default null,
    p_email_domain text default null,
    p_industry text default null,
    p_size_band text default null,
    p_country text default null,
    p_timezone text default null,
    p_settings jsonb default '{}'::jsonb,
    p_logo_url text default null
)
returns public.companies
language plpgsql
security definer
set search_path = ''
as $$
declare
    uid uuid := (select auth.uid());
    created public.companies;
begin
    if uid is null then
        raise exception 'not_authenticated' using errcode = '28000';
    end if;
    if not exists (select 1 from auth.users u where u.id = uid and u.email_confirmed_at is not null) then
        raise exception 'not_verified' using errcode = '42501';
    end if;

    insert into public.companies (name, website, website_domain, email_domain, industry, size_band, country, timezone, settings, logo_url, created_by, plan_key)
    values (trim(p_name), p_website, lower(p_website_domain), lower(p_email_domain), p_industry, p_size_band, p_country, p_timezone,
            coalesce(p_settings, '{}'::jsonb), p_logo_url, uid, 'free')
    returning * into created;

    insert into public.company_members (company_id, user_id, role, welcomed_at) values (created.id, uid, 'admin', now());
    update public.profiles set setup_draft = null, last_company_id = created.id where id = uid;

    return created;
end;
$$;

revoke execute on function public.create_company(text, text, text, text, text, text, text, text, jsonb, text) from public, anon;
grant execute on function public.create_company(text, text, text, text, text, text, text, text, jsonb, text) to authenticated;


-- ---------------------------------------------------------------------------
-- Rate limits (sign up attempts per device, failed sign ins per account).
-- Keys are hashed by the server; no emails or addresses are stored.
-- ---------------------------------------------------------------------------
create table public.rate_limits (
    key text primary key,
    count integer not null default 0,
    window_start timestamptz not null default now()
);

alter table public.rate_limits enable row level security;
-- No policies: only the functions below touch this table.

-- p_consume false: only checks. Returns {allowed, retry_after_seconds}.
create or replace function public.rate_limit(p_key text, p_max integer, p_window_seconds integer, p_consume boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    rl public.rate_limits;
    have boolean;
    window_end timestamptz;
begin
    if p_key is null or length(p_key) < 16 or length(p_key) > 128 then
        return jsonb_build_object('allowed', true, 'retry_after', 0);
    end if;
    select * into rl from public.rate_limits where key = p_key for update;
    have := found;
    if have and rl.window_start + make_interval(secs => p_window_seconds) <= now() then
        delete from public.rate_limits where key = p_key;
        have := false;
    end if;
    if not have then
        if p_consume then
            insert into public.rate_limits (key, count) values (p_key, 1) on conflict (key) do update set count = public.rate_limits.count + 1;
        end if;
        return jsonb_build_object('allowed', true, 'retry_after', 0);
    end if;
    window_end := rl.window_start + make_interval(secs => p_window_seconds);
    if rl.count >= p_max then
        return jsonb_build_object('allowed', false, 'retry_after', ceil(extract(epoch from window_end - now())));
    end if;
    if p_consume then
        update public.rate_limits set count = count + 1 where key = p_key;
    end if;
    return jsonb_build_object('allowed', true, 'retry_after', 0);
end;
$$;

create or replace function public.clear_rate_limit(p_key text)
returns void
language sql
security definer
set search_path = ''
as $$
    delete from public.rate_limits where key = p_key;
$$;

revoke execute on function public.rate_limit(text, integer, integer, boolean) from public;
revoke execute on function public.clear_rate_limit(text) from public;
grant execute on function public.rate_limit(text, integer, integer, boolean) to anon, authenticated;
grant execute on function public.clear_rate_limit(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Invitations (M01.06; sending them is M03.01 and M03.04).
-- The link carries a random token; only its SHA 256 hash is stored.
-- ---------------------------------------------------------------------------
create type public.invite_kind as enum ('internal', 'client');
create type public.invite_status as enum ('sent', 'accepted', 'declined', 'expired', 'revoked');

create table public.invitations (
    id uuid primary key default gen_random_uuid(),
    company_id uuid not null references public.companies (id) on delete cascade,
    kind public.invite_kind not null default 'internal',
    email text not null check (email = lower(trim(email)) and position('@' in email) > 1),
    role public.company_role,
    client_org_id uuid references public.client_organisations (id) on delete cascade,
    client_role public.client_role,
    project_ids uuid[] not null default '{}',
    token_hash text not null unique,
    status public.invite_status not null default 'sent',
    invited_by uuid not null references auth.users (id) on delete cascade,
    expires_at timestamptz not null default now() + interval '7 days',
    accepted_by uuid references auth.users (id) on delete set null,
    responded_at timestamptz,
    created_at timestamptz not null default now(),
    check ((kind = 'internal' and role is not null) or (kind = 'client' and client_org_id is not null and client_role is not null))
);

create index invitations_company_idx on public.invitations (company_id, created_at desc);
create index invitations_email_idx on public.invitations (email);

alter table public.invitations enable row level security;

create policy "invitations: admins and inviter read" on public.invitations
    for select to authenticated
    using (public.is_company_admin(company_id) or invited_by = (select auth.uid()));

create policy "invitations: admins create" on public.invitations
    for insert to authenticated
    with check (public.is_company_admin(company_id) and invited_by = (select auth.uid()));

create policy "invitations: admins and inviter revoke" on public.invitations
    for update to authenticated
    using (public.is_company_admin(company_id) or invited_by = (select auth.uid()))
    with check (public.is_company_admin(company_id) or invited_by = (select auth.uid()));

-- What an invite link shows, before and after sign in. Anyone holding the link may see it.
create or replace function public.invitation_preview(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    inv public.invitations;
    effective text;
    projects text[];
begin
    select * into inv from public.invitations where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');
    if not found then
        return jsonb_build_object('status', 'not_found');
    end if;
    if not exists (select 1 from public.companies c where c.id = inv.company_id) then
        return jsonb_build_object('status', 'workspace_gone');
    end if;
    effective := case when inv.status = 'sent' and inv.expires_at < now() then 'expired' else inv.status::text end;
    if effective = 'accepted' and inv.accepted_by is not null and not (
        exists (select 1 from public.company_members m where m.company_id = inv.company_id and m.user_id = inv.accepted_by and m.status = 'active')
        or exists (select 1 from public.client_memberships c where c.company_id = inv.company_id and c.user_id = inv.accepted_by and c.status = 'active')
    ) then
        effective := 'removed';
    end if;
    select array_agg(p.name order by p.name) into projects from public.projects p where p.id = any (inv.project_ids);
    return jsonb_build_object(
        'status', effective,
        'kind', inv.kind,
        'email', inv.email,
        'role', inv.role,
        'client_role', inv.client_role,
        'workspace_id', inv.company_id,
        'workspace_name', (select c.name from public.companies c where c.id = inv.company_id),
        'workspace_logo', (select c.logo_url from public.companies c where c.id = inv.company_id),
        'client_org_name', (select o.name from public.client_organisations o where o.id = inv.client_org_id),
        'inviter_name', (select coalesce(p.full_name, p.email) from public.profiles p where p.id = inv.invited_by),
        'projects', coalesce(to_jsonb(projects), '[]'::jsonb),
        'has_account', exists (select 1 from auth.users u where lower(u.email) = inv.email)
    );
end;
$$;

-- An invite link proves the address: an account created from it needs no verification email.
-- Only confirms an account with exactly the invited email, created in the last hour, still unverified.
create or replace function public.confirm_invited_email(p_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
    inv public.invitations;
begin
    select * into inv from public.invitations
    where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and status = 'sent' and expires_at > now();
    if not found then
        return false;
    end if;
    update auth.users set email_confirmed_at = now()
    where lower(email) = inv.email and email_confirmed_at is null and created_at > now() - interval '1 hour';
    return found;
end;
$$;

-- Accept: creates the membership and any project memberships named in the invite.
create or replace function public.accept_invitation(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    uid uuid := (select auth.uid());
    my_email text;
    inv public.invitations;
    pid uuid;
begin
    if uid is null then
        raise exception 'not_authenticated' using errcode = '28000';
    end if;
    select lower(u.email) into my_email from auth.users u where u.id = uid;
    select * into inv from public.invitations where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') for update;
    if not found then
        return jsonb_build_object('ok', false, 'reason', 'not_found');
    end if;
    if inv.email <> my_email then
        return jsonb_build_object('ok', false, 'reason', 'wrong_account');
    end if;
    if inv.status = 'accepted' then
        if inv.accepted_by = uid and (
            exists (select 1 from public.company_members m where m.company_id = inv.company_id and m.user_id = uid and m.status = 'active')
            or exists (select 1 from public.client_memberships c where c.company_id = inv.company_id and c.user_id = uid and c.status = 'active')) then
            update public.profiles set last_company_id = inv.company_id where id = uid;
            return jsonb_build_object('ok', true, 'kind', inv.kind, 'company_id', inv.company_id, 'already', true);
        end if;
        return jsonb_build_object('ok', false, 'reason', 'removed');
    end if;
    if inv.status <> 'sent' then
        return jsonb_build_object('ok', false, 'reason', inv.status);
    end if;
    if inv.expires_at < now() then
        update public.invitations set status = 'expired' where id = inv.id;
        return jsonb_build_object('ok', false, 'reason', 'expired');
    end if;

    if inv.kind = 'internal' then
        insert into public.company_members (company_id, user_id, role) values (inv.company_id, uid, inv.role)
        on conflict (company_id, user_id) do update set status = 'active', deactivated_at = null;
        foreach pid in array inv.project_ids loop
            insert into public.project_members (project_id, user_id, role)
            select pid, uid, 'member' from public.projects p where p.id = pid and p.company_id = inv.company_id
            on conflict (project_id, user_id) do nothing;
        end loop;
    else
        insert into public.client_memberships (company_id, client_org_id, user_id, role)
        values (inv.company_id, inv.client_org_id, uid, inv.client_role)
        on conflict (client_org_id, user_id) do update set status = 'active', role = excluded.role;
        foreach pid in array inv.project_ids loop
            insert into public.project_members (project_id, user_id, role)
            select pid, uid, 'client' from public.projects p where p.id = pid and p.company_id = inv.company_id
            on conflict (project_id, user_id) do nothing;
        end loop;
    end if;

    update public.invitations set status = 'accepted', accepted_by = uid, responded_at = now() where id = inv.id;
    -- Any open join request for the same workspace is settled by the invite.
    update public.join_requests set status = 'approved', decided_at = now() where company_id = inv.company_id and user_id = uid and status = 'pending';
    update public.profiles set last_company_id = inv.company_id where id = uid;
    return jsonb_build_object('ok', true, 'kind', inv.kind, 'company_id', inv.company_id, 'already', false);
end;
$$;

-- Decline (notifies the inviter in app) or ask the inviter for a new invite after it expired.
create or replace function public.respond_to_invitation(p_token text, p_action text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    uid uuid := (select auth.uid());
    inv public.invitations;
    who text;
begin
    select * into inv from public.invitations where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') for update;
    if not found then
        return jsonb_build_object('ok', false, 'reason', 'not_found');
    end if;
    who := coalesce((select coalesce(p.full_name, p.email) from public.profiles p where p.id = uid), inv.email);

    if p_action = 'decline' then
        if inv.status <> 'sent' then
            return jsonb_build_object('ok', false, 'reason', inv.status);
        end if;
        if uid is null or lower((select u.email from auth.users u where u.id = uid)) <> inv.email then
            return jsonb_build_object('ok', false, 'reason', 'wrong_account');
        end if;
        update public.invitations set status = 'declined', responded_at = now() where id = inv.id;
        insert into public.notifications (company_id, user_id, type, title, body, link)
        values (inv.company_id, inv.invited_by, 'invite_declined', who || ' declined your invitation', inv.email, '/people');
        return jsonb_build_object('ok', true);
    elsif p_action = 'ask_again' then
        if not (inv.status = 'expired' or (inv.status = 'sent' and inv.expires_at < now())) then
            return jsonb_build_object('ok', false, 'reason', 'not_expired');
        end if;
        update public.invitations set status = 'expired' where id = inv.id;
        if exists (select 1 from public.notifications n where n.company_id = inv.company_id and n.user_id = inv.invited_by
                   and n.type = 'invite_renewal_asked' and n.body = inv.email and n.created_at > now() - interval '1 day') then
            return jsonb_build_object('ok', true, 'already', true);
        end if;
        insert into public.notifications (company_id, user_id, type, title, body, link, email_requested)
        values (inv.company_id, inv.invited_by, 'invite_renewal_asked', inv.email || ' asked for a new invitation', inv.email, '/people', true);
        return jsonb_build_object('ok', true);
    end if;
    return jsonb_build_object('ok', false, 'reason', 'unknown_action');
end;
$$;

-- ---------------------------------------------------------------------------
-- Join requests (M01.09; Admins answer them in M03.02).
-- ---------------------------------------------------------------------------
create type public.join_request_status as enum ('pending', 'approved', 'declined', 'cancelled', 'expired');

create table public.join_requests (
    id uuid primary key default gen_random_uuid(),
    company_id uuid not null references public.companies (id) on delete cascade,
    user_id uuid not null references auth.users (id) on delete cascade,
    status public.join_request_status not null default 'pending',
    role_granted public.company_role,
    expires_at timestamptz not null default now() + interval '7 days',
    decided_by uuid references auth.users (id) on delete set null,
    decided_at timestamptz,
    created_at timestamptz not null default now()
);

create unique index join_requests_one_pending on public.join_requests (company_id, user_id) where status = 'pending';
create index join_requests_user_idx on public.join_requests (user_id, created_at desc);

alter table public.join_requests enable row level security;

create policy "join_requests: requester and admins read" on public.join_requests
    for select to authenticated
    using (user_id = (select auth.uid()) or public.is_company_admin(company_id));

create policy "join_requests: admins answer" on public.join_requests
    for update to authenticated
    using (public.is_company_admin(company_id))
    with check (public.is_company_admin(company_id));

-- Send a request: notifies every Admin in app, and by email through the scheduled job.
create or replace function public.request_to_join(p_company uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    uid uuid := (select auth.uid());
    who text;
    req public.join_requests;
begin
    if uid is null then
        raise exception 'not_authenticated' using errcode = '28000';
    end if;
    if not exists (select 1 from auth.users u where u.id = uid and u.email_confirmed_at is not null) then
        return jsonb_build_object('ok', false, 'reason', 'not_verified');
    end if;
    if not exists (select 1 from public.companies c where c.id = p_company) then
        return jsonb_build_object('ok', false, 'reason', 'not_found');
    end if;
    if exists (select 1 from public.company_members m where m.company_id = p_company and m.user_id = uid and m.status = 'active') then
        return jsonb_build_object('ok', false, 'reason', 'already_member');
    end if;
    -- An old pending request past its 7 days no longer blocks a new one.
    update public.join_requests set status = 'expired' where company_id = p_company and user_id = uid and status = 'pending' and expires_at < now();
    select * into req from public.join_requests where company_id = p_company and user_id = uid and status = 'pending';
    if found then
        return jsonb_build_object('ok', true, 'id', req.id, 'already', true);
    end if;

    insert into public.join_requests (company_id, user_id) values (p_company, uid) returning * into req;
    select coalesce(p.full_name, p.email) into who from public.profiles p where p.id = uid;
    insert into public.notifications (company_id, user_id, type, title, body, link, email_requested)
    select p_company, m.user_id, 'join_request', who || ' asked to join your workspace',
           (select p.email from public.profiles p where p.id = uid), '/people?tab=requests', true
    from public.company_members m where m.company_id = p_company and m.role = 'admin' and m.status = 'active';
    return jsonb_build_object('ok', true, 'id', req.id, 'already', false);
end;
$$;

create or replace function public.cancel_join_request(p_id uuid)
returns boolean
language sql
security definer
set search_path = ''
as $$
    update public.join_requests set status = 'cancelled', decided_at = now()
    where id = p_id and user_id = (select auth.uid()) and status = 'pending'
    returning true;
$$;

-- The requester's requests, with the workspace name and who was asked (Admins' names only).
create or replace function public.my_join_requests()
returns table (id uuid, company_id uuid, company_name text, status text, created_at timestamptz, expires_at timestamptz, decided_at timestamptz, admins text[])
language sql
stable
security definer
set search_path = ''
as $$
    select r.id, r.company_id, c.name,
           case when r.status = 'pending' and r.expires_at < now() then 'expired' else r.status::text end,
           r.created_at, r.expires_at, r.decided_at,
           array(select coalesce(p.full_name, 'An admin') from public.company_members m join public.profiles p on p.id = m.user_id
                 where m.company_id = r.company_id and m.role = 'admin' and m.status = 'active' order by p.full_name)
    from public.join_requests r join public.companies c on c.id = r.company_id
    where r.user_id = (select auth.uid())
    order by r.created_at desc
    limit 10;
$$;

-- ---------------------------------------------------------------------------
-- Memberships across workspaces and client portals, for routing and the switcher (M01.03).
-- ---------------------------------------------------------------------------
create or replace function public.my_memberships()
returns table (company_id uuid, company_name text, logo_url text, kind text, role text, client_org_name text, welcomed boolean, unread integer)
language sql
stable
security definer
set search_path = ''
as $$
    select c.id, c.name, c.logo_url, 'internal', m.role::text, null::text, m.welcomed_at is not null,
           (select count(*)::int from public.notifications n where n.company_id = c.id and n.user_id = m.user_id and n.in_app and n.read_at is null)
    from public.company_members m join public.companies c on c.id = m.company_id
    where m.user_id = (select auth.uid()) and m.status = 'active'
    union all
    select c.id, c.name, c.logo_url, 'client', cm.role::text, o.name, cm.welcomed_at is not null,
           (select count(*)::int from public.notifications n where n.company_id = c.id and n.user_id = cm.user_id and n.in_app and n.read_at is null)
    from public.client_memberships cm
    join public.companies c on c.id = cm.company_id
    join public.client_organisations o on o.id = cm.client_org_id
    where cm.user_id = (select auth.uid()) and cm.status = 'active'
      and not exists (select 1 from public.company_members m2 where m2.company_id = cm.company_id and m2.user_id = cm.user_id and m2.status = 'active');
$$;

create or replace function public.mark_welcomed(p_company uuid)
returns void
language sql
security definer
set search_path = ''
as $$
    update public.company_members set welcomed_at = coalesce(welcomed_at, now()) where company_id = p_company and user_id = (select auth.uid());
    update public.client_memberships set welcomed_at = coalesce(welcomed_at, now()) where company_id = p_company and user_id = (select auth.uid());
$$;

-- ---------------------------------------------------------------------------
-- Scheduled job helpers (service role only): emails for system notifications,
-- and removing accounts never verified within 7 days.
-- ---------------------------------------------------------------------------
create or replace function public.notifications_needing_email(p_limit integer)
returns table (id uuid, company_id uuid, company_name text, user_id uuid, email text, title text, body text, link text, type text)
language sql
stable
security definer
set search_path = ''
as $$
    select n.id, n.company_id, c.name, n.user_id, p.email, n.title, n.body, n.link, n.type
    from public.notifications n
    join public.profiles p on p.id = n.user_id
    join public.companies c on c.id = n.company_id
    where n.email_requested and n.emailed_at is null
    order by n.created_at
    limit p_limit;
$$;

create or replace function public.mark_notification_emailed(p_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
    update public.notifications set emailed_at = now() where id = p_id;
$$;

create or replace function public.purge_unverified_accounts()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
    removed integer;
begin
    delete from auth.users where email_confirmed_at is null and created_at < now() - interval '7 days';
    get diagnostics removed = row_count;
    return removed;
end;
$$;

-- ---------------------------------------------------------------------------
-- Who may call what.
-- ---------------------------------------------------------------------------
revoke execute on function public.company_match_key(text) from public, anon;
revoke execute on function public.is_public_domain(text) from public, anon;
grant execute on function public.company_match_key(text) to authenticated;
grant execute on function public.is_public_domain(text) to authenticated;

revoke execute on function public.invitation_preview(text) from public;
revoke execute on function public.confirm_invited_email(text) from public;
grant execute on function public.invitation_preview(text) to anon, authenticated;
grant execute on function public.confirm_invited_email(text) to anon, authenticated;

revoke execute on function public.accept_invitation(text) from public, anon;
revoke execute on function public.respond_to_invitation(text, text) from public;
grant execute on function public.accept_invitation(text) to authenticated;
grant execute on function public.respond_to_invitation(text, text) to anon, authenticated;

revoke execute on function public.request_to_join(uuid) from public, anon;
revoke execute on function public.cancel_join_request(uuid) from public, anon;
revoke execute on function public.my_join_requests() from public, anon;
revoke execute on function public.my_memberships() from public, anon;
revoke execute on function public.mark_welcomed(uuid) from public, anon;
grant execute on function public.request_to_join(uuid) to authenticated;
grant execute on function public.cancel_join_request(uuid) to authenticated;
grant execute on function public.my_join_requests() to authenticated;
grant execute on function public.my_memberships() to authenticated;
grant execute on function public.mark_welcomed(uuid) to authenticated;

revoke execute on function public.notifications_needing_email(integer) from public, anon, authenticated;
revoke execute on function public.mark_notification_emailed(uuid) from public, anon, authenticated;
revoke execute on function public.purge_unverified_accounts() from public, anon, authenticated;
grant execute on function public.notifications_needing_email(integer) to service_role;
grant execute on function public.mark_notification_emailed(uuid) to service_role;
grant execute on function public.purge_unverified_accounts() to service_role;
