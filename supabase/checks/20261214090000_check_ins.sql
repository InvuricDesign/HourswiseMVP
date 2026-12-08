-- Check for Spec C Part 2 (check-ins, stale actions, settings). Runs as a real user and as the server inside one
-- block that always rolls back (it ends by raising its result), in a throwaway workspace. Replace the user's id.
--
-- Recorded result, 8 Dec 2026, all as expected:
--   a person creating a check-in: refused | server sends: 1 | own check-in visible: 1
--   submit: ok, task done logged from check_in by me true, blocker 1, question true, status submitted | remind after answering: answered
--   stranger sees check-ins 0, parts 0, submit not_found, still on track not_found, settings not_pm | PM settings: ok, still on track: ok true
--   next check-in closes the last: true, expired link: closed, link before expiry: ok no change true | reminders on a closed one: answered

do $$
declare
  me uuid := '00000000-0000-0000-0000-000000000000';
  stranger uuid := gen_random_uuid();
  co public.companies;
  p1 uuid; t1 uuid; t2 uuid; c1 uuid := gen_random_uuid(); c2 uuid := gen_random_uuid(); c3 uuid := gen_random_uuid();
  r jsonb; out text := '';
  qs jsonb := '[{"id":"done","text":"What did you finish?","blocker":false},{"id":"blocker","text":"Is anything blocking you?","blocker":true}]';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
  set local role authenticated;
  co := public.create_company('Check-in Check Co', null, null, null, null, null, 'IN', 'Asia/Kolkata', '{}'::jsonb, null);
  insert into public.projects (company_id, name, kind, created_by) values (co.id, 'Check-in check', 'internal', me) returning id into p1;
  insert into public.plan_items (project_id, company_id, type, title, owner_id, start_date, end_date, status) values (p1, co.id, 'task', 'Homepage', me, current_date - 3, current_date + 2, 'in_progress') returning id into t1;
  insert into public.plan_items (project_id, company_id, type, title, owner_id, start_date, end_date) values (p1, co.id, 'task', 'Brand', me, current_date, current_date + 1) returning id into t2;

  begin
    perform public.create_check_in(jsonb_build_object('id', c1));
    out := 'FAIL: a person created a check-in';
  exception when others then out := 'a person creating a check-in: refused';
  end;

  -- The server (service role) sends today's check-in.
  reset role;
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  perform public.create_check_in(jsonb_build_object('id', c1, 'company_id', co.id, 'user_id', me, 'day', current_date, 'due_by', now() + interval '8 hours',
      'link_expires_at', now() + interval '1 day', 'token_hash', md5(c1::text), 'projects', jsonb_build_array(jsonb_build_object('project_id', p1, 'questions', qs, 'task_ids', jsonb_build_array(t1, t2)))));
  out := out || ' | server sends: ' || (select count(*) from public.check_ins where id = c1);

  -- The person answers, signed in.
  perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
  set local role authenticated;
  out := out || ' | own check-in visible: ' || (select count(*) from public.check_ins where id = c1);
  r := public.submit_check_in(c1, jsonb_build_object(
      'tasks', jsonb_build_array(jsonb_build_object('itemId', t1, 'status', 'done')),
      'blockers', jsonb_build_array(jsonb_build_object('projectId', p1, 'itemId', t2, 'title', 'Brand assets not here', 'waitingOn', 'client', 'severity', 'medium')),
      'answers', jsonb_build_object(p1::text, jsonb_build_object('done', 'Homepage')),
      'askPm', jsonb_build_object(p1::text, 'Can I start the footer?')));
  out := out || ' | submit: ' || coalesce(r->>'reason', 'ok') || ', task ' || (select status from public.plan_items where id = t1)
      || ' logged from ' || (select source from public.task_updates where plan_item_id = t1 order by created_at desc limit 1)
      || ' by me ' || ((select updated_by from public.task_updates where plan_item_id = t1 order by created_at desc limit 1) = me)
      || ', blocker ' || (select count(*) from public.project_risks r join public.risk_links l on l.risk_id = r.id where l.plan_item_id = t2 and r.origin = 'check_in' and r.waiting_on = 'client')
      || ', question ' || ((select ask_pm from public.check_in_projects where check_in_id = c1) is not null)
      || ', status ' || (select status from public.check_ins where id = c1);
  r := public.note_check_in_reminder(c1);
  out := out || ' | remind after answering: ' || coalesce(r->>'reason', 'ok');

  -- Someone outside the workspace sees and changes nothing.
  perform set_config('request.jwt.claims', json_build_object('sub', stranger, 'role', 'authenticated')::text, true);
  out := out || ' | stranger sees check-ins ' || (select count(*) from public.check_ins where id = c1) || ', parts ' || (select count(*) from public.check_in_projects where check_in_id = c1);
  r := public.submit_check_in(c1, '{}'::jsonb);
  out := out || ', submit ' || (r->>'reason');
  r := public.stale_action(t1, 'on_track', null);
  out := out || ', still on track ' || (r->>'reason');
  r := public.set_check_in_settings(p1, '{"enabled":false}'::jsonb);
  out := out || ', settings ' || (r->>'reason');

  -- The PM: settings and Still on track.
  perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
  r := public.set_check_in_settings(p1, '{"enabled":true,"excluded":[],"questions":null}'::jsonb);
  out := out || ' | PM settings: ' || coalesce(r->>'reason', 'ok');
  r := public.stale_action(t2, 'on_track', 'Waiting on assets');
  out := out || ', still on track: ' || coalesce(r->>'reason', 'ok') || ' ' || ((select stale_reset_at from public.plan_items where id = t2) is not null);

  -- Tomorrow's check-in closes today's; a link past its expiry can't answer.
  reset role;
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  perform public.create_check_in(jsonb_build_object('id', c2, 'company_id', co.id, 'user_id', me, 'day', current_date + 1, 'due_by', now() + interval '1 day',
      'link_expires_at', now() - interval '1 minute', 'token_hash', md5(c2::text), 'projects', jsonb_build_array(jsonb_build_object('project_id', p1, 'questions', qs, 'task_ids', '[]'::jsonb))));
  out := out || ' | next check-in closes the last: ' || ((select closed_at from public.check_ins where id = c1) is not null);
  r := public.submit_check_in(c2, '{"noChange":true}'::jsonb);
  out := out || ', expired link: ' || (r->>'reason');
  perform public.create_check_in(jsonb_build_object('id', c3, 'company_id', co.id, 'user_id', me, 'day', current_date + 2, 'due_by', now() + interval '2 days',
      'link_expires_at', now() + interval '1 day', 'token_hash', md5(c3::text), 'projects', jsonb_build_array(jsonb_build_object('project_id', p1, 'questions', qs, 'task_ids', '[]'::jsonb))));
  r := public.submit_check_in(c3, '{"noChange":true}'::jsonb);
  out := out || ', link before expiry: ' || coalesce(r->>'reason', 'ok') || ' no change ' || (select no_change from public.check_ins where id = c3);
  r := public.note_check_in_reminder(c2);
  out := out || ' | reminders on a closed one: ' || (r->>'reason');

  raise exception 'RESULT: %', out;
end $$;
