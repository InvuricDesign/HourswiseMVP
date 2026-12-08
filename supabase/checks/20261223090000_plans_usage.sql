-- Check for Spec D M19 (plans, usage and billing): what counts as an active project, the limit before a third
-- project, AI runs priced from the settings, the credit period, Plan and usage data, upgrade requests, and the
-- Hourswise team's plan changes (staff only, with a reason, logged). Runs as a real user (a Hourswise staff
-- account) inside one block that always rolls back (it ends by raising its result), in a throwaway workspace.
-- Replace the user's id. The non staff side runs as a made up signed in user with no workspace.
--
-- Recorded result, 8 Dec 2026, all as expected:
--   active with one archived: 2, third: refused | after closing one: 1, third now: allowed, after deleting it: 1,
--   keys: active_projects,ai_credits_per_month,client_users,internal_members,storage_gb | credits: document_reading 0.00
--   (complimentary), home_start_box 1.00 (partial), plan_draft 5.00, risk_scan 0.00 (failed), some_new_feature 2.00 (default
--   size), project from another workspace kept: false, used this period: 8.00 | period starts today: true, earlier periods: 3,
--   by project: Two 5.00, none 3.00, settings changed by a member: false | upgrade request: true, usage kept: true,
--   again today: already_sent | staff: true, finds it: 1, no reason: reason_needed, unknown key: invalid, set: true,
--   overrides {"active_projects": 5, "ai_credits_per_month": 500}, logged: 1, third active project now allowed |
--   non staff list: null, non staff set: not_allowed, stranger usage: null, stranger AI usage: null, stranger request:
--   not_allowed, stranger reads log: 0

do $$
declare
  me uuid := '00000000-0000-0000-0000-000000000000';
  nobody uuid := gen_random_uuid();
  co public.companies;
  other public.companies;
  p1 uuid; p2 uuid; p3 uuid; p4 uuid; r jsonb; u jsonb; out text := '';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
  set local role authenticated;
  co := public.create_company('Plans Check Co', null, null, null, null, null, 'IN', 'Asia/Kolkata', '{}'::jsonb, null);
  other := public.create_company('Plans Check Other', null, null, null, null, null, 'IN', 'Asia/Kolkata', '{}'::jsonb, null);

  -- M19.01: Free allows 2 active projects; archived still counts, closed and deleted don't.
  insert into public.projects (company_id, name, kind, created_by) values (co.id, 'One', 'internal', me) returning id into p1;
  insert into public.projects (company_id, name, kind, created_by) values (co.id, 'Two', 'internal', me) returning id into p2;
  r := public.archive_project(p2);
  u := public.workspace_usage(co.id);
  out := 'active with one archived: ' || (u->>'active_projects');
  begin
    insert into public.projects (company_id, name, kind, created_by) values (co.id, 'Three', 'internal', me);
    out := out || ', third: allowed';
  exception when others then out := out || ', third: refused';
  end;
  insert into public.project_closures (project_id, company_id, started_by) values (p1, co.id, me);
  r := public.close_project(p1, 'Check');
  u := public.workspace_usage(co.id);
  out := out || ' | after closing one: ' || (u->>'active_projects');
  insert into public.projects (company_id, name, kind, created_by) values (co.id, 'Three', 'internal', me) returning id into p3;
  out := out || ', third now: allowed';
  update public.projects set deleted_at = now() where id = p3;
  out := out || ', after deleting it: ' || (public.workspace_usage(co.id)->>'active_projects')
      || ', keys: ' || (select string_agg(k, ',' order by k) from jsonb_object_keys(public.workspace_usage(co.id)) k);

  -- M19.01: credits come from the settings; partial costs the full amount, failed and complimentary nothing.
  insert into public.projects (company_id, name, kind, created_by) values (other.id, 'Elsewhere', 'internal', me) returning id into p4;
  insert into public.ai_runs (company_id, user_id, feature, credits, outcome, project_id) values (co.id, me, 'plan_draft', 999, 'success', p2);
  insert into public.ai_runs (company_id, user_id, feature, credits, outcome) values (co.id, me, 'home_start_box', 0, 'partial');
  insert into public.ai_runs (company_id, user_id, feature, credits, outcome) values (co.id, me, 'risk_scan', 50, 'failed');
  insert into public.ai_runs (company_id, user_id, feature, credits, outcome, complimentary) values (co.id, me, 'document_reading', 50, 'success', true);
  insert into public.ai_runs (company_id, user_id, feature, credits, outcome, project_id) values (co.id, me, 'some_new_feature', 0, 'success', p4);
  out := out || ' | credits: ' || (select string_agg(feature || ' ' || credits, ', ' order by created_at, feature) from public.ai_runs where company_id = co.id)
      || ', project from another workspace kept: ' || exists (select 1 from public.ai_runs where company_id = co.id and project_id = p4)
      || ', used this period: ' || (public.workspace_usage(co.id)->>'ai_credits_per_month');

  -- M19.02: the period starts on the day the workspace was created; usage by feature and by project.
  out := out || ' | period starts today: ' || ((select period_start from public.ai_credit_period(co.id, 0)) = (now() at time zone 'utc')::date)
      || ', earlier periods: ' || jsonb_array_length(public.workspace_ai_usage(co.id)->'periods')
      || ', by project: ' || (select string_agg(coalesce(x->>'name', 'none') || ' ' || (x->>'credits'), ', ' order by x->>'name') from jsonb_array_elements(public.workspace_ai_usage(co.id)->'byProject') x);
  update public.app_settings set value = '{}'::jsonb where key = 'ai_credits';
  out := out || ', settings changed by a member: ' || ((select value from public.app_settings where key = 'ai_credits') = '{}'::jsonb);

  -- M19.03: Request an upgrade, once a day per limit.
  r := public.request_upgrade(co.id, 'active_projects', 'More projects please');
  out := out || ' | upgrade request: ' || (r->>'ok') || ', usage kept: ' || ((select usage->>'active_projects' from public.upgrade_requests where company_id = co.id) is not null);
  r := public.request_upgrade(co.id, 'active_projects', null);
  out := out || ', again today: ' || (r->>'reason');

  -- M19.01.S2: staff change the plan with a reason; it is logged; bad overrides are refused.
  out := out || ' | staff: ' || public.is_hourswise_staff()
      || ', finds it: ' || (select count(*) from jsonb_array_elements(public.staff_workspaces('Plans Check Co')) w where w->>'id' = co.id::text);
  r := public.staff_set_plan(co.id, 'free', '{"ai_credits_per_month": 500}'::jsonb, ' ');
  out := out || ', no reason: ' || (r->>'reason');
  r := public.staff_set_plan(co.id, 'free', '{"seats": 5}'::jsonb, 'Tester');
  out := out || ', unknown key: ' || (r->>'reason');
  r := public.staff_set_plan(co.id, 'free', '{"ai_credits_per_month": 500, "active_projects": 5}'::jsonb, 'Early tester');
  out := out || ', set: ' || (r->>'ok') || ', overrides ' || (select limit_overrides::text from public.companies where id = co.id)
      || ', logged: ' || (select count(*) from public.plan_changes_log where company_id = co.id and reason = 'Early tester');
  insert into public.projects (company_id, name, kind, created_by) values (co.id, 'Four', 'internal', me);
  out := out || ', third active project now allowed';

  -- Someone who is not staff and not in the workspace.
  perform set_config('request.jwt.claims', json_build_object('sub', nobody, 'role', 'authenticated')::text, true);
  out := out || ' | non staff list: ' || coalesce(public.staff_workspaces(null)::text, 'null')
      || ', non staff set: ' || (public.staff_set_plan(co.id, 'free', '{}'::jsonb, 'x')->>'reason')
      || ', stranger usage: ' || coalesce(public.workspace_usage(co.id)::text, 'null')
      || ', stranger AI usage: ' || coalesce(public.workspace_ai_usage(co.id)::text, 'null')
      || ', stranger request: ' || (public.request_upgrade(co.id, null, null)->>'reason')
      || ', stranger reads log: ' || (select count(*) from public.plan_changes_log where company_id = co.id);

  raise exception 'CHECK RESULT: %', out;
end $$;
