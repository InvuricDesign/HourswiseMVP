-- Check for the Spec B M05 (part 1) migration. Runs as a real Admin inside one block that always rolls back
-- (it ends by raising its result), in a throwaway workspace. Replace the Admin's id with a real one.
--
-- Recorded result, 9 Dec 2026, all as expected:
--   created: status active, client Flick Check | org renamed, project shows: Flick Renamed
--   facts: start false, docs 0, team 1, client people 0, baseline false, marks {"no_checkins": true}
--   third project refused: project_limit | draft saved: Draft one at details | reading moved to project: 1
--   list rows: 2 (Ops, Flick Connect, each with its PM) | people step: 1 member(s), 0 client user(s) | outsider: rows 0, facts null

do $$
declare
  admin uuid := '00000000-0000-0000-0000-000000000000';   -- an Admin's user id
  co public.companies;
  org uuid; p1 uuid; p2 uuid; d1 uuid; r jsonb; out text := '';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  co := public.create_company('M05 Check Co', null, null, null, null, null, 'IN', 'Asia/Kolkata', '{}'::jsonb, null);
  insert into public.client_organisations (company_id, name, created_by) values (co.id, 'Flick Check', admin) returning id into org;

  -- Create picks the organisation; the name is copied from it.
  insert into public.projects (company_id, name, kind, client_org_id, created_by) values (co.id, 'Flick Connect', 'client', org, admin) returning id into p1;
  out := 'created: status ' || (select status from public.projects where id = p1) || ', client ' || (select client_name from public.projects where id = p1);
  update public.client_organisations set name = 'Flick Renamed' where id = org;
  out := out || ' | org renamed, project shows: ' || (select client_name from public.projects where id = p1);

  -- Setup facts: a project with only a name.
  r := public.project_setup_facts(p1);
  out := out || ' | facts: start ' || (r->>'has_start') || ', docs ' || (r->>'documents') || ', team ' || (r->>'team') || ', client people ' || (r->>'client_people') || ', baseline ' || (r->>'has_baseline');
  update public.projects set setup_marks = '{"no_checkins": true}' where id = p1;
  out := out || ', marks ' || (public.project_setup_facts(p1)->>'marks');

  -- Free plan: 2 active projects; the third is refused by the database itself.
  insert into public.projects (company_id, name, kind, created_by) values (co.id, 'Ops', 'internal', admin) returning id into p2;
  begin
    insert into public.projects (company_id, name, kind, created_by) values (co.id, 'Third', 'internal', admin);
    out := out || ' | FAIL: third project allowed';
  exception when others then out := out || ' | third project refused: ' || sqlerrm;
  end;

  -- Drafts don't count, are private, and can be read back.
  insert into public.project_setup_drafts (company_id, step, title, "values") values (co.id, 'details', 'Draft one', '{"name": "Draft one"}') returning id into d1;
  out := out || ' | draft saved: ' || (select title || ' at ' || step from public.project_setup_drafts where id = d1);
  insert into public.document_readings (company_id, draft_id, storage_path, file_name, outcome, reading, read_by)
    values (co.id, d1, co.id || '/drafts/' || d1 || '/x.pdf', 'x.pdf', 'read', '{"isProjectDocument": true}', admin);
  update public.document_readings set project_id = p1, draft_id = null where draft_id = d1;
  out := out || ' | reading moved to project: ' || (select count(*) from public.document_readings where project_id = p1);

  out := out || ' | list rows: ' || (select count(*) from public.project_rows(co.id)) || ' (' || (select string_agg(name || ' pm ' || array_to_string(pm_names, ','), '; ') from public.project_rows(co.id)) || ')';
  r := public.project_setup_people(co.id);
  out := out || ' | people step: ' || jsonb_array_length(r->'members') || ' member(s), ' || jsonb_array_length(r->'clients') || ' client user(s)';
  out := out || ' | outsider: rows ' || (select count(*) from public.project_rows(gen_random_uuid())) || ', facts ' || coalesce(public.project_setup_facts(gen_random_uuid())::text, 'null');
  raise exception 'RESULT (rolled back): %', out;
end $$;
