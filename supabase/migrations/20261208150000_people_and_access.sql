-- Spec A, M03 People, Roles and Access.
--
-- Every change to who is in a workspace, a client organisation or a project goes through a security
-- definer function here, so the rules (last Admin, at least one PM, PMs only inside their own projects)
-- hold whatever calls them. Reads that join people across tables are functions too, because profiles
-- are private to teammates and client users are not teammates.
--
-- Check: supabase/checks/20261208150000_people_and_access.sql

-- ---------------------------------------------------------------------------
-- 1. Columns
-- ---------------------------------------------------------------------------

-- Removed people keep their row so history, tasks and records still show their name (M03.07).
alter type public.membership_status add value if not exists 'removed';

alter table public.company_members
    add column last_active_at timestamptz,
    add column changed_by uuid references auth.users (id) on delete set null;

alter table public.invitations
    add column project_roles jsonb not null default '{}'::jsonb,   -- { "<project id>": "pm" | "member" | "client" }
    add column is_approver boolean not null default false,
    add column invitee_name text check (invitee_name is null or char_length(invitee_name) <= 120),
    add column note text check (note is null or char_length(note) <= 1000);

alter table public.join_requests
    add column decline_reason text check (decline_reason is null or char_length(decline_reason) <= 500);

alter table public.client_memberships
    add column invited_by uuid references auth.users (id) on delete set null,
    add column removed_at timestamptz;

-- Internal Leadership is read only: it can't add or change clients.
drop policy "client_organisations: admins and members change" on public.client_organisations;
create policy "client_organisations: admins and members change" on public.client_organisations
    for update to authenticated
    using (public.is_company_member(company_id) and not exists (
        select 1 from public.company_members m where m.company_id = client_organisations.company_id and m.user_id = (select auth.uid()) and m.role::text = 'leadership'))
    with check (public.is_company_member(company_id));

-- Removed and deactivated people no longer read their former teammates' profiles.
create or replace function public.shares_company_with(other_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1
        from public.company_members a
        join public.company_members b on a.company_id = b.company_id
        where a.user_id = (select auth.uid()) and a.status = 'active' and b.user_id = other_user
    );
$$;

-- ---------------------------------------------------------------------------
-- 2. Small helpers
-- ---------------------------------------------------------------------------

-- The caller's workspace role, only while active in a live workspace.
create or replace function public.my_role_in(target_company uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
    select m.role::text from public.company_members m join public.companies c on c.id = m.company_id
    where m.company_id = target_company and m.user_id = (select auth.uid()) and m.status = 'active' and c.deleted_at is null;
$$;

-- PM of at least one project in the workspace (Product Definition 6: PMs see Clients, People and Reports).
create or replace function public.is_pm_in(target_company uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select public.is_company_member(target_company) and exists (
        select 1 from public.project_members pm join public.projects p on p.id = pm.project_id
        where p.company_id = target_company and pm.user_id = (select auth.uid()) and pm.role = 'pm'
    );
$$;

-- Who may see the People and Clients pages: Admins, Internal Leadership and PMs.
create or replace function public.sees_people(target_company uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select coalesce(public.my_role_in(target_company) in ('admin', 'leadership'), false) or public.is_pm_in(target_company);
$$;

-- Active Admins left if one person stopped being Admin.
create or replace function public.admins_without(target_company uuid, target_user uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
    select count(*)::int from public.company_members m
    where m.company_id = target_company and m.status = 'active' and m.role = 'admin' and m.user_id <> target_user;
$$;

revoke execute on function public.my_role_in(uuid) from public, anon;
revoke execute on function public.is_pm_in(uuid) from public, anon;
revoke execute on function public.sees_people(uuid) from public, anon;
revoke execute on function public.admins_without(uuid, uuid) from public, anon, authenticated;
grant execute on function public.my_role_in(uuid) to authenticated;
grant execute on function public.is_pm_in(uuid) to authenticated;
grant execute on function public.sees_people(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. A project always keeps at least one PM (M03.06). Enforced on the table itself.
-- Deleting the project or the workspace is allowed: by then the parent row is gone.
-- ---------------------------------------------------------------------------
create or replace function public.keep_one_pm()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    if old.role = 'pm' and (tg_op = 'DELETE' or new.role <> 'pm')
       and exists (select 1 from public.projects p join public.companies c on c.id = p.company_id where p.id = old.project_id)
       and not exists (select 1 from public.project_members o where o.project_id = old.project_id and o.role = 'pm' and o.user_id <> old.user_id) then
        raise exception 'last_pm' using errcode = 'P0001', hint = 'A project always needs at least one PM.';
    end if;
    return coalesce(new, old);
end;
$$;
create trigger project_members_keep_one_pm before delete or update of role on public.project_members
    for each row execute function public.keep_one_pm();
revoke execute on function public.keep_one_pm() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Invitations (M03.01, M03.04)
-- ---------------------------------------------------------------------------

-- Before sending: who each address already is, so the dialog can skip or warn (M03.01 edge cases).
create or replace function public.invite_email_check(p_company uuid, p_emails text[])
returns table (email text, state text, detail text)
language sql
stable
security definer
set search_path = ''
as $$
    with e as (select distinct lower(trim(x)) as email from unnest(p_emails) x where trim(x) <> '')
    select e.email,
        case
            when m.status = 'active' then 'member'
            when m.status = 'deactivated' then 'deactivated'
            when cm.id is not null then 'client_user'
            when i.id is not null then 'invited'
            else 'new'
        end,
        case
            when m.user_id is not null then coalesce(p.full_name, p.email)
            when cm.id is not null then o.name
            else null
        end
    from e
    left join auth.users u on lower(u.email) = e.email
    left join public.profiles p on p.id = u.id
    left join public.company_members m on m.company_id = p_company and m.user_id = u.id and m.status::text <> 'removed'
    left join lateral (select c.id, c.client_org_id from public.client_memberships c where c.company_id = p_company and c.user_id = u.id and c.status = 'active' limit 1) cm on true
    left join public.client_organisations o on o.id = cm.client_org_id
    left join lateral (select i.id from public.invitations i where i.company_id = p_company and i.email = e.email and i.status = 'sent' and i.expires_at > now() limit 1) i on true
    where public.sees_people(p_company);
$$;

-- Send one invitation. The server makes the random token; only its hash arrives here.
create or replace function public.send_invitation(
    p_company uuid,
    p_kind text,
    p_email text,
    p_role text,
    p_client_org uuid,
    p_client_role text,
    p_approver boolean,
    p_project_roles jsonb,
    p_name text,
    p_note text,
    p_token_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    uid uuid := (select auth.uid());
    my_role text := public.my_role_in(p_company);
    is_admin boolean := my_role = 'admin';
    addr text := lower(trim(p_email));
    roles jsonb := coalesce(p_project_roles, '{}'::jsonb);
    pid text;
    prole text;
    target uuid;
    added int := 0;
    inv_id uuid;
begin
    if my_role is null or my_role = 'leadership' then
        return jsonb_build_object('ok', false, 'reason', 'not_allowed');
    end if;
    if addr !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
        return jsonb_build_object('ok', false, 'reason', 'invalid_email');
    end if;
    if jsonb_typeof(roles) <> 'object' then
        return jsonb_build_object('ok', false, 'reason', 'invalid_projects');
    end if;

    -- Every project named must be in this workspace, and a PM may only use their own projects.
    for pid, prole in select key, value #>> '{}' from jsonb_each(roles) loop
        if not exists (select 1 from public.projects p where p.id::text = pid and p.company_id = p_company
                       and (p_kind = 'internal' or p.client_org_id = p_client_org)) then
            return jsonb_build_object('ok', false, 'reason', 'invalid_projects');
        end if;
        if (p_kind = 'internal' and prole not in ('pm', 'member')) or (p_kind = 'client' and prole <> 'client') then
            return jsonb_build_object('ok', false, 'reason', 'invalid_projects');
        end if;
        if not is_admin and not public.can_manage_project(pid::uuid) then
            return jsonb_build_object('ok', false, 'reason', 'not_your_project');
        end if;
    end loop;

    select u.id into target from auth.users u where lower(u.email) = addr;

    if p_kind = 'internal' then
        if p_role not in ('admin', 'member', 'leadership') then
            return jsonb_build_object('ok', false, 'reason', 'invalid_role');
        end if;
        if not is_admin and (p_role <> 'member' or roles = '{}'::jsonb) then
            return jsonb_build_object('ok', false, 'reason', 'pm_members_only');
        end if;
        -- Already here: add them to the chosen projects instead.
        if target is not null and exists (select 1 from public.company_members m where m.company_id = p_company and m.user_id = target and m.status = 'active') then
            for pid, prole in select key, value #>> '{}' from jsonb_each(roles) loop
                insert into public.project_members (project_id, user_id, company_id, role, added_by)
                values (pid::uuid, target, p_company, prole::public.project_role, uid)
                on conflict (project_id, user_id) do nothing;
                if found then added := added + 1; end if;
            end loop;
            return jsonb_build_object('ok', true, 'outcome', 'already_member', 'added_to_projects', added);
        end if;
    elsif p_kind = 'client' then
        if p_client_role not in ('executive', 'project_member') then
            return jsonb_build_object('ok', false, 'reason', 'invalid_role');
        end if;
        if not exists (select 1 from public.client_organisations o where o.id = p_client_org and o.company_id = p_company and o.archived_at is null) then
            return jsonb_build_object('ok', false, 'reason', 'invalid_client');
        end if;
        if p_client_role = 'project_member' and roles = '{}'::jsonb then
            return jsonb_build_object('ok', false, 'reason', 'projects_required');
        end if;
        if not is_admin and p_client_role = 'executive' and not exists (
            select 1 from public.project_members pm join public.projects p on p.id = pm.project_id
            where p.client_org_id = p_client_org and pm.user_id = uid and pm.role = 'pm') then
            return jsonb_build_object('ok', false, 'reason', 'not_your_project');
        end if;
        if target is not null and exists (select 1 from public.company_members m where m.company_id = p_company and m.user_id = target and m.status = 'active') then
            return jsonb_build_object('ok', false, 'reason', 'internal_member');
        end if;
        if target is not null and exists (select 1 from public.client_memberships c where c.client_org_id = p_client_org and c.user_id = target and c.status = 'active') then
            for pid in select key from jsonb_each(roles) loop
                insert into public.project_members (project_id, user_id, company_id, role, added_by)
                values (pid::uuid, target, p_company, 'client', uid)
                on conflict (project_id, user_id) do nothing;
                if found then added := added + 1; end if;
            end loop;
            return jsonb_build_object('ok', true, 'outcome', 'already_member', 'added_to_projects', added);
        end if;
    else
        return jsonb_build_object('ok', false, 'reason', 'invalid_kind');
    end if;

    -- A new invite to the same address replaces the old one (its link stops working).
    update public.invitations set status = 'revoked', responded_at = now()
    where company_id = p_company and email = addr and kind::text = p_kind and status = 'sent';

    insert into public.invitations (company_id, kind, email, role, client_org_id, client_role, is_approver, project_ids, project_roles,
                                    invitee_name, note, token_hash, invited_by)
    values (p_company, p_kind::public.invite_kind, addr,
            case when p_kind = 'internal' then p_role::public.company_role end,
            case when p_kind = 'client' then p_client_org end,
            case when p_kind = 'client' then p_client_role::public.client_role end,
            p_kind = 'client' and coalesce(p_approver, false),
            coalesce((select array_agg(key::uuid) from jsonb_object_keys(roles) key), '{}'),
            roles, nullif(trim(p_name), ''), nullif(trim(p_note), ''), p_token_hash, uid)
    returning id into inv_id;
    return jsonb_build_object('ok', true, 'outcome', 'invited', 'id', inv_id);
end;
$$;

-- Resend or Copy invite link: a fresh 7 day link; the old one stops working at once.
create or replace function public.renew_invitation(p_id uuid, p_token_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    inv public.invitations;
begin
    select * into inv from public.invitations where id = p_id for update;
    if not found or not (public.is_company_admin(inv.company_id) or (inv.invited_by = (select auth.uid()) and public.is_company_member(inv.company_id))) then
        return jsonb_build_object('ok', false, 'reason', 'not_found');
    end if;
    if inv.status not in ('sent', 'expired') then
        return jsonb_build_object('ok', false, 'reason', inv.status::text);
    end if;
    update public.invitations set token_hash = p_token_hash, status = 'sent', expires_at = now() + interval '7 days' where id = p_id;
    return jsonb_build_object('ok', true, 'email', inv.email, 'kind', inv.kind);
end;
$$;

create or replace function public.revoke_invitation(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    inv public.invitations;
begin
    select * into inv from public.invitations where id = p_id for update;
    if not found or not (public.is_company_admin(inv.company_id) or (inv.invited_by = (select auth.uid()) and public.is_company_member(inv.company_id))) then
        return jsonb_build_object('ok', false, 'reason', 'not_found');
    end if;
    if inv.status not in ('sent', 'expired') then
        return jsonb_build_object('ok', false, 'reason', inv.status::text);
    end if;
    update public.invitations set status = 'revoked', responded_at = now() where id = p_id;
    return jsonb_build_object('ok', true, 'email', inv.email);
end;
$$;

-- Accept now applies the project role chosen for each project and the Approver switch.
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
    if exists (select 1 from public.companies c where c.id = inv.company_id and c.deleted_at is not null) then
        return jsonb_build_object('ok', false, 'reason', 'revoked');
    end if;

    if inv.kind = 'internal' then
        insert into public.company_members (company_id, user_id, role) values (inv.company_id, uid, inv.role)
        on conflict (company_id, user_id) do update set status = 'active', deactivated_at = null, role = excluded.role;
        foreach pid in array inv.project_ids loop
            insert into public.project_members (project_id, user_id, company_id, role, added_by)
            select pid, uid, p.company_id, coalesce(inv.project_roles ->> pid::text, 'member')::public.project_role, inv.invited_by
            from public.projects p where p.id = pid and p.company_id = inv.company_id
            on conflict (project_id, user_id) do update set role = excluded.role
                where public.project_members.role = 'member' and excluded.role = 'pm';
        end loop;
    else
        if exists (select 1 from public.client_organisations o where o.id = inv.client_org_id and o.archived_at is not null) then
            return jsonb_build_object('ok', false, 'reason', 'revoked');
        end if;
        insert into public.client_memberships (company_id, client_org_id, user_id, role, is_approver, invited_by)
        values (inv.company_id, inv.client_org_id, uid, inv.client_role, inv.is_approver, inv.invited_by)
        on conflict (client_org_id, user_id) do update set status = 'active', removed_at = null, role = excluded.role, is_approver = excluded.is_approver;
        foreach pid in array inv.project_ids loop
            insert into public.project_members (project_id, user_id, company_id, role, added_by)
            select pid, uid, p.company_id, 'client', inv.invited_by from public.projects p
            where p.id = pid and p.company_id = inv.company_id and p.client_org_id = inv.client_org_id
            on conflict (project_id, user_id) do nothing;
        end loop;
    end if;

    update public.invitations set status = 'accepted', accepted_by = uid, responded_at = now() where id = inv.id;
    update public.join_requests set status = 'approved', decided_at = now() where company_id = inv.company_id and user_id = uid and status = 'pending';
    update public.profiles set last_company_id = inv.company_id where id = uid;
    return jsonb_build_object('ok', true, 'kind', inv.kind, 'company_id', inv.company_id, 'already', false);
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Join requests (M03.02): the first Admin to answer decides.
-- ---------------------------------------------------------------------------
create or replace function public.answer_join_request(p_id uuid, p_approve boolean, p_role text, p_project_roles jsonb, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    uid uuid := (select auth.uid());
    jr public.join_requests;
    pid text;
    prole text;
begin
    select * into jr from public.join_requests where id = p_id for update;
    if not found or not public.is_company_admin(jr.company_id) then
        return jsonb_build_object('ok', false, 'reason', 'not_found');
    end if;
    if jr.status <> 'pending' then
        return jsonb_build_object('ok', false, 'reason', 'answered', 'status', jr.status,
            'by', (select coalesce(p.full_name, p.email) from public.profiles p where p.id = jr.decided_by));
    end if;
    if jr.expires_at < now() then
        update public.join_requests set status = 'expired' where id = p_id;
        return jsonb_build_object('ok', false, 'reason', 'expired');
    end if;

    if p_approve then
        if p_role not in ('admin', 'member', 'leadership') then
            return jsonb_build_object('ok', false, 'reason', 'invalid_role');
        end if;
        for pid, prole in select key, value #>> '{}' from jsonb_each(coalesce(p_project_roles, '{}'::jsonb)) loop
            if prole not in ('pm', 'member') or not exists (select 1 from public.projects p where p.id::text = pid and p.company_id = jr.company_id) then
                return jsonb_build_object('ok', false, 'reason', 'invalid_projects');
            end if;
        end loop;
        insert into public.company_members (company_id, user_id, role, changed_by) values (jr.company_id, jr.user_id, p_role::public.company_role, uid)
        on conflict (company_id, user_id) do update set status = 'active', deactivated_at = null, role = excluded.role, changed_by = uid;
        for pid, prole in select key, value #>> '{}' from jsonb_each(coalesce(p_project_roles, '{}'::jsonb)) loop
            insert into public.project_members (project_id, user_id, company_id, role, added_by)
            values (pid::uuid, jr.user_id, jr.company_id, prole::public.project_role, uid)
            on conflict (project_id, user_id) do nothing;
        end loop;
        update public.join_requests set status = 'approved', role_granted = p_role::public.company_role, decided_by = uid, decided_at = now() where id = p_id;
    else
        update public.join_requests set status = 'declined', decline_reason = nullif(trim(p_reason), ''), decided_by = uid, decided_at = now() where id = p_id;
    end if;
    return jsonb_build_object('ok', true, 'user_id', jr.user_id, 'company_id', jr.company_id);
end;
$$;

-- The requester sees the reason on their join request screen (M01.09.S2).
drop function if exists public.my_join_requests();
create or replace function public.my_join_requests()
returns table (id uuid, company_id uuid, company_name text, status text, created_at timestamptz, expires_at timestamptz, decided_at timestamptz, admins text[], decline_reason text)
language sql
stable
security definer
set search_path = ''
as $$
    select r.id, r.company_id, c.name,
           case when r.status = 'pending' and r.expires_at < now() then 'expired' else r.status::text end,
           r.created_at, r.expires_at, r.decided_at,
           array(select coalesce(p.full_name, 'An admin') from public.company_members m join public.profiles p on p.id = m.user_id
                 where m.company_id = r.company_id and m.role = 'admin' and m.status = 'active' order by p.full_name),
           r.decline_reason
    from public.join_requests r join public.companies c on c.id = r.company_id
    where r.user_id = (select auth.uid())
    order by r.created_at desc
    limit 10;
$$;

-- ---------------------------------------------------------------------------
-- 6. Change role, deactivate, remove, leave (M03.07)
-- ---------------------------------------------------------------------------
create or replace function public.set_member_role(p_company uuid, p_user uuid, p_role text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    m public.company_members;
begin
    if not public.is_company_admin(p_company) then
        return jsonb_build_object('ok', false, 'reason', 'not_allowed');
    end if;
    if p_role not in ('admin', 'member', 'leadership') then
        return jsonb_build_object('ok', false, 'reason', 'invalid_role');
    end if;
    select * into m from public.company_members where company_id = p_company and user_id = p_user for update;
    if not found or m.status::text = 'removed' then
        return jsonb_build_object('ok', false, 'reason', 'not_found');
    end if;
    if m.role = 'admin' and p_role <> 'admin' and public.admins_without(p_company, p_user) = 0 then
        return jsonb_build_object('ok', false, 'reason', 'last_admin');
    end if;
    update public.company_members set role = p_role::public.company_role, changed_by = (select auth.uid()) where company_id = p_company and user_id = p_user;
    return jsonb_build_object('ok', true, 'from', m.role, 'to', p_role);
end;
$$;

create or replace function public.set_member_active(p_company uuid, p_user uuid, p_active boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    m public.company_members;
begin
    if not public.is_company_admin(p_company) then
        return jsonb_build_object('ok', false, 'reason', 'not_allowed');
    end if;
    if p_user = (select auth.uid()) then
        return jsonb_build_object('ok', false, 'reason', 'self');
    end if;
    select * into m from public.company_members where company_id = p_company and user_id = p_user for update;
    if not found or m.status::text = 'removed' then
        return jsonb_build_object('ok', false, 'reason', 'not_found');
    end if;
    if not p_active and m.role = 'admin' and public.admins_without(p_company, p_user) = 0 then
        return jsonb_build_object('ok', false, 'reason', 'last_admin');
    end if;
    update public.company_members
    set status = case when p_active then 'active'::public.membership_status else 'deactivated'::public.membership_status end,
        deactivated_at = case when p_active then null else now() end,
        changed_by = (select auth.uid())
    where company_id = p_company and user_id = p_user;
    return jsonb_build_object('ok', true);
end;
$$;

-- What a person leaves behind, for the Remove dialog: projects where they are the only PM, and all their projects.
create or replace function public.member_footprint(p_company uuid, p_user uuid)
returns table (project_id uuid, project_name text, project_role text, only_pm boolean)
language sql
stable
security definer
set search_path = ''
as $$
    select p.id, p.name, pm.role::text,
           pm.role = 'pm' and not exists (select 1 from public.project_members o where o.project_id = p.id and o.role = 'pm' and o.user_id <> p_user)
    from public.project_members pm join public.projects p on p.id = pm.project_id
    where p.company_id = p_company and pm.user_id = p_user
      and (public.is_company_admin(p_company) or p_user = (select auth.uid()))
    order by p.name;
$$;

-- Remove (by an Admin) or leave (by the person): new PMs must be named for projects they lead alone.
create or replace function public.remove_member(p_company uuid, p_user uuid, p_new_pms jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    uid uuid := (select auth.uid());
    m public.company_members;
    r record;
    new_pm uuid;
    missing jsonb := '[]'::jsonb;
    moved int := 0;
begin
    if not (public.is_company_admin(p_company) or (p_user = uid and public.is_company_member(p_company))) then
        return jsonb_build_object('ok', false, 'reason', 'not_allowed');
    end if;
    select * into m from public.company_members where company_id = p_company and user_id = p_user for update;
    if not found or m.status::text = 'removed' then
        return jsonb_build_object('ok', false, 'reason', 'not_found');
    end if;
    if m.role = 'admin' and public.admins_without(p_company, p_user) = 0 then
        return jsonb_build_object('ok', false, 'reason', 'last_admin');
    end if;

    for r in select f.project_id, f.project_name from public.member_footprint(p_company, p_user) f where f.only_pm loop
        new_pm := nullif(coalesce(p_new_pms, '{}'::jsonb) ->> r.project_id::text, '')::uuid;
        if new_pm is null or new_pm = p_user or not exists (
            select 1 from public.company_members o where o.company_id = p_company and o.user_id = new_pm and o.status = 'active' and o.role::text <> 'leadership') then
            missing := missing || jsonb_build_object('id', r.project_id, 'name', r.project_name);
        end if;
    end loop;
    if jsonb_array_length(missing) > 0 then
        return jsonb_build_object('ok', false, 'reason', 'needs_pm', 'projects', missing);
    end if;

    for r in select f.project_id from public.member_footprint(p_company, p_user) f where f.only_pm loop
        insert into public.project_members (project_id, user_id, company_id, role, added_by)
        values (r.project_id, (p_new_pms ->> r.project_id::text)::uuid, p_company, 'pm', uid)
        on conflict (project_id, user_id) do update set role = 'pm';
        moved := moved + 1;
    end loop;

    delete from public.project_members pm using public.projects p
    where p.id = pm.project_id and p.company_id = p_company and pm.user_id = p_user;
    update public.company_members set status = 'removed', deactivated_at = now(), changed_by = uid where company_id = p_company and user_id = p_user;
    update public.profiles set last_company_id = null where id = p_user and last_company_id = p_company;
    return jsonb_build_object('ok', true, 'new_pms', moved);
end;
$$;

-- Last active per workspace, at most once every 15 minutes (People directory).
create or replace function public.touch_membership(p_company uuid)
returns void
language sql
security definer
set search_path = ''
as $$
    update public.company_members set last_active_at = now()
    where company_id = p_company and user_id = (select auth.uid()) and status = 'active'
      and (last_active_at is null or last_active_at < now() - interval '15 minutes');
$$;

-- ---------------------------------------------------------------------------
-- 7. People directory (M03.08): members, open invites, and join requests for Admins.
-- ---------------------------------------------------------------------------
create or replace function public.workspace_people(p_company uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
    select case when not public.sees_people(p_company) then null else jsonb_build_object(
        'members', coalesce((
            select jsonb_agg(jsonb_build_object(
                'user_id', m.user_id, 'name', p.full_name, 'email', p.email, 'role', m.role, 'status', m.status,
                'last_active_at', m.last_active_at, 'joined_at', m.created_at,
                'projects', coalesce((select jsonb_agg(jsonb_build_object('id', pr.id, 'name', pr.name, 'role', pm.role) order by pr.name)
                                      from public.project_members pm join public.projects pr on pr.id = pm.project_id
                                      where pr.company_id = p_company and pm.user_id = m.user_id), '[]'::jsonb))
                order by lower(coalesce(p.full_name, p.email)))
            from public.company_members m join public.profiles p on p.id = m.user_id
            where m.company_id = p_company and m.status::text <> 'removed'), '[]'::jsonb),
        'invites', coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', i.id, 'email', i.email, 'name', i.invitee_name, 'role', i.role, 'status',
                case when i.status = 'sent' and i.expires_at < now() then 'expired' else i.status::text end,
                'expires_at', i.expires_at, 'created_at', i.created_at, 'invited_by', coalesce(ip.full_name, ip.email),
                'mine', i.invited_by = (select auth.uid()),
                'projects', coalesce((select jsonb_agg(jsonb_build_object('id', pr.id, 'name', pr.name, 'role', i.project_roles ->> pr.id::text) order by pr.name)
                                      from public.projects pr where pr.id = any (i.project_ids)), '[]'::jsonb))
                order by i.created_at desc)
            from public.invitations i left join public.profiles ip on ip.id = i.invited_by
            where i.company_id = p_company and i.kind = 'internal' and i.status in ('sent', 'expired')
              and (public.is_company_admin(p_company) or i.invited_by = (select auth.uid()))), '[]'::jsonb),
        'requests', coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', r.id, 'user_id', r.user_id, 'name', p.full_name, 'email', p.email, 'status', r.status,
                'created_at', r.created_at, 'decided_at', r.decided_at, 'decided_by', coalesce(dp.full_name, dp.email))
                order by r.created_at desc)
            from public.join_requests r join public.profiles p on p.id = r.user_id left join public.profiles dp on dp.id = r.decided_by
            where r.company_id = p_company and public.is_company_admin(p_company)
              and (r.status = 'pending' and r.expires_at > now() or r.decided_at > now() - interval '7 days')), '[]'::jsonb)
    ) end;
$$;

-- ---------------------------------------------------------------------------
-- 8. Clients (M03.03, M03.04, M03.05)
-- ---------------------------------------------------------------------------

-- Admins, and Team Members who lead a project of that client, manage its people.
create or replace function public.can_manage_client(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1 from public.client_organisations o
        where o.id = p_org and (public.is_company_admin(o.company_id) or (public.is_company_member(o.company_id) and exists (
            select 1 from public.project_members pm join public.projects p on p.id = pm.project_id
            where p.client_org_id = o.id and pm.user_id = (select auth.uid()) and pm.role = 'pm')))
    );
$$;

create or replace function public.client_people(p_org uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
    select case when not exists (select 1 from public.client_organisations o where o.id = p_org and public.sees_people(o.company_id)) then null
    else jsonb_build_object(
        'can_manage', public.can_manage_client(p_org),
        'people', coalesce((
            select jsonb_agg(jsonb_build_object(
                'membership_id', c.id, 'user_id', c.user_id, 'name', p.full_name, 'email', p.email, 'role', c.role,
                'approver', c.is_approver, 'status', c.status, 'joined_at', c.created_at,
                'projects', coalesce((select jsonb_agg(jsonb_build_object('id', pr.id, 'name', pr.name) order by pr.name)
                                      from public.project_members pm join public.projects pr on pr.id = pm.project_id
                                      where pr.client_org_id = p_org and pm.user_id = c.user_id), '[]'::jsonb))
                order by lower(coalesce(p.full_name, p.email)))
            from public.client_memberships c join public.profiles p on p.id = c.user_id
            where c.client_org_id = p_org and c.status = 'active'), '[]'::jsonb),
        'invites', coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', i.id, 'email', i.email, 'name', i.invitee_name, 'role', i.client_role, 'approver', i.is_approver,
                'status', case when i.status = 'sent' and i.expires_at < now() then 'expired' else i.status::text end,
                'created_at', i.created_at, 'mine', i.invited_by = (select auth.uid()),
                'can_manage', public.is_company_admin(i.company_id) or i.invited_by = (select auth.uid()),
                'projects', coalesce((select jsonb_agg(jsonb_build_object('id', pr.id, 'name', pr.name) order by pr.name)
                                      from public.projects pr where pr.id = any (i.project_ids)), '[]'::jsonb))
                order by i.created_at desc)
            from public.invitations i
            where i.client_org_id = p_org and i.kind = 'client' and i.status in ('sent', 'expired')), '[]'::jsonb)
    ) end;
$$;

create or replace function public.set_client_user(p_membership uuid, p_role text, p_approver boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    c public.client_memberships;
begin
    select * into c from public.client_memberships where id = p_membership for update;
    if not found or not public.can_manage_client(c.client_org_id) then
        return jsonb_build_object('ok', false, 'reason', 'not_allowed');
    end if;
    if p_role is not null and p_role not in ('executive', 'project_member') then
        return jsonb_build_object('ok', false, 'reason', 'invalid_role');
    end if;
    update public.client_memberships
    set role = coalesce(p_role::public.client_role, role), is_approver = coalesce(p_approver, is_approver)
    where id = p_membership;
    return jsonb_build_object('ok', true, 'company_id', c.company_id, 'user_id', c.user_id, 'from_role', c.role, 'from_approver', c.is_approver);
end;
$$;

-- Removing a client user ends their portal access; their project memberships go too (M03.07).
create or replace function public.remove_client_user(p_membership uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    c public.client_memberships;
begin
    select * into c from public.client_memberships where id = p_membership for update;
    if not found or not public.can_manage_client(c.client_org_id) then
        return jsonb_build_object('ok', false, 'reason', 'not_allowed');
    end if;
    update public.client_memberships set status = 'deactivated', removed_at = now() where id = p_membership;
    delete from public.project_members pm using public.projects p
    where p.id = pm.project_id and p.client_org_id = c.client_org_id and pm.user_id = c.user_id and pm.role = 'client';
    return jsonb_build_object('ok', true, 'company_id', c.company_id, 'user_id', c.user_id);
end;
$$;

-- Archive only when no active project is left; archived clients' users lose portal access (M03.03).
create or replace function public.set_client_archived(p_org uuid, p_archived boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    o public.client_organisations;
    open_projects jsonb;
begin
    select * into o from public.client_organisations where id = p_org for update;
    if not found or not (public.is_company_admin(o.company_id) or public.is_pm_in(o.company_id)) then
        return jsonb_build_object('ok', false, 'reason', 'not_allowed');
    end if;
    if p_archived then
        select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name), '[]'::jsonb) into open_projects
        from public.projects p where p.client_org_id = p_org and p.status <> 'closed';
        if jsonb_array_length(open_projects) > 0 then
            return jsonb_build_object('ok', false, 'reason', 'active_projects', 'projects', open_projects);
        end if;
    end if;
    update public.client_organisations set archived_at = case when p_archived then now() end where id = p_org;
    return jsonb_build_object('ok', true);
end;
$$;

-- The client portal sees only its projects: every project of the organisation for a Client Executive,
-- the chosen ones for a Client Project Member (M03.04). Status and dates only; details come with Spec D.
create or replace function public.my_portal_projects(p_company uuid)
returns table (id uuid, name text, status text, start_date date, end_date date, client_org_name text)
language sql
stable
security definer
set search_path = ''
as $$
    select p.id, p.name, p.status::text, p.start_date, p.end_date, o.name
    from public.client_memberships c
    join public.client_organisations o on o.id = c.client_org_id and o.archived_at is null
    join public.companies co on co.id = c.company_id and co.deleted_at is null
    join public.projects p on p.client_org_id = c.client_org_id
    where c.company_id = p_company and c.user_id = (select auth.uid()) and c.status = 'active'
      and (c.role = 'executive' or exists (select 1 from public.project_members pm where pm.project_id = p.id and pm.user_id = c.user_id))
    order by p.name;
$$;

-- Portal access ends when the client organisation is archived.
create or replace function public.my_memberships()
returns table (company_id uuid, company_name text, logo_url text, kind text, role text, client_org_name text, welcomed boolean, unread integer, deleted_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
    select c.id, c.name, c.logo_url, 'internal', m.role::text, null::text, m.welcomed_at is not null,
           (select count(*)::int from public.notifications n where n.company_id = c.id and n.user_id = m.user_id and n.in_app and n.read_at is null),
           c.deleted_at
    from public.company_members m join public.companies c on c.id = m.company_id
    where m.user_id = (select auth.uid()) and m.status = 'active'
    union all
    select c.id, c.name, c.logo_url, 'client', cm.role::text, o.name, cm.welcomed_at is not null,
           (select count(*)::int from public.notifications n where n.company_id = c.id and n.user_id = cm.user_id and n.in_app and n.read_at is null),
           c.deleted_at
    from public.client_memberships cm
    join public.companies c on c.id = cm.company_id
    join public.client_organisations o on o.id = cm.client_org_id and o.archived_at is null
    where cm.user_id = (select auth.uid()) and cm.status = 'active'
      and not exists (select 1 from public.company_members m2 where m2.company_id = cm.company_id and m2.user_id = cm.user_id and m2.status = 'active');
$$;

-- ---------------------------------------------------------------------------
-- 9. Project Team (M03.06)
-- ---------------------------------------------------------------------------

-- The team, plus everyone who could be added (internal members, and this client's people).
create or replace function public.project_team(p_project uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
    select case when not public.can_view_project(p_project) then null else jsonb_build_object(
        'can_manage', public.can_manage_project(p_project),
        'members', coalesce((
            select jsonb_agg(jsonb_build_object(
                'user_id', pm.user_id, 'name', pr.full_name, 'email', pr.email, 'role', pm.role,
                'client_role', cm.role, 'approver', coalesce(cm.is_approver, false), 'membership_id', cm.id,
                'active', coalesce(m.status = 'active', cm.status = 'active', false))
                order by pm.role, lower(coalesce(pr.full_name, pr.email)))
            from public.project_members pm
            join public.projects p on p.id = pm.project_id
            join public.profiles pr on pr.id = pm.user_id
            left join public.company_members m on m.company_id = p.company_id and m.user_id = pm.user_id
            left join public.client_memberships cm on cm.client_org_id = p.client_org_id and cm.user_id = pm.user_id and pm.role = 'client'
            where pm.project_id = p_project), '[]'::jsonb),
        'candidates', case when not public.can_manage_project(p_project) then '[]'::jsonb else coalesce((
            select jsonb_agg(x order by x ->> 'kind', lower(x ->> 'name')) from (
                select jsonb_build_object('user_id', m.user_id, 'name', coalesce(pr.full_name, pr.email), 'email', pr.email, 'kind', 'internal', 'role', m.role) as x
                from public.projects p
                join public.company_members m on m.company_id = p.company_id and m.status = 'active'
                join public.profiles pr on pr.id = m.user_id
                where p.id = p_project and not exists (select 1 from public.project_members pm where pm.project_id = p.id and pm.user_id = m.user_id)
                union all
                select jsonb_build_object('user_id', c.user_id, 'name', coalesce(pr.full_name, pr.email), 'email', pr.email, 'kind', 'client', 'role', c.role, 'approver', c.is_approver)
                from public.projects p
                join public.client_memberships c on c.client_org_id = p.client_org_id and c.status = 'active'
                join public.profiles pr on pr.id = c.user_id
                where p.id = p_project and not exists (select 1 from public.project_members pm where pm.project_id = p.id and pm.user_id = c.user_id)
            ) s), '[]'::jsonb) end
    ) end;
$$;

create or replace function public.add_project_member(p_project uuid, p_user uuid, p_role text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    p public.projects;
begin
    select * into p from public.projects where id = p_project;
    if not found or not public.can_manage_project(p_project) then
        return jsonb_build_object('ok', false, 'reason', 'not_allowed');
    end if;
    if p_role in ('pm', 'member') then
        if not exists (select 1 from public.company_members m where m.company_id = p.company_id and m.user_id = p_user and m.status = 'active') then
            return jsonb_build_object('ok', false, 'reason', 'not_member');
        end if;
        if p_role = 'pm' and exists (select 1 from public.company_members m where m.company_id = p.company_id and m.user_id = p_user and m.role::text = 'leadership') then
            return jsonb_build_object('ok', false, 'reason', 'leadership_read_only');
        end if;
    elsif p_role = 'client' then
        if not exists (select 1 from public.client_memberships c where c.client_org_id = p.client_org_id and c.user_id = p_user and c.status = 'active') then
            return jsonb_build_object('ok', false, 'reason', 'not_member');
        end if;
    else
        return jsonb_build_object('ok', false, 'reason', 'invalid_role');
    end if;
    insert into public.project_members (project_id, user_id, company_id, role, added_by)
    values (p_project, p_user, p.company_id, p_role::public.project_role, (select auth.uid()))
    on conflict (project_id, user_id) do nothing;
    if not found then
        return jsonb_build_object('ok', false, 'reason', 'already');
    end if;
    return jsonb_build_object('ok', true, 'company_id', p.company_id);
end;
$$;

create or replace function public.set_project_role(p_project uuid, p_user uuid, p_role text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    pm public.project_members;
begin
    if not public.can_manage_project(p_project) then
        return jsonb_build_object('ok', false, 'reason', 'not_allowed');
    end if;
    if p_role not in ('pm', 'member') then
        return jsonb_build_object('ok', false, 'reason', 'invalid_role');
    end if;
    select * into pm from public.project_members where project_id = p_project and user_id = p_user for update;
    if not found or pm.role = 'client' then
        return jsonb_build_object('ok', false, 'reason', 'not_found');
    end if;
    if p_role = 'pm' and exists (select 1 from public.company_members m where m.company_id = pm.company_id and m.user_id = p_user and m.role::text = 'leadership') then
        return jsonb_build_object('ok', false, 'reason', 'leadership_read_only');
    end if;
    if pm.role = 'pm' and p_role = 'member' and not exists (select 1 from public.project_members o where o.project_id = p_project and o.role = 'pm' and o.user_id <> p_user) then
        return jsonb_build_object('ok', false, 'reason', 'last_pm');
    end if;
    update public.project_members set role = p_role::public.project_role where project_id = p_project and user_id = p_user;
    return jsonb_build_object('ok', true, 'from', pm.role, 'company_id', pm.company_id);
end;
$$;

create or replace function public.remove_project_member(p_project uuid, p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    pm public.project_members;
begin
    if not public.can_manage_project(p_project) then
        return jsonb_build_object('ok', false, 'reason', 'not_allowed');
    end if;
    select * into pm from public.project_members where project_id = p_project and user_id = p_user for update;
    if not found then
        return jsonb_build_object('ok', false, 'reason', 'not_found');
    end if;
    if pm.role = 'pm' and not exists (select 1 from public.project_members o where o.project_id = p_project and o.role = 'pm' and o.user_id <> p_user) then
        return jsonb_build_object('ok', false, 'reason', 'last_pm');
    end if;
    delete from public.project_members where project_id = p_project and user_id = p_user;
    return jsonb_build_object('ok', true, 'role', pm.role, 'company_id', pm.company_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- 10. Client logos: Admins and PMs, under <company_id>/clients/
-- ---------------------------------------------------------------------------
create policy "workspace-logos: pms upload client logos" on storage.objects for insert to authenticated
    with check (bucket_id = 'workspace-logos' and (storage.foldername(name))[2] = 'clients'
                and public.is_pm_in(((storage.foldername(name))[1])::uuid));
create policy "workspace-logos: pms replace client logos" on storage.objects for update to authenticated
    using (bucket_id = 'workspace-logos' and (storage.foldername(name))[2] = 'clients'
           and public.is_pm_in(((storage.foldername(name))[1])::uuid));
create policy "workspace-logos: pms remove client logos" on storage.objects for delete to authenticated
    using (bucket_id = 'workspace-logos' and (storage.foldername(name))[2] = 'clients'
           and public.is_pm_in(((storage.foldername(name))[1])::uuid));

-- ---------------------------------------------------------------------------
-- 11. Grants: signed in people only; every function checks the caller itself.
-- ---------------------------------------------------------------------------
do $$
declare f text;
begin
    foreach f in array array[
        'invite_email_check(uuid, text[])',
        'send_invitation(uuid, text, text, text, uuid, text, boolean, jsonb, text, text, text)',
        'renew_invitation(uuid, text)', 'revoke_invitation(uuid)', 'accept_invitation(text)',
        'answer_join_request(uuid, boolean, text, jsonb, text)', 'my_join_requests()',
        'set_member_role(uuid, uuid, text)', 'set_member_active(uuid, uuid, boolean)', 'member_footprint(uuid, uuid)',
        'remove_member(uuid, uuid, jsonb)', 'touch_membership(uuid)', 'workspace_people(uuid)',
        'can_manage_client(uuid)', 'client_people(uuid)', 'set_client_user(uuid, text, boolean)', 'remove_client_user(uuid)',
        'set_client_archived(uuid, boolean)', 'my_portal_projects(uuid)', 'my_memberships()',
        'project_team(uuid)', 'add_project_member(uuid, uuid, text)', 'set_project_role(uuid, uuid, text)', 'remove_project_member(uuid, uuid)'
    ] loop
        execute format('revoke execute on function public.%s from public, anon', f);
        execute format('grant execute on function public.%s to authenticated', f);
    end loop;
end $$;
