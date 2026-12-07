-- Check for the M02 workspace administration migration. Runs as a real Admin inside one block that always
-- rolls back (it ends by raising its result), so it leaves no data behind. It creates its own throwaway
-- workspace, so the Admin's real workspace is never touched. Replace the Admin's id with a real one.
--
-- Recorded result, 8 Dec 2026 (throwaway workspace, all rolled back), all as expected:
--   same holiday date twice refused | empty holiday name refused | admin can create projects: true
--   admin still can when only chosen people can: true | AI features this month: 0 | delete with wrong name: name_mismatch
--   delete with name in any case: true | locked: sees workspace 0, holidays 0, is member false, can create projects false
--   membership shows deleted: true | delete again once locked: not_admin | restore: true, back: workspace 1, holidays 1
--   people cannot run the purge | restore after 31 days: too_late | purge removed it: true, rows left 0+0 (company, holidays, members)

do $$
declare
  admin uuid := '00000000-0000-0000-0000-000000000000';   -- an Admin's user id
  co public.companies;
  r jsonb; n int; ids uuid[]; out text := '';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  co := public.create_company('M02 Check Co', null, null, null, null, null, 'IN', 'Asia/Kolkata', '{}'::jsonb, null);

  -- Holidays (M02.02)
  insert into public.company_holidays (company_id, day, name, created_by) values (co.id, '2027-01-26', 'Republic Day', admin);
  begin
    insert into public.company_holidays (company_id, day, name, created_by) values (co.id, '2027-01-26', 'Again', admin);
    out := out || 'FAIL: same date twice';
  exception when unique_violation then out := out || 'same holiday date twice refused: ok';
  end;
  begin
    insert into public.company_holidays (company_id, day, name, created_by) values (co.id, '2027-01-27', '   ', admin);
    out := out || ' | FAIL: empty name stored';
  exception when check_violation then out := out || ' | empty holiday name refused: ok';
  end;

  -- Who can create projects (M02.06)
  out := out || ' | admin can create projects (expect true): ' || public.can_create_project(co.id);
  update public.companies set settings = jsonb_build_object('projects', jsonb_build_object('whoCanCreate', 'chosen', 'creators', '[]'::jsonb)) where id = co.id;
  out := out || ' | admin still can when only chosen people can (expect true): ' || public.can_create_project(co.id);
  out := out || ' | AI features this month (expect 0 rows): ' || (select count(*) from public.workspace_ai_features(co.id));

  -- Delete and restore (M02.07)
  r := public.delete_workspace(co.id, 'Wrong Name');
  out := out || ' | delete with wrong name: ' || coalesce(r->>'reason', 'FAIL');
  r := public.delete_workspace(co.id, '  m02 check co ');
  out := out || ' | delete with name in any case: ' || (r->>'ok');
  out := out || ' | locked: sees workspace ' || (select count(*) from public.companies where id = co.id)
             || ', holidays ' || (select count(*) from public.company_holidays where company_id = co.id)
             || ', is member ' || public.is_company_member(co.id)
             || ', can create projects ' || public.can_create_project(co.id) || ' (expect 0, 0, false, false)';
  out := out || ' | membership shows deleted: ' || ((select deleted_at from public.my_memberships() where company_id = co.id) is not null);
  r := public.delete_workspace(co.id, 'M02 Check Co');
  out := out || ' | delete again once locked: ' || coalesce(r->>'reason', 'FAIL');
  r := public.restore_workspace(co.id);
  out := out || ' | restore: ' || (r->>'ok') || ' | back: sees workspace ' || (select count(*) from public.companies where id = co.id)
             || ', holidays ' || (select count(*) from public.company_holidays where company_id = co.id);
  begin
    perform public.purge_deleted_workspaces();
    out := out || ' | FAIL: a signed in person ran the purge';
  exception when insufficient_privilege then out := out || ' | people cannot run the purge: ok';
  end;

  -- 31 days later: too late to restore, and the job removes it.
  reset role;
  update public.companies set deleted_at = now() - interval '31 days', deleted_by = admin where id = co.id;
  perform set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := public.restore_workspace(co.id);
  out := out || ' | restore after 31 days: ' || coalesce(r->>'reason', 'FAIL');
  reset role;
  ids := public.purge_deleted_workspaces();  -- its own statement, so the counts below see the delete
  out := out || ' | purge removed it: ' || (co.id = any (ids))
             || ', rows left (expect 0+0) ' || (select count(*) from public.companies where id = co.id) || '+' || (select count(*) from public.company_holidays where company_id = co.id);

  raise exception 'RESULT (rolled back): %', out;
end $$;
