-- Check for Spec D Part 4 (insights M15.05): AI wording is kept per project and only readable and writable by
-- people who can see the project; check-in counts are project level and empty for outsiders. Runs as a real user
-- inside one block that always rolls back. Replace the user's id.
--
-- Recorded result, 8 Dec 2026, all as expected:
--   wording saved: 1, counts: {"total": 0, "missed": 0} | stranger sees wordings 0, counts {"total": 0, "missed": 0},
--   stranger writes: refused

do $$
declare
  me uuid := '00000000-0000-0000-0000-000000000000';
  stranger uuid := gen_random_uuid();
  co public.companies; p1 uuid; out text := '';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
  set local role authenticated;
  co := public.create_company('Insights Check Co', null, null, null, null, null, 'IN', 'Asia/Kolkata', '{}'::jsonb, null);
  insert into public.projects (company_id, name, kind, created_by) values (co.id, 'Insights check', 'internal', me) returning id into p1;
  insert into public.insight_wordings (project_id, company_id, signature, wording) values (p1, co.id, 'v1:abc', '{"scope_growth":"x"}');
  out := 'wording saved: ' || (select count(*) from public.insight_wordings where project_id = p1)
      || ', counts: ' || public.project_check_in_counts(p1, '2026-01-01')::text;
  perform set_config('request.jwt.claims', json_build_object('sub', stranger, 'role', 'authenticated')::text, true);
  out := out || ' | stranger sees wordings ' || (select count(*) from public.insight_wordings where project_id = p1)
      || ', counts ' || public.project_check_in_counts(p1, '2026-01-01')::text;
  begin
    insert into public.insight_wordings (project_id, company_id, signature, wording) values (p1, co.id, 'v1:zzz', '{}');
    out := out || ', stranger writes: allowed';
  exception when others then out := out || ', stranger writes: refused';
  end;
  raise exception 'RESULT: %', out;
end $$;
