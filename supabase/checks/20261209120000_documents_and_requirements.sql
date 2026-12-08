-- Check for the Spec B M06 migration (documents, versions, summary corrections, gaps, requirements). Runs as a real
-- Admin inside one block that always rolls back (it ends by raising its result), in a throwaway workspace.
-- Replace the Admin's id with a real one.
--
-- Recorded result, 9 Dec 2026, all as expected:
--   can upload: true | a version number is used once: ok | versions: 3 (a restored file under version 3)
--   details: true (Flick SOW.pdf, contract) | visibility: client, audience (none yet) | deleted: true, listed 0, restored true
--   PMs only: the PM can still upload true | correction kept: 1 | dismiss needs a reason: ok
--   requirements numbered: R01,R02, linked 1 | outsider: upload null, audience null

do $$
declare
  admin uuid := '00000000-0000-0000-0000-000000000000';   -- an Admin's user id
  co public.companies;
  p1 uuid; d1 uuid; v1 uuid; v2 uuid; r jsonb; out text := ''; g1 uuid; q1 uuid; item uuid;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  co := public.create_company('M06 Check Co', null, null, null, null, null, 'IN', 'Asia/Kolkata', '{}'::jsonb, null);
  insert into public.projects (company_id, name, kind, created_by) values (co.id, 'Docs check', 'internal', admin) returning id into p1;

  out := 'can upload: ' || public.can_upload_document(p1);
  insert into public.documents (project_id, company_id, title, doc_type, created_by) values (p1, co.id, 'SOW.pdf', 'sow', admin) returning id into d1;
  insert into public.project_documents (document_id, project_id, company_id, uploaded_by, file_name, storage_path, version)
    values (d1, p1, co.id, admin, 'SOW.pdf', co.id || '/' || p1 || '/a-SOW.pdf', 1) returning id into v1;
  insert into public.project_documents (document_id, project_id, company_id, uploaded_by, file_name, storage_path, version, note)
    values (d1, p1, co.id, admin, 'SOW.pdf', co.id || '/' || p1 || '/b-SOW.pdf', 2, 'Client feedback round 2') returning id into v2;
  begin
    insert into public.project_documents (document_id, project_id, company_id, uploaded_by, file_name, storage_path, version)
      values (d1, p1, co.id, admin, 'SOW.pdf', 'x', 2);
    out := out || ' | FAIL: two version 2s';
  exception when others then out := out || ' | a version number is used once: ok';
  end;
  -- Restore makes an old file current again as a new version: the same path under version 3 is allowed.
  insert into public.project_documents (document_id, project_id, company_id, uploaded_by, file_name, storage_path, version, note)
    values (d1, p1, co.id, admin, 'SOW.pdf', co.id || '/' || p1 || '/a-SOW.pdf', 3, 'Restored from version 1');
  out := out || ' | versions: ' || (select count(*) from public.project_documents where document_id = d1);

  r := public.set_document_details(d1, 'Flick SOW.pdf', 'contract');
  out := out || ' | details: ' || (r->>'ok') || ' (' || (select title || ', ' || doc_type from public.documents where id = d1) || ')';
  r := public.set_document_visibility(d1, 'client');
  out := out || ' | visibility: ' || (select visibility from public.documents where id = d1) || ', audience ' || coalesce(array_to_string(public.document_audience(p1), ','), 'none');
  r := public.delete_document(d1);
  out := out || ' | deleted: ' || (r->>'ok') || ', listed ' || (select count(*) from public.documents where project_id = p1 and deleted_at is null);
  r := public.restore_document(d1);
  out := out || ', restored ' || (r->>'ok');

  update public.projects set document_uploaders = 'pms_only' where id = p1;
  out := out || ' | PMs only: the PM can still upload ' || public.can_upload_document(p1);

  insert into public.summary_corrections (project_id, company_id, part, value, ai_value, corrected_by)
    values (p1, co.id, 'budget', '{"kind":"list","items":[{"text":"EUR 50,000","source":"Checked by PM"}]}', null, admin);
  out := out || ' | correction kept: ' || (select count(*) from public.summary_corrections where project_id = p1);

  insert into public.project_gaps (project_id, company_id, gap_type, text, sources, importance, status, origin, created_by)
    values (p1, co.id, 'conflicting', 'Two fees.', '["SOW.pdf, page 7","SOW.pdf, page 9"]', 'important', 'suggested', 'ai', admin) returning id into g1;
  begin
    update public.project_gaps set status = 'dismissed' where id = g1;
    out := out || ' | FAIL: dismissed without a reason';
  exception when others then out := out || ' | dismiss needs a reason: ok';
  end;
  update public.project_gaps set status = 'resolved', answer = 'EUR 52,000 agreed', resolved_by = admin where id = g1;

  insert into public.project_requirements (project_id, company_id, number, statement, created_by) values (p1, co.id, 0, 'Offline mode', admin) returning id into q1;
  insert into public.project_requirements (project_id, company_id, number, statement, created_by, suggested, origin) values (p1, co.id, 0, 'CSV export', admin, true, 'ai');
  out := out || ' | requirements numbered: ' || (select string_agg('R' || lpad(number::text, 2, '0'), ',' order by number) from public.project_requirements where project_id = p1);
  insert into public.plan_items (project_id, company_id, type, title, created_by_ai) values (p1, co.id, 'task', 'Offline sync', false) returning id into item;
  insert into public.requirement_links (requirement_id, plan_item_id, project_id, company_id) values (q1, item, p1, co.id);
  out := out || ', linked ' || (select count(*) from public.requirement_links where requirement_id = q1);

  out := out || ' | outsider: upload ' || coalesce(public.can_upload_document(gen_random_uuid())::text, 'null') || ', audience ' || coalesce(array_to_string(public.document_audience(gen_random_uuid()), ','), 'null');
  raise exception 'RESULT (rolled back): %', out;
end $$;
