-- Check for Spec C Part 1 (task progress, the register, leave). Runs as a real user inside one block that always
-- rolls back (it ends by raising its result), in a throwaway workspace. Replace the user's id with a real one.
--
-- Recorded result, 8 Dec 2026, all as expected:
--   owner sets Done from My work: ok, percent 100, logged 1 from my_work | in progress 40: ok
--   risk without ratings refused: ok | blocker raised and linked: 1
--   as a Team Member who doesn't own it: progress not_owner, plan edit in_progress (unchanged), close refused, delete 0
--   leave for self: 1 | leave for someone not on my projects: refused | person_projects for self: 1

do $$
declare
  me uuid := '00000000-0000-0000-0000-000000000000';
  co public.companies;
  p1 uuid; t1 uuid; t2 uuid; rk uuid; r jsonb; out text := '';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
  set local role authenticated;
  co := public.create_company('Execution Check Co', null, null, null, null, null, 'IN', 'Asia/Kolkata', '{}'::jsonb, null);
  insert into public.projects (company_id, name, kind, created_by) values (co.id, 'Execution check', 'internal', me) returning id into p1;
  insert into public.plan_items (project_id, company_id, type, title, owner_id, start_date, end_date) values (p1, co.id, 'task', 'Design', me, current_date, current_date + 4) returning id into t1;
  insert into public.plan_items (project_id, company_id, type, title, start_date, end_date) values (p1, co.id, 'task', 'Build', current_date + 5, current_date + 9) returning id into t2;

  r := public.update_task_progress(t1, 'done', null, 'my_work', null);
  out := 'owner sets Done from My work: ' || coalesce(r->>'reason', 'ok') || ', percent ' || (select percent_complete from public.plan_items where id = t1)
      || ', logged ' || (select count(*) from public.task_updates where plan_item_id = t1) || ' from ' || (select source from public.task_updates where plan_item_id = t1 limit 1);
  r := public.update_task_progress(t2, 'in_progress', 40::smallint, 'pm', null);
  out := out || ' | in progress 40: ' || coalesce(r->>'reason', 'ok');

  begin
    insert into public.project_risks (project_id, company_id, type, title, created_by) values (p1, co.id, 'risk', 'Vendor late', me);
    out := out || ' | FAIL: risk without ratings saved';
  exception when others then out := out || ' | risk without ratings refused: ok';
  end;
  insert into public.project_risks (project_id, company_id, type, title, severity, waiting_on, created_by) values (p1, co.id, 'blocker', 'Waiting for assets', 'medium', 'client', me) returning id into rk;
  insert into public.risk_links (risk_id, plan_item_id) values (rk, t2);
  out := out || ' | blocker raised and linked: ' || (select count(*) from public.risk_links where risk_id = rk);

  -- The same person as a Team Member who neither leads nor owns Build.
  reset role;
  alter table public.company_members disable trigger user;
  alter table public.project_members disable trigger user;
  update public.company_members set role = 'member' where company_id = co.id and user_id = me;
  update public.project_members set role = 'member' where project_id = p1 and user_id = me;
  alter table public.company_members enable trigger user;
  alter table public.project_members enable trigger user;
  set local role authenticated;
  r := public.update_task_progress(t2, 'done', null, 'task', null);
  out := out || ' | as a Team Member who doesn''t own it: progress ' || coalesce(r->>'reason', 'ok');
  begin
    update public.plan_items set status = 'done' where id = t2;
    out := out || ', plan edit ' || (select status from public.plan_items where id = t2);
  exception when others then out := out || ', plan edit refused';
  end;
  begin
    update public.project_risks set status = 'closed' where id = rk;
    out := out || ', close ' || (select status from public.project_risks where id = rk);
  exception when others then out := out || ', close refused';
  end;
  delete from public.project_risks where id = rk;
  out := out || ', delete ' || (1 - (select count(*) from public.project_risks where id = rk));

  insert into public.leave_entries (company_id, user_id, from_date, to_date, created_by) values (co.id, me, current_date + 1, current_date + 3, me);
  out := out || ' | leave for self: ' || (select count(*) from public.leave_entries where company_id = co.id);
  begin
    insert into public.leave_entries (company_id, user_id, from_date, to_date, created_by) values (co.id, gen_random_uuid(), current_date, current_date, me);
    out := out || ' | FAIL: leave for a stranger saved';
  exception when others then out := out || ' | leave for someone not on my projects: refused';
  end;
  out := out || ' | person_projects for self: ' || (select count(*) from public.person_projects(co.id, me));
  raise exception 'EXECUTION CHECK: %', out;
end $$;
