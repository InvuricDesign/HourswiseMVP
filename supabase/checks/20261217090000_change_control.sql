-- Check for Spec C Part 5 (change requests, cost visibility, client answers, baselines, risk scans). Runs as a real
-- user inside one block that always rolls back (it ends by raising its result), in a throwaway workspace.
-- Replace the user's id.
--
-- Recorded result, 8 Dec 2026, all as expected:
--   numbered: 1,2 | starting as applied: refused | PM sets cost: 1 | PM writing the client's answer: refused
--   non client answering: not_found | baseline for an unagreed request: record_incomplete
--   agreed outside: v2 linked true, v1 kept 1 | editing an applied request: refused, broadcast recorded true
--   log links to a change request: 1 | PM saves a scan: 1
--   member sees requests 2, costs 0, member setting a cost: refused, member deciding someone else's request: captured
--   member sees scans 0, member saving a scan: refused | stranger sees requests 0, costs 0, scans 0
-- A client user's own answer (respond_change_request) needs a client account; its rules are in the unit tests until
-- the portal (Spec D) adds a client to this check.

do $$
declare
  me uuid := '00000000-0000-0000-0000-000000000000';
  stranger uuid := gen_random_uuid();
  co public.companies;
  p1 uuid; c1 uuid; c2 uuid; e1 uuid; r jsonb; out text := '';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
  set local role authenticated;
  co := public.create_company('Change Check Co', null, null, null, null, null, 'IN', 'Asia/Kolkata', '{}'::jsonb, null);
  insert into public.projects (company_id, name, kind, created_by) values (co.id, 'Change check', 'internal', me) returning id into p1;

  -- As the PM (and Admin).
  insert into public.change_requests (project_id, company_id, number, title, requested_by_name, created_by) values (p1, co.id, 0, 'First', 'Paul', me) returning id into c1;
  insert into public.change_requests (project_id, company_id, number, title, requested_by_name, created_by) values (p1, co.id, 0, 'Second', 'Paul', me) returning id into c2;
  out := 'numbered: ' || (select string_agg(number::text, ',' order by number) from public.change_requests where project_id = p1);
  begin
    insert into public.change_requests (project_id, company_id, number, title, requested_by_name, created_by, status) values (p1, co.id, 0, 'Sneaky', 'Paul', me, 'applied');
    out := out || ' | FAIL: a request started as applied';
  exception when others then out := out || ' | starting as applied: refused';
  end;
  insert into public.change_request_costs (change_request_id, project_id, company_id, amount, currency) values (c1, p1, co.id, 1200, 'USD');
  out := out || ' | PM sets cost: ' || (select count(*) from public.change_request_costs where project_id = p1);
  begin
    update public.change_requests set response = 'approved', status = 'approved' where id = c1;
    out := out || ' | FAIL: the PM recorded the client''s approval';
  exception when others then out := out || ' | PM writing the client''s answer: refused';
  end;
  r := public.respond_change_request(c1, 1, 'approved', null);
  out := out || ' | non client answering: ' || (r->>'reason');

  r := public.save_baseline(p1, '{"items":[],"dependencies":[]}'::jsonb, 'approval', '{}'::jsonb);
  r := public.save_baseline(p1, '{"items":[],"dependencies":[]}'::jsonb, 'change_request', jsonb_build_object('changeRequestId', c1));
  out := out || ' | baseline for an unagreed request: ' || (r->>'reason');
  r := public.save_baseline(p1, '{"items":[],"dependencies":[]}'::jsonb, 'change_request',
       jsonb_build_object('changeRequestId', c1, 'reason', 'First', 'agreedByName', 'Paul', 'agreedHow', 'call', 'agreedOn', current_date::text));
  out := out || ' | agreed outside: v' || (r->>'version') || ' linked ' || ((select change_request_id from public.plan_baselines where project_id = p1 and version = 2) = c1)
      || ', v1 kept ' || (select count(*) from public.plan_baselines where project_id = p1 and version = 1);
  update public.change_requests set status = 'applied', baseline_version = 2, agreed = '{"mode":"outside"}'::jsonb, applied_at = now() where id = c1;
  begin
    update public.change_requests set title = 'Rewritten' where id = c1;
    out := out || ' | FAIL: an applied request was edited';
  exception when others then out := out || ' | editing an applied request: refused';
  end;
  update public.change_requests set broadcast_at = now() where id = c1;
  out := out || ', broadcast recorded ' || ((select broadcast_at from public.change_requests where id = c1) is not null);
  insert into public.project_log_entries (project_id, company_id, kind, title, occurred_on, created_by) values (p1, co.id, 'decision', 'CR-01 applied', current_date, me) returning id into e1;
  insert into public.log_entry_links (entry_id, change_request_id) values (e1, c1);
  out := out || ' | log links to a change request: ' || (select count(*) from public.log_entry_links where entry_id = e1);
  insert into public.risk_scans (project_id, company_id, facts_hash, created_by) values (p1, co.id, 'abc', me);
  out := out || ' | PM saves a scan: ' || (select count(*) from public.risk_scans where project_id = p1);

  -- The same person as a Team Member (who can't see the budget).
  reset role;
  alter table public.company_members disable trigger user;
  alter table public.project_members disable trigger user;
  update public.company_members set role = 'member' where company_id = co.id and user_id = me;
  update public.project_members set role = 'member' where project_id = p1 and user_id = me;
  update public.change_requests set created_by = null where id = c2;
  alter table public.company_members enable trigger user;
  alter table public.project_members enable trigger user;
  set local role authenticated;

  out := out || ' | member sees requests ' || (select count(*) from public.change_requests where project_id = p1)
      || ', costs ' || (select count(*) from public.change_request_costs where project_id = p1);
  begin
    insert into public.change_request_costs (change_request_id, project_id, company_id, amount) values (c2, p1, co.id, 5);
    out := out || ', FAIL: member set a cost';
  exception when others then out := out || ', member setting a cost: refused';
  end;
  update public.change_requests set status = 'proceeding' where id = c2;
  out := out || ', member deciding someone else''s request: ' || (select status from public.change_requests where id = c2);
  out := out || ' | member sees scans ' || (select count(*) from public.risk_scans where project_id = p1);
  begin
    insert into public.risk_scans (project_id, company_id, facts_hash, created_by) values (p1, co.id, 'x', me);
    out := out || ', FAIL: member saved a scan';
  exception when others then out := out || ', member saving a scan: refused';
  end;

  -- Someone outside the workspace.
  perform set_config('request.jwt.claims', json_build_object('sub', stranger, 'role', 'authenticated')::text, true);
  out := out || ' | stranger sees requests ' || (select count(*) from public.change_requests where project_id = p1)
      || ', costs ' || (select count(*) from public.change_request_costs where project_id = p1)
      || ', scans ' || (select count(*) from public.risk_scans where project_id = p1);
  raise exception 'RESULT: %', out;
end $$;
