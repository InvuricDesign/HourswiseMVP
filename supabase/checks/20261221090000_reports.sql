-- Check for Spec D Part 4 (reports M15.01 to M15.04): templates seeded once, a shared report frozen, a template's
-- audience locked once used, drafts private, and the portal's refusals for people who are not client users.
-- Runs as a real user inside one block that always rolls back (it ends by raising its result), in a throwaway
-- workspace. Replace the user's id.
--
-- Recorded result, 8 Dec 2026, all as expected:
--   templates: 4 (client,internal,client,internal) | editing clears verified: true, edit after sharing: report_frozen,
--   shared deleted: 0 | audience change once used: audience_locked | portal reports for a non client: 0
--   | stranger sees reports 0, templates 0, missed check-ins 0, stranger seeding added: 0

do $$
declare
  me uuid := '00000000-0000-0000-0000-000000000000';
  stranger uuid := gen_random_uuid();
  co public.companies;
  p1 uuid; t1 uuid; r1 uuid; n integer; out text := '';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
  set local role authenticated;
  co := public.create_company('Reports Check Co', null, null, null, null, null, 'IN', 'Asia/Kolkata', '{}'::jsonb, null);
  insert into public.projects (company_id, name, kind, created_by) values (co.id, 'Reports check', 'internal', me) returning id into p1;

  perform public.seed_report_templates(co.id);
  perform public.seed_report_templates(co.id);
  out := 'templates: ' || (select count(*) from public.report_templates where company_id = co.id)
      || ' (' || (select string_agg(audience, ',' order by key) from public.report_templates where company_id = co.id) || ')';
  select id into t1 from public.report_templates where company_id = co.id and key = 'weekly_client';

  insert into public.reports (project_id, company_id, template_id, template_key, title, audience, period_start, period_end, sections, created_by)
  values (p1, co.id, t1, 'weekly_client', 'Weekly client status', 'client', '2026-12-01', '2026-12-07', '[]', me) returning id into r1;
  update public.reports set verified_at = now(), verified_by = me where id = r1;
  update public.reports set summary = 'Changed after verifying' where id = r1;
  out := out || ' | editing clears verified: ' || ((select verified_at from public.reports where id = r1) is null);
  update public.reports set status = 'shared', shared_at = now(), shared_by = me where id = r1;
  begin
    update public.reports set summary = 'Edit after sharing' where id = r1;
    out := out || ', edit after sharing: allowed';
  exception when others then out := out || ', edit after sharing: ' || sqlerrm;
  end;
  delete from public.reports where id = r1;
  get diagnostics n = row_count;
  out := out || ', shared deleted: ' || n;
  begin
    update public.report_templates set audience = 'internal' where id = t1;
    out := out || ' | audience change once used: allowed';
  exception when others then out := out || ' | audience change once used: ' || sqlerrm;
  end;
  out := out || ' | portal reports for a non client: ' || jsonb_array_length(public.portal_reports(p1, null));

  perform set_config('request.jwt.claims', json_build_object('sub', stranger, 'role', 'authenticated')::text, true);
  out := out || ' | stranger sees reports ' || (select count(*) from public.reports where project_id = p1)
      || ', templates ' || (select count(*) from public.report_templates where company_id = co.id)
      || ', missed check-ins ' || public.report_missed_check_ins(p1, '2026-01-01', '2026-12-31');
  perform public.seed_report_templates(co.id);
  perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
  out := out || ', stranger seeding added: ' || ((select count(*) from public.report_templates where company_id = co.id) - 4);

  raise exception 'RESULT: %', out;
end $$;
