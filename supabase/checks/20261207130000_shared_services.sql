-- Check for the shared services migration. Runs as a real signed in Admin inside one block that
-- always rolls back (it ends by raising its result), so it leaves no data behind.
-- Replace the three ids with a real Admin, their workspace and one of its projects.
--
-- Recorded result, 7 Dec 2026 (Invuric workspace):
--   notifications created (expect 1): 1 | recipient sees own (expect 1): 1
--   usage: {"internal_seats": 1, "active_projects": 2, "ai_credits_per_month": 0}
--   2nd email waits ~15 min (expect ~900s): 900 | 3rd merged into 2nd: true subject=Several
--   history readable by admin: 1 | credits after a 1.5 run: 1.50
--   cannot record a run as someone else: ok | foreign workspace refused: ok

do $$
declare
  me uuid := '00000000-0000-0000-0000-000000000000';      -- an Admin's user id
  co uuid := '00000000-0000-0000-0000-000000000000';      -- their workspace
  pr uuid := '00000000-0000-0000-0000-000000000000';      -- one of its projects
  stranger uuid := gen_random_uuid();
  n_created int; usage jsonb; e1 public.email_messages; e2 public.email_messages; seen int; hist int; out text := '';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
  set local role authenticated;

  select count(*) into n_created from public.create_notifications(co, jsonb_build_array(
     jsonb_build_object('user_id', me, 'type','test','title','Test notification','link','/home','project_id', pr),
     jsonb_build_object('user_id', stranger, 'type','test','title','Should be skipped')));
  out := out || 'notifications created (expect 1): ' || n_created;
  select count(*) into seen from public.notifications where type = 'test';
  out := out || ' | recipient sees own (expect 1): ' || seen;
  usage := public.workspace_usage(co);
  out := out || ' | usage: ' || usage::text;

  e1 := public.queue_email(co, jsonb_build_object('to_email','x@y.test','from_name','W','subject','A','html','<p>A</p>','text_body','A','group_key','g-test'));
  update public.email_messages set status = 'sent', sent_at = now() where id = e1.id;
  e2 := public.queue_email(co, jsonb_build_object('to_email','x@y.test','from_name','W','subject','B','html','<p>B</p>','text_body','B','group_key','g-test','group_subject','Several'));
  perform public.queue_email(co, jsonb_build_object('to_email','x@y.test','from_name','W','subject','C','html','<p>C</p>','text_body','C','group_key','g-test','group_subject','Several'));
  out := out || ' | 2nd email waits ~15 min (expect ~900s): ' || round(extract(epoch from (e2.send_after - now())))
             || ' | 3rd merged into 2nd: ' || (select (html like '%B%C%')::text || ' subject=' || subject from public.email_messages where id = e2.id);

  insert into public.change_history (company_id, project_id, record_type, record_id, field, old_value, new_value, changed_by)
    values (co, pr, 'project', pr, 'name', '"a"', '"b"', me);
  select count(*) into hist from public.change_history where record_id = pr;
  out := out || ' | history readable by admin: ' || hist;

  insert into public.ai_runs (company_id, user_id, feature, outcome, credits) values (co, me, 'test', 'success', 1.5);
  out := out || ' | credits after a 1.5 run: ' || (public.workspace_usage(co)->>'ai_credits_per_month');

  begin
    insert into public.ai_runs (company_id, user_id, feature, outcome) values (co, stranger, 'test', 'success');
    out := out || ' | FAIL: recorded a run as someone else';
  exception when others then out := out || ' | cannot record a run as someone else: ok';
  end;
  begin
    perform public.create_notifications(gen_random_uuid(), '[]'::jsonb);
    out := out || ' | FAIL: notified in a foreign workspace';
  exception when others then out := out || ' | foreign workspace refused: ok';
  end;

  raise exception 'RESULT (rolled back): %', out;
end $$;
