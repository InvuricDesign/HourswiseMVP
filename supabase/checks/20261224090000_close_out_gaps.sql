-- Check for the close out gaps (8 December 2026): C2 check-ins on in setup facts and Home, C7 what a person leaves
-- behind and the new remove_member, C8 requirements following their linked items. Runs as a real user inside one
-- block that always rolls back (it ends by raising its result), in a throwaway workspace. Replace the user's id.
--
-- Handing tasks to another person needs a second account, which can't be created in the live database from here;
-- that path is in the unit tests and listed for human testing.
--
-- Recorded result, 8 Dec 2026, all as expected:
--   setup check-ins on: true, home: true, after turning off: false | one of two done: open, single link done: delivered,
--   both done: delivered, reopened: open, verified kept: verified | footprint open tasks: 1, open actions: 1,
--   removing the last Admin: last_admin

do $$
declare
  me uuid := '00000000-0000-0000-0000-000000000000';
  co public.companies;
  p1 uuid; t1 uuid; t2 uuid; q1 uuid; q2 uuid; r jsonb; out text := '';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
  set local role authenticated;
  co := public.create_company('Close Out Check Co', null, null, null, null, null, 'IN', 'Asia/Kolkata', '{}'::jsonb, null);
  insert into public.projects (company_id, name, kind, created_by) values (co.id, 'Close out check', 'internal', me) returning id into p1;

  -- C2: check-ins are on by default; off when the project turns them off.
  out := 'setup check-ins on: ' || (public.project_setup_facts(p1) ->> 'check_ins_on')
      || ', home: ' || (select h.check_ins_on from public.home_projects(co.id) h where h.id = p1);
  r := public.set_check_in_settings(p1, '{"enabled": false, "excluded": [], "questions": null}'::jsonb);
  out := out || ', after turning off: ' || (public.project_setup_facts(p1) ->> 'check_ins_on');

  -- C8: Delivered when every linked item is Done; back to open when one reopens; Verified is kept.
  insert into public.plan_items (project_id, company_id, type, title, created_by_ai, owner_id) values (p1, co.id, 'task', 'Build', false, me) returning id into t1;
  insert into public.plan_items (project_id, company_id, type, title, created_by_ai, owner_id) values (p1, co.id, 'task', 'Test', false, me) returning id into t2;
  insert into public.project_requirements (project_id, company_id, number, statement, created_by) values (p1, co.id, 0, 'Offline mode', me) returning id into q1;
  insert into public.project_requirements (project_id, company_id, number, statement, created_by) values (p1, co.id, 0, 'Export', me) returning id into q2;
  insert into public.requirement_links (requirement_id, plan_item_id, project_id, company_id) values (q1, t1, p1, co.id);
  insert into public.requirement_links (requirement_id, plan_item_id, project_id, company_id) values (q1, t2, p1, co.id);
  insert into public.requirement_links (requirement_id, plan_item_id, project_id, company_id) values (q2, t1, p1, co.id);
  r := public.update_task_progress(t1, 'done', null, 'pm', null);
  out := out || ' | one of two done: ' || (select status from public.project_requirements where id = q1)
      || ', single link done: ' || (select status from public.project_requirements where id = q2);
  r := public.update_task_progress(t2, 'done', null, 'pm', null);
  out := out || ', both done: ' || (select status from public.project_requirements where id = q1);
  update public.project_requirements set status = 'verified' where id = q2;
  r := public.update_task_progress(t1, 'in_progress', 50::smallint, 'pm', null);
  out := out || ', reopened: ' || (select status from public.project_requirements where id = q1)
      || ', verified kept: ' || (select status from public.project_requirements where id = q2);

  -- C7: what a person leaves behind, counted per project; the remove call takes new owners.
  insert into public.action_items (project_id, company_id, title, owner_id, created_by) values (p1, co.id, 'Send notes', me, me);
  out := out || ' | footprint open tasks: ' || (select f.open_tasks from public.member_footprint(co.id, me) f where f.project_id = p1)
      || ', open actions: ' || (select f.open_actions from public.member_footprint(co.id, me) f where f.project_id = p1);
  r := public.remove_member(co.id, me, '{}'::jsonb, jsonb_build_object(p1::text, me::text));
  out := out || ', removing the last Admin: ' || (r ->> 'reason');

  raise exception 'CHECK RESULT: %', out;
end $$;
