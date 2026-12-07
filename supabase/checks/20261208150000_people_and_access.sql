-- Check for the M03 people and access migration. Runs as a real Admin inside one block that always
-- rolls back (it ends by raising its result). It creates its own throwaway workspace, projects and client,
-- so real data is never touched. Only one real account exists, so flows that need a second person
-- (accepting as someone else, deactivating someone) are covered by unit tests; acceptance here uses the
-- Admin's own address to prove an invite adds the right project role.
-- Replace the Admin's id with a real one.
--
-- Recorded result, 8 Dec 2026 (throwaway workspace, all rolled back), all as expected:
--   project linked to client | invalid email refused | invite stored lower case with PM role | a second invite replaces the first
--   inviting an existing member: already_member | email check: member, new, invited | renew: old link dead | revoke, revoke again: revoked
--   client project member without projects: projects_required | project of another client: invalid_projects | client invite keeps Approver
--   client invite for an internal member: internal_member | client page lists the invite
--   last Admin can't be demoted or removed; can't deactivate yourself | only PM can't be removed or demoted; the table itself refuses too
--   footprint lists projects led alone | archive blocked by an active project, allowed once closed; archived client takes no invites
--   accept with a project gives the project role (the M01 version failed here) | deleting a workspace still works

do $$
declare
  admin uuid := '00000000-0000-0000-0000-000000000000';   -- an Admin's user id
  my_email text;
  co public.companies;
  p1 uuid; p2 uuid; org uuid;
  r jsonb; out text := ''; n int; tok text := 'M03CHECK' || replace(gen_random_uuid()::text, '-', '');
begin
  select lower(email) into my_email from auth.users where id = admin;
  perform set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  co := public.create_company('M03 Check Co', null, null, null, null, null, 'IN', 'Asia/Kolkata', '{}'::jsonb, null);
  insert into public.projects (company_id, name, kind, created_by) values (co.id, 'Internal One', 'internal', admin) returning id into p1;
  insert into public.client_organisations (company_id, name, website, domain, created_by) values (co.id, 'Flick Check', 'flick.io', 'flick.io', admin) returning id into org;
  insert into public.projects (company_id, name, kind, client_name, created_by) values (co.id, 'Flick Connect', 'client', 'Flick Check', admin) returning id into p2;
  out := 'project linked to client: ' || ((select client_org_id from public.projects where id = p2) = org);

  -- Invites
  r := public.send_invitation(co.id, 'internal', 'not-an-email', 'member', null, null, false, '{}', null, null, 'h0');
  out := out || ' | invalid email: ' || (r->>'reason');
  r := public.send_invitation(co.id, 'internal', 'Priya@Example.test', 'member', null, null, false, jsonb_build_object(p1, 'pm'), 'Priya', 'Welcome', 'h1');
  out := out || ' | invite: ' || (r->>'outcome') || ', stored lower case with pm role: '
             || ((select email || ':' || (project_roles ->> p1::text) from public.invitations where id = (r->>'id')::uuid));
  r := public.send_invitation(co.id, 'internal', 'priya@example.test', 'member', null, null, false, '{}', null, null, 'h2');
  out := out || ' | second invite replaces first: ' || (select count(*) from public.invitations where company_id = co.id and email = 'priya@example.test' and status = 'sent')
             || ' open, ' || (select count(*) from public.invitations where company_id = co.id and email = 'priya@example.test' and status = 'revoked') || ' revoked';
  r := public.send_invitation(co.id, 'internal', my_email, 'member', null, null, false, '{}', null, null, 'h3');
  out := out || ' | inviting an existing member: ' || (r->>'outcome');
  out := out || ' | email check: ' || (select string_agg(state, ',' order by email) from public.invite_email_check(co.id, array[my_email, 'priya@example.test', 'new@example.test']));
  r := public.renew_invitation((select id from public.invitations where company_id = co.id and email = 'priya@example.test' and status = 'sent'), 'h4');
  out := out || ' | renew: ' || (r->>'ok') || ', old link dead: ' || not exists (select 1 from public.invitations where token_hash = 'h2');
  r := public.revoke_invitation((select id from public.invitations where token_hash = 'h4'));
  out := out || ' | revoke: ' || (r->>'ok') || ' | revoke again: ' || (public.revoke_invitation((select id from public.invitations where token_hash = 'h4'))->>'reason');

  -- Client invites
  r := public.send_invitation(co.id, 'client', 'charito@gmail.test', null, org, 'project_member', true, '{}', 'Charito', null, 'h5');
  out := out || ' | client project member without projects: ' || (r->>'reason');
  r := public.send_invitation(co.id, 'client', 'charito@gmail.test', null, org, 'project_member', true, jsonb_build_object(p1, 'client'), 'Charito', null, 'h5');
  out := out || ' | client invite to a project of another client: ' || (r->>'reason');
  r := public.send_invitation(co.id, 'client', 'charito@gmail.test', null, org, 'project_member', true, jsonb_build_object(p2, 'client'), 'Charito', null, 'h5');
  out := out || ' | client invite: ' || (r->>'outcome') || ', approver kept: ' || (select is_approver from public.invitations where token_hash = 'h5');
  r := public.send_invitation(co.id, 'client', my_email, null, org, 'executive', false, '{}', null, null, 'h6');
  out := out || ' | client invite for an internal member: ' || (r->>'reason');
  out := out || ' | client page lists the invite: ' || jsonb_array_length(public.client_people(org)->'invites');

  -- Last Admin and last PM
  out := out || ' | demote last admin: ' || (public.set_member_role(co.id, admin, 'member')->>'reason');
  out := out || ' | remove last admin: ' || (public.remove_member(co.id, admin, '{}')->>'reason');
  out := out || ' | deactivate yourself: ' || (public.set_member_active(co.id, admin, false)->>'reason');
  out := out || ' | remove only PM from project: ' || (public.remove_project_member(p1, admin)->>'reason');
  out := out || ' | make only PM a member: ' || (public.set_project_role(p1, admin, 'member')->>'reason');
  begin
    delete from public.project_members where project_id = p1 and user_id = admin;
    out := out || ' | FAIL: table allowed a project without PM';
  exception when others then out := out || ' | table itself keeps one PM: ' || sqlerrm;
  end;
  out := out || ' | footprint: ' || (select string_agg(project_name || '=' || project_role || (case when only_pm then '(only)' else '' end), ',') from public.member_footprint(co.id, admin));

  -- Clients
  r := public.set_client_archived(org, true);
  out := out || ' | archive with active project: ' || (r->>'reason') || ' ' || (r->'projects'->0->>'name');
  update public.projects set status = 'closed' where id = p2;
  out := out || ' | archive after closing it: ' || (public.set_client_archived(org, true)->>'ok');
  r := public.send_invitation(co.id, 'client', 'paul@flick.test', null, org, 'executive', false, '{}', null, null, 'h7');
  out := out || ' | invite to archived client: ' || (r->>'reason');
  out := out || ' | restore client: ' || (public.set_client_archived(org, false)->>'ok');

  -- People directory and project team
  r := public.workspace_people(co.id);
  out := out || ' | people: ' || jsonb_array_length(r->'members') || ' member(s), ' || jsonb_array_length(r->'invites') || ' open invite(s)';
  r := public.project_team(p1);
  out := out || ' | team: ' || jsonb_array_length(r->'members') || ' member, can manage ' || (r->>'can_manage');

  -- Accepting an invite that names a project gives that project role (and needs the company id M01 left out).
  reset role;
  alter table public.project_members disable trigger project_members_keep_one_pm;
  delete from public.project_members where project_id = p1 and user_id = admin;
  alter table public.project_members enable trigger project_members_keep_one_pm;
  insert into public.invitations (company_id, kind, email, role, project_ids, project_roles, token_hash, invited_by)
  values (co.id, 'internal', my_email, 'admin', array[p1], jsonb_build_object(p1, 'pm'), encode(extensions.digest(tok, 'sha256'), 'hex'), admin);
  perform set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := public.accept_invitation(tok);
  out := out || ' | accept with a project: ' || (r->>'ok') || ', project role ' || (select role from public.project_members where project_id = p1 and user_id = admin);

  -- Deleting a whole workspace is still allowed with the one PM rule in place.
  reset role;
  update public.companies set deleted_at = now() - interval '31 days' where id = co.id;
  perform public.purge_deleted_workspaces();
  out := out || ' | purge still works: ' || not exists (select 1 from public.companies where id = co.id);

  raise exception 'RESULT (rolled back): %', out;
end $$;
