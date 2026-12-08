-- Check for the Spec B M07 migrations (20261210090000 and 20261210091000: plan fields, owners, lag, baseline records). Runs as a real Admin inside
-- one block that always rolls back (it ends by raising its result), in a throwaway workspace.
-- Replace the Admin's id with a real one.
--
-- Recorded result, 8 Dec 2026, all as expected:
--   defaults: task visible false, milestone visible true, milestone one day true, status not_started | owner choices: 1
--   owner must be on the team: ok | lag: 3 | apply now before a baseline: no_baseline | v1: 1 | record needed: record_incomplete
--   v2: 2 apply_now, Paul, email | baselines only through save_baseline: ok | outsider: items 0, baseline not_pm

do $$
declare
  admin uuid := '00000000-0000-0000-0000-000000000000';   -- an Admin's user id
  co public.companies;
  p1 uuid; ph uuid; t1 uuid; m1 uuid; r jsonb; out text := '';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  co := public.create_company('M07 Check Co', null, null, null, null, null, 'IN', 'Asia/Kolkata', '{}'::jsonb, null);
  insert into public.projects (company_id, name, kind, created_by) values (co.id, 'Plan check', 'internal', admin) returning id into p1;

  insert into public.plan_items (project_id, company_id, type, title) values (p1, co.id, 'phase', 'Design') returning id into ph;
  insert into public.plan_items (project_id, company_id, parent_id, type, title, start_date, end_date, owner_id)
    values (p1, co.id, ph, 'task', 'Wireframes', '2027-01-05', '2027-01-08', admin) returning id into t1;
  insert into public.plan_items (project_id, company_id, parent_id, type, title, start_date, end_date)
    values (p1, co.id, ph, 'milestone', 'Sign off', '2027-01-12', '2027-01-20') returning id into m1;
  out := 'defaults: task visible ' || (select client_visible from public.plan_items where id = t1)
      || ', milestone visible ' || (select client_visible from public.plan_items where id = m1)
      || ', milestone one day ' || (select (start_date = end_date)::text from public.plan_items where id = m1)
      || ', status ' || (select status from public.plan_items where id = t1);
  out := out || ' | owner choices: ' || (select count(*) from public.plan_owner_choices(p1));

  begin
    update public.plan_items set owner_id = gen_random_uuid() where id = t1;
    out := out || ' | FAIL: owner outside the team';
  exception when others then out := out || ' | owner must be on the team: ok';
  end;

  insert into public.plan_dependencies (project_id, company_id, predecessor_id, successor_id, lag_days) values (p1, co.id, t1, m1, 2);
  update public.plan_dependencies set lag_days = 3 where successor_id = m1;
  out := out || ' | lag: ' || (select lag_days from public.plan_dependencies where successor_id = m1);

  r := public.save_baseline(p1, '{"items":[],"dependencies":[]}', 'apply_now', '{"reason":"x","agreedByName":"Paul","agreedHow":"call","agreedOn":"2027-01-10"}'::jsonb);
  out := out || ' | apply now before a baseline: ' || coalesce(r->>'reason', r::text);
  r := public.save_baseline(p1, '{"items":[],"dependencies":[]}', 'approval');
  out := out || ' | v1: ' || coalesce(r->>'version', r::text);
  r := public.save_baseline(p1, '{"items":[],"dependencies":[]}', 'apply_now', '{"reason":"Client asked"}'::jsonb);
  out := out || ' | record needed: ' || coalesce(r->>'reason', r::text);
  r := public.save_baseline(p1, '{"items":[],"dependencies":[]}', 'apply_now',
        '{"reason":"Client asked by email","agreedByName":"Paul","agreedHow":"email","agreedOn":"2027-01-10","changes":[{"title":"Sign off","days":5}]}'::jsonb);
  out := out || ' | v2: ' || coalesce(r->>'version', r::text) || ' ' || (select kind || ', ' || agreed_by_name || ', ' || agreed_how from public.plan_baselines where project_id = p1 and version = 2);

  begin
    insert into public.plan_baselines (project_id, company_id, version, snapshot, approved_by) values (p1, co.id, 9, '{}', admin);
    out := out || ' | FAIL: baseline written directly';
  exception when others then out := out || ' | baselines only through save_baseline: ok';
  end;

  -- A person outside the workspace sees nothing and can't save a baseline.
  perform set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  out := out || ' | outsider: items ' || (select count(*) from public.plan_items where project_id = p1)
      || ', baseline ' || (public.save_baseline(p1, '{}', 'approval')->>'reason');

  raise exception 'M07 CHECK: %', out;
end $$;
