-- Check for Spec C Part 3 (workload_items). Runs as a real user inside one block that always rolls back.
-- Replace the user's id with a real one.
--
-- Recorded result, 8 Dec 2026, all as expected:
--   own open dated work: 2, visible true, titles shown true | done and undated work left out: ok | stranger: 0 rows

do $$
declare
  me uuid := '00000000-0000-0000-0000-000000000000';
  co public.companies;
  p1 uuid; out text := '';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
  set local role authenticated;
  co := public.create_company('Workload Check Co', null, null, null, null, null, 'IN', 'Asia/Kolkata', '{}'::jsonb, null);
  insert into public.projects (company_id, name, kind, created_by) values (co.id, 'Workload check', 'internal', me) returning id into p1;
  insert into public.plan_items (project_id, company_id, type, title, owner_id, start_date, end_date, effort_hours) values
    (p1, co.id, 'task', 'Design', me, current_date, current_date + 4, 30),
    (p1, co.id, 'deliverable', 'Prototype', me, current_date + 2, current_date + 6, null),
    (p1, co.id, 'task', 'Undated', me, null, null, 5);
  insert into public.plan_items (project_id, company_id, type, title, owner_id, start_date, end_date, status) values (p1, co.id, 'task', 'Finished', me, current_date, current_date + 1, 'done');
  out := 'own open dated work: ' || (select count(*) from public.workload_items(co.id, array[me], current_date, current_date + 14))
      || ', visible ' || (select bool_and(visible) from public.workload_items(co.id, array[me], current_date, current_date + 14))
      || ', titles shown ' || (select bool_and(title is not null) from public.workload_items(co.id, array[me], current_date, current_date + 14));
  out := out || ' | done and undated work left out: ' || case when not exists (select 1 from public.workload_items(co.id, array[me], current_date, current_date + 14) where title in ('Finished', 'Undated')) then 'ok' else 'FAIL' end;
  perform set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  out := out || ' | stranger: ' || (select count(*) from public.workload_items(co.id, array[me], current_date, current_date + 14)) || ' rows';
  raise exception 'RESULT: %', out;
end $$;
