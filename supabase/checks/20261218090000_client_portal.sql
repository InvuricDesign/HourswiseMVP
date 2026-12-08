-- Check for Spec D Part 1 (client portal M14): the team's side of client actions and the portal's refusals for
-- people who are not client users. Runs as a real user inside one block that always rolls back (it ends by raising
-- its result), in a throwaway workspace. Replace the user's id.
--
-- A client user's own answers, uploads and reassignments need a client account, which can't be created in the live
-- database from here; their rules are in the unit tests (client-portal.test.ts) and listed for human testing.
--
-- Recorded result, 8 Dec 2026, all as expected:
--   status saved: 1, same values kept: true, change written: off_track | PM hides status: true
--   team action for_client: false | team writing a client answer: refused, a shared link: refused
--   approval without a subject: refused | non client answering: not_found, submitting: not_found,
--   reassigning: not_executive, requesting a change: not_found | portal projects for a non client: 0,
--   preview as a non client: 0 | stranger sees status 0, actions 0, stranger changed status: false

do $$
declare
  me uuid := '00000000-0000-0000-0000-000000000000';
  stranger uuid := gen_random_uuid();
  co public.companies;
  p1 uuid; a1 uuid; r jsonb; first_at timestamptz; out text := '';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
  set local role authenticated;
  co := public.create_company('Portal Check Co', null, null, null, null, null, 'IN', 'Asia/Kolkata', '{}'::jsonb, null);
  insert into public.projects (company_id, name, kind, created_by) values (co.id, 'Portal check', 'internal', me) returning id into p1;

  -- The status clients see: a snapshot the team writes; unchanged values within 15 minutes are not rewritten.
  perform public.save_client_status(p1, 'at_risk', 50, 40);
  select computed_at into first_at from public.project_client_status where project_id = p1;
  perform public.save_client_status(p1, 'at_risk', 50, 40);
  out := 'status saved: ' || (select count(*) from public.project_client_status where project_id = p1)
      || ', same values kept: ' || ((select computed_at from public.project_client_status where project_id = p1) = first_at);
  perform public.save_client_status(p1, 'off_track', 50, 40);
  out := out || ', change written: ' || (select level from public.project_client_status where project_id = p1);
  update public.projects set client_status_hidden = true where id = p1;
  out := out || ' | PM hides status: ' || (select client_status_hidden from public.projects where id = p1);

  -- A team member's action is not a client action, and the team can't write the client's fields.
  insert into public.action_items (project_id, company_id, title, owner_id, source, created_by)
  values (p1, co.id, 'Internal action', me, 'manual', me) returning id into a1;
  out := out || ' | team action for_client: ' || (select for_client from public.action_items where id = a1);
  begin
    update public.action_items set response = 'approved' where id = a1;
    out := out || ' | FAIL: the team wrote a client answer';
  exception when others then out := out || ' | team writing a client answer: refused';
  end;
  begin
    update public.action_items set shared_link = 'https://example.com' where id = a1;
    out := out || ' | FAIL: the team wrote a client upload';
  exception when others then out := out || ', a shared link: refused';
  end;
  begin
    insert into public.action_items (project_id, company_id, title, owner_id, source, created_by, kind)
    values (p1, co.id, 'Approve without a subject', me, 'manual', me, 'approve');
    out := out || ' | FAIL: an approval without what it is about';
  exception when others then out := out || ' | approval without a subject: refused';
  end;

  -- The portal refuses people who are not client users of the project.
  r := public.portal_respond(a1, 'approved', null);
  out := out || ' | non client answering: ' || (r->>'reason');
  r := public.portal_submit(a1, 'https://example.com', null, null);
  out := out || ', submitting: ' || (r->>'reason');
  r := public.portal_reassign(a1, me);
  out := out || ', reassigning: ' || (r->>'reason');
  r := public.portal_request_change(p1, 'Add dark mode', null, 'normal', '[]'::jsonb);
  out := out || ', requesting a change: ' || (r->>'reason');
  out := out || ' | portal projects for a non client: ' || jsonb_array_length(coalesce(public.portal_projects(co.id), '[]'::jsonb))
      || ', preview as a non client: ' || jsonb_array_length(coalesce(public.portal_actions(co.id, p1, stranger), '[]'::jsonb));

  -- Someone outside the workspace sees and writes nothing.
  perform set_config('request.jwt.claims', json_build_object('sub', stranger, 'role', 'authenticated')::text, true);
  perform public.save_client_status(p1, 'on_track', 90, 90);
  out := out || ' | stranger sees status ' || (select count(*) from public.project_client_status where project_id = p1)
      || ', actions ' || (select count(*) from public.action_items where project_id = p1);
  perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
  out := out || ', stranger changed status: ' || ((select level from public.project_client_status where project_id = p1) <> 'off_track');

  raise exception 'RESULT: %', out;
end $$;
