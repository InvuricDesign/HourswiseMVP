-- Check for budget visibility (8 Dec 2026). Runs as a real user inside one block that always rolls back
-- (it ends by raising its result), in a throwaway workspace. Replace the user's id with a real one.
-- The same person is made a Team Member who leads the project, to see what a PM sees under each rule.
--
-- Recorded result, 8 Dec 2026, all as expected:
--   admin sees budget: true, rows 1, money gap flagged true | admin restricts contract: true | readings refuse budgets: ok
--   PM under admins rule: sees false, budget rows 0, reading money 0, money gaps 0, restricted doc 0, its versions 0, its reading 1 (scope stays; money apart), named as source 1,
--     widen to self not_budget_holder, lift restriction not_budget_holder, write 0
--   PM under pms rule: sees true, rows 1, restricted doc 1, draft budget true | project override to admins: true, sees false

do $$
declare
  me uuid := '00000000-0000-0000-0000-000000000000';
  co public.companies;
  p1 uuid; doc uuid; ver uuid; rd uuid; r jsonb; out text := '';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
  set local role authenticated;
  co := public.create_company('Budget Check Co', null, null, null, null, null, 'IN', 'Asia/Kolkata', '{}'::jsonb, null);
  insert into public.projects (company_id, name, kind, created_by) values (co.id, 'Budget check', 'internal', me) returning id into p1;
  insert into public.project_budgets (project_id, company_id, amount, currency) values (p1, co.id, 48000, 'USD');
  insert into public.documents (project_id, company_id, title, doc_type, visibility, created_by) values (p1, co.id, 'Contract', 'contract', 'internal', me) returning id into doc;
  insert into public.project_documents (project_id, company_id, document_id, storage_path, file_name, uploaded_by) values (p1, co.id, doc, co.id || '/' || p1 || '/x-contract.pdf', 'contract.pdf', me) returning id into ver;
  insert into public.document_readings (company_id, project_id, document_id, storage_path, file_name, outcome, reading, read_by)
    values (co.id, p1, ver, co.id || '/' || p1 || '/x-contract.pdf', 'contract.pdf', 'read', '{"budgets":[]}', me) returning id into rd;
  insert into public.reading_budgets (reading_id, company_id, budgets) values (rd, co.id, '[{"amount":48000,"currency":"USD"}]');
  insert into public.project_gaps (project_id, company_id, gap_type, text, created_by) values (p1, co.id, 'unclear', 'Payment milestones are not stated', me);
  out := 'admin sees budget: ' || public.can_see_budget(p1) || ', rows ' || (select count(*) from public.project_budgets where project_id = p1)
      || ', money gap flagged ' || (select about_budget from public.project_gaps where project_id = p1 limit 1);
  r := public.set_document_visibility(doc, 'restricted');
  out := out || ' | admin restricts contract: ' || (r->>'ok');
  begin
    insert into public.document_readings (company_id, project_id, storage_path, file_name, outcome, reading, read_by)
      values (co.id, p1, 'x', 'x', 'read', '{"budgets":[{"amount":1}]}', me);
    out := out || ' | FAIL: a reading kept a budget';
  exception when others then out := out || ' | readings refuse budgets: ok';
  end;

  -- The same person as a Team Member who is the project's PM, workspace rule 'admins' (the default).
  reset role;
  alter table public.company_members disable trigger user;
  update public.company_members set role = 'member' where company_id = co.id and user_id = me;
  update public.document_readings set read_by = null where id = rd;   -- as if someone else had read it
  alter table public.company_members enable trigger user;
  set local role authenticated;
  out := out || ' | PM under admins rule: sees ' || public.can_see_budget(p1)
      || ', budget rows ' || (select count(*) from public.project_budgets where project_id = p1)
      || ', reading money ' || (select count(*) from public.reading_budgets where reading_id = rd)
      || ', money gaps ' || (select count(*) from public.project_gaps where project_id = p1)
      || ', restricted doc ' || (select count(*) from public.documents where id = doc)
      || ', its versions ' || (select count(*) from public.project_documents where document_id = doc)
      || ', its reading ' || (select count(*) from public.document_readings where id = rd)
      || ', named as source ' || (select count(*) from public.restricted_document_sources(p1))
      || ', widen to self ' || (public.set_budget_visibility(p1, 'pms')->>'reason')
      || ', lift restriction ' || (public.set_document_visibility(doc, 'internal')->>'reason');
  begin
    update public.project_budgets set amount = 1 where project_id = p1;
    out := out || ', write ' || (select count(*) from public.project_budgets where project_id = p1 and amount = 1);
  exception when others then out := out || ', write refused';
  end;

  -- Workspace rule 'pms': the project's PM sees it.
  reset role;
  update public.companies set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{governance}', coalesce(settings -> 'governance', '{}'::jsonb) || '{"budgetVisibility":"pms"}') where id = co.id;
  set local role authenticated;
  out := out || ' | PM under pms rule: sees ' || public.can_see_budget(p1) || ', rows ' || (select count(*) from public.project_budgets where project_id = p1)
      || ', restricted doc ' || (select count(*) from public.documents where id = doc) || ', draft budget ' || public.can_see_draft_budget(co.id);
  -- Project override back to 'admins' (set by someone who sees it): hidden again.
  r := public.set_budget_visibility(p1, 'admins');
  out := out || ' | project override to admins: ' || (r->>'ok') || ', sees ' || public.can_see_budget(p1);
  raise exception 'BUDGET CHECK: %', out;
end $$;
