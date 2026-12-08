-- Check for the Spec B part 4 migration (plan edit permission, archive, restore, delete, AI tables). Runs as a real Admin
-- inside one block that always rolls back (it ends by raising its result), in a throwaway workspace.
-- Replace the Admin's id with a real one.
--
-- Recorded result, 8 Dec 2026, all as expected:
--   admin edits plan: true | permission only for Team Members: not_member | health note: true
--   archived: true, edit plan false, still visible true | archived is read only: ok | restored: true, edit true
--   delete needs the name: name_mismatch | deleted: true, visible false, listed 0, availability deleted, restorable 1
--   Admin restores: true, visible true | own AI rows: 1/1 | outsider: summaries 0, archive not_pm, availability none

do $$
declare
  admin uuid := '00000000-0000-0000-0000-000000000000';   -- an Admin's user id
  co public.companies;
  p1 uuid; r jsonb; out text := '';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  co := public.create_company('Part 4 Check Co', null, null, null, null, null, 'IN', 'Asia/Kolkata', '{}'::jsonb, null);
  insert into public.projects (company_id, name, kind, created_by) values (co.id, 'Lifecycle check', 'internal', admin) returning id into p1;
  insert into public.plan_items (project_id, company_id, type, title) values (p1, co.id, 'phase', 'Design');
  out := 'admin edits plan: ' || public.can_edit_plan(p1);
  r := public.set_plan_editor(p1, admin, true);
  out := out || ' | permission only for Team Members: ' || coalesce(r->>'reason', 'ok');

  update public.projects set health_note = 'Client agreed new date verbally', health_note_by = admin, health_note_at = now() where id = p1;
  out := out || ' | health note: ' || (select health_note is not null from public.projects where id = p1);

  r := public.archive_project(p1);
  out := out || ' | archived: ' || (r->>'ok') || ', edit plan ' || public.can_edit_plan(p1) || ', still visible ' || public.can_view_project(p1);
  begin
    insert into public.plan_items (project_id, company_id, type, title) values (p1, co.id, 'phase', 'Build');
    out := out || ' | FAIL: archived project changed';
  exception when others then out := out || ' | archived is read only: ok';
  end;
  r := public.restore_project(p1);
  out := out || ' | restored: ' || (r->>'ok') || ', edit ' || public.can_edit_plan(p1);

  r := public.delete_project(p1, 'Wrong name');
  out := out || ' | delete needs the name: ' || (r->>'reason');
  r := public.delete_project(p1, 'Lifecycle check');
  out := out || ' | deleted: ' || (r->>'ok') || ', visible ' || public.can_view_project(p1) || ', listed ' || (select count(*) from public.project_rows(co.id))
      || ', availability ' || public.project_availability(p1) || ', restorable ' || (select count(*) from public.deleted_projects(co.id));
  r := public.restore_deleted_project(p1);
  out := out || ' | Admin restores: ' || (r->>'ok') || ', visible ' || public.can_view_project(p1);

  insert into public.project_ai_summaries (project_id, company_id, user_id, content, input_hash) values (p1, co.id, admin, 'Summary', 'h1');
  insert into public.assistant_messages (project_id, company_id, user_id, role, content) values (p1, co.id, admin, 'user', 'When is go live?');
  out := out || ' | own AI rows: ' || (select count(*) from public.project_ai_summaries where project_id = p1) || '/' || (select count(*) from public.assistant_messages where project_id = p1);

  perform set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  out := out || ' | outsider: summaries ' || (select count(*) from public.project_ai_summaries where project_id = p1)
      || ', archive ' || (public.archive_project(p1)->>'reason') || ', availability ' || public.project_availability(p1);
  raise exception 'PART4 CHECK: %', out;
end $$;
