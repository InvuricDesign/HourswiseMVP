-- Check for the M04 Home migration. Runs as a real Admin inside one block that always rolls back
-- (it ends by raising its result), in a throwaway workspace. Replace the Admin's id with a real one.
--
-- Recorded result, 8 Dec 2026, all as expected:
--   new workspace checklist: nothing ticked, no state | after first project: project ticked | after an invite: team ticked
--   home projects: 1 (Flick Connect, role pm, its client, next milestone Design sign off 2027-01-15 (a past one skipped), its PM, no baseline)
--   hidden state and snoozes read back | can't write another person's state | an outsider sees 0 projects and no checklist
--   (one workspace only in the project at the time, so writing into a workspace you're not in was covered by the policy, not run)

do $$
declare
  admin uuid := '00000000-0000-0000-0000-000000000000';   -- an Admin's user id
  co public.companies;
  p1 uuid; r jsonb; out text := ''; n int;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  co := public.create_company('M04 Check Co', null, null, null, null, null, 'IN', 'Asia/Kolkata', '{}'::jsonb, null);
  r := public.home_checklist(co.id);
  out := 'new workspace checklist: project ' || (r->>'has_project') || ', plan ' || (r->>'plan_approved') || ', team ' || (r->>'team_invited') || ', client ' || (r->>'client_invited') || ', state ' || coalesce(r->>'state', 'none');
  insert into public.projects (company_id, name, kind, client_name, created_by, start_date, end_date) values (co.id, 'Flick Connect', 'client', 'Flick Check', admin, '2026-12-01', '2027-03-31') returning id into p1;
  insert into public.plan_items (project_id, company_id, type, title, start_date, end_date, created_by_ai) values (p1, co.id, 'milestone', 'Past milestone', '2026-01-01', '2026-01-01', false);
  insert into public.plan_items (project_id, company_id, type, title, start_date, end_date, created_by_ai) values (p1, co.id, 'milestone', 'Design sign off', '2027-01-15', '2027-01-15', false);
  insert into public.plan_items (project_id, company_id, type, title, start_date, end_date, created_by_ai) values (p1, co.id, 'milestone', 'Launch', '2027-03-01', '2027-03-01', false);
  out := out || ' | after first project: project ' || (public.home_checklist(co.id)->>'has_project');
  r := public.send_invitation(co.id, 'internal', 'm04-check@example.test', 'member', null, null, false, '{}', null, null, 'm04hash');
  out := out || ' | after an invite: team ' || (public.home_checklist(co.id)->>'team_invited');
  out := out || ' | home projects: ' || (select count(*) from public.home_projects(co.id)) || ' (' || (select string_agg(name || ', role ' || coalesce(my_role, '-') || ', client ' || coalesce(client_name, '-') || ', next ' || coalesce(next_milestone, '-') || ' ' || coalesce(next_milestone_date::text, '') || ', baseline ' || has_baseline, '; ') from public.home_projects(co.id)) || ')';
  insert into public.home_state (user_id, company_id, checklist_hidden) values (admin, co.id, true);
  insert into public.attention_snoozes (user_id, company_id, item_key, snoozed_until, level) values (admin, co.id, 'setup:' || p1, now() + interval '1 day', 2);
  out := out || ' | hidden state read back: ' || (public.home_checklist(co.id)->'state'->>'hidden') || ', snoozes ' || (select count(*) from public.attention_snoozes where company_id = co.id);
  begin
    insert into public.home_state (user_id, company_id) values (gen_random_uuid(), co.id);
    out := out || ' | FAIL: wrote someone else''s state';
  exception when others then out := out || ' | can''t write another person''s state: ok';
  end;
  out := out || ' | outsider sees: ' || (select count(*) from public.home_projects(gen_random_uuid())) || ' projects, checklist ' || coalesce(public.home_checklist(gen_random_uuid())::text, 'null');
  raise exception 'RESULT (rolled back): %', out;
end $$;
