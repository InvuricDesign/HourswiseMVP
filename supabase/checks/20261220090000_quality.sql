-- Check for Spec D Part 3 (quality and testing M16): Done waits for evidence, defects, test runs, sign offs and
-- the portal's refusals for people who are not client users. Runs as a real user inside one block that always
-- rolls back (it ends by raising its result), in a throwaway workspace. Replace the user's id.
--
-- A client user's own defect reports, demo feedback and sign off answers need a client account, which can't be
-- created in the live database from here; their rules are in the unit tests (quality.test.ts) and listed for human testing.
--
-- Recorded result, 8 Dec 2026, all as expected:
--   rule: deliverables | deliverable done without evidence: needs_evidence, direct edit: needs_evidence, task done: true,
--   done with evidence: true, evidence sent back: needs_evidence, reviewed by me: true, rule off: true
--   | team writing New: refused, numbered: 1, wont fix without reason: refused, closed stamped: true
--   | run: 1 passed, 1 failed, results 2, PM approving own sign off: refused
--   | non client reporting: not_found, non client feedback: not_found, portal demos for non client: 0, portal defects: 0
--   | stranger sees defects 0, evidence 0, demos 0, stranger changing the rule: not_allowed

do $$
declare
  me uuid := '00000000-0000-0000-0000-000000000000';
  stranger uuid := gen_random_uuid();
  co public.companies;
  p1 uuid; del1 uuid; del2 uuid; t1 uuid; c1 uuid; c2 uuid; d1 uuid; e2 uuid; demo1 uuid; r jsonb; out text := '';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
  set local role authenticated;
  co := public.create_company('Quality Check Co', null, null, null, null, null, 'IN', 'Asia/Kolkata', '{}'::jsonb, null);
  insert into public.projects (company_id, name, kind, created_by) values (co.id, 'Quality check', 'internal', me) returning id into p1;
  insert into public.plan_items (project_id, company_id, type, title, created_by_ai) values (p1, co.id, 'deliverable', 'Website', false) returning id into del1;
  insert into public.plan_items (project_id, company_id, type, title, created_by_ai) values (p1, co.id, 'deliverable', 'App', false) returning id into del2;
  insert into public.plan_items (project_id, company_id, type, title, created_by_ai) values (p1, co.id, 'task', 'Copy', false) returning id into t1;

  -- M16.02: the default is Deliverables only; Done waits for evidence, by function and by direct edit.
  out := 'rule: ' || (select evidence_rule from public.projects where id = p1);
  r := public.update_task_progress(del1, 'done', null, 'pm', null);
  out := out || ' | deliverable done without evidence: ' || (r->>'reason');
  begin
    update public.plan_items set status = 'done' where id = del1;
    out := out || ', direct edit: allowed';
  exception when others then out := out || ', direct edit: ' || sqlerrm;
  end;
  r := public.update_task_progress(t1, 'done', null, 'pm', null);
  out := out || ', task done: ' || (r->>'ok');
  insert into public.evidence (project_id, company_id, plan_item_id, kind, link, added_by) values (p1, co.id, del1, 'link', 'https://example.test/build', me);
  r := public.update_task_progress(del1, 'done', null, 'pm', null);
  out := out || ', done with evidence: ' || (r->>'ok');
  insert into public.evidence (project_id, company_id, plan_item_id, kind, link, added_by) values (p1, co.id, del2, 'link', 'https://example.test/app', me) returning id into e2;
  update public.evidence set status = 'sent_back', review_comment = 'Wrong build' where id = e2;
  r := public.update_task_progress(del2, 'done', null, 'pm', null);
  out := out || ', evidence sent back: ' || (r->>'reason') || ', reviewed by me: ' || ((select reviewed_by from public.evidence where id = e2) = me);
  r := public.set_evidence_rule(p1, 'off');
  r := public.update_task_progress(del2, 'done', null, 'pm', null);
  out := out || ', rule off: ' || (r->>'ok');

  -- M16.01: the team logs Open defects only (New is for the client); Won't fix needs a reason; closing stamps the time.
  begin
    insert into public.defects (project_id, company_id, number, title, severity, status, reported_by) values (p1, co.id, 0, 'Fake client', 'low', 'new', me);
    out := out || ' | team writing New: allowed';
  exception when others then out := out || ' | team writing New: refused';
  end;
  insert into public.defects (project_id, company_id, number, title, severity, reported_by, plan_item_id) values (p1, co.id, 0, 'Menu overlaps', 'critical', me, del1) returning id into d1;
  out := out || ', numbered: ' || (select number from public.defects where id = d1);
  begin
    update public.defects set status = 'wont_fix' where id = d1;
    out := out || ', wont fix without reason: allowed';
  exception when others then out := out || ', wont fix without reason: refused';
  end;
  update public.defects set status = 'closed' where id = d1;
  out := out || ', closed stamped: ' || ((select closed_at from public.defects where id = d1) is not null);

  -- M16.04: a run records every case with Pass, Fail or Blocked.
  insert into public.test_cases (project_id, company_id, plan_item_id, title) values (p1, co.id, del1, 'Home loads') returning id into c1;
  insert into public.test_cases (project_id, company_id, plan_item_id, title) values (p1, co.id, del1, 'Menu opens') returning id into c2;
  r := public.record_test_run(del1, jsonb_build_array(jsonb_build_object('caseId', c1, 'result', 'pass'), jsonb_build_object('caseId', c2, 'result', 'fail', 'note', 'Nothing happens')));
  out := out || ' | run: ' || (select passed || ' passed, ' || failed || ' failed' from public.test_runs where id = (r->>'id')::uuid)
      || ', results ' || (select count(*) from public.test_results where run_id = (r->>'id')::uuid);

  -- M16.05: the PM sends; only the portal writes the answer.
  insert into public.sign_offs (project_id, company_id, plan_item_ids, titles, summary, sent_by) values (p1, co.id, array[del1], array['Website'], 'Website: 1 of 2 passed', me);
  begin
    update public.sign_offs set status = 'approved' where project_id = p1;
    out := out || ', PM approving own sign off: allowed';
  exception when others then out := out || ', PM approving own sign off: refused';
  end;

  -- M16.03 and the portal: a team member is not a client user.
  insert into public.demos (project_id, company_id, plan_item_id, title, link, shared_with, created_by) values (p1, co.id, del1, 'Walkthrough', 'https://example.test/demo', '{}', me) returning id into demo1;
  r := public.portal_report_defect(p1, 'From a non client', null, null, null, 'low', demo1, null);
  out := out || ' | non client reporting: ' || (r->>'reason');
  r := public.portal_demo_feedback(demo1, 'Looks good');
  out := out || ', non client feedback: ' || (r->>'reason')
      || ', portal demos for non client: ' || jsonb_array_length(public.portal_demos(p1, null))
      || ', portal defects: ' || jsonb_array_length(public.portal_defects(p1, null));

  -- Someone outside the workspace sees nothing.
  perform set_config('request.jwt.claims', json_build_object('sub', stranger, 'role', 'authenticated')::text, true);
  out := out || ' | stranger sees defects ' || (select count(*) from public.defects where project_id = p1)
      || ', evidence ' || (select count(*) from public.evidence where project_id = p1)
      || ', demos ' || (select count(*) from public.demos where project_id = p1);
  r := public.set_evidence_rule(p1, 'all');
  out := out || ', stranger changing the rule: ' || (r->>'reason');

  raise exception 'RESULT: %', out;
end $$;
