-- Check for Spec D Part 5 (closure and handover M17): starting closure, exceptions, answers only through the
-- respond functions, Close needs acceptance or a reason, a closed project is read only and off the active limit,
-- reopen is Admin only, and the portal refuses people who are not client users. Runs as a real user inside one
-- block that always rolls back (it ends by raising its result), in a throwaway workspace. Replace the user's id.
--
-- A client user's acceptance and handover answers need a client account, which can't be created in the live
-- database from here; their rules are in the unit tests (closure.test.ts) and listed for human testing.
--
-- (active_project_room counts projects whose status is not closed, so the count below is what the limit sees.)
--
-- Recorded result, 8 Dec 2026, all as expected:
--   started: 1, blank reason: refused, same item twice: refused | PM writing accepted: refused, non approver answering: not_found,
--   PM accepting handover: refused | close without acceptance or reason: acceptance_needed, close with reason: true, status closed,
--   reason kept: true, counted toward the limit 1 to 0, can manage: false, can work: false, can edit plan: false,
--   plan edit after close changed: false | reopen without reason: reason_needed, reopen by Admin: true, status active,
--   can manage again: true | portal closure for non client: null, handover answer by non receiver: not_found

do $$
declare
  me uuid := '00000000-0000-0000-0000-000000000000';
  co public.companies;
  p1 uuid; t1 uuid; r jsonb; room_before integer; room_after integer; out text := '';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
  set local role authenticated;
  co := public.create_company('Closure Check Co', null, null, null, null, null, 'IN', 'Asia/Kolkata', '{}'::jsonb, null);
  insert into public.projects (company_id, name, kind, created_by) values (co.id, 'Closure check', 'internal', me) returning id into p1;
  insert into public.plan_items (project_id, company_id, type, title, created_by_ai) values (p1, co.id, 'task', 'Write guide', false) returning id into t1;

  -- M17.01: the PM starts closure; M17.02: exceptions need a reason and an impact, one per item.
  insert into public.project_closures (project_id, company_id, started_by) values (p1, co.id, me);
  out := 'started: ' || (select count(*) from public.project_closures where project_id = p1);
  begin
    insert into public.closure_exceptions (project_id, company_id, item_key, item_title, reason, impact) values (p1, co.id, 'task:' || t1, 'Write guide', ' ', 'x');
    out := out || ', blank reason: allowed';
  exception when others then out := out || ', blank reason: refused';
  end;
  insert into public.closure_exceptions (project_id, company_id, item_key, item_title, reason, impact) values (p1, co.id, 'task:' || t1, 'Write guide', 'Client writes it', 'None');
  begin
    insert into public.closure_exceptions (project_id, company_id, item_key, item_title, reason, impact) values (p1, co.id, 'task:' || t1, 'Write guide', 'Again', 'None');
    out := out || ', same item twice: allowed';
  exception when others then out := out || ', same item twice: refused';
  end;

  -- M17.04: the PM can't write the answer directly; only the named approver answers.
  begin
    update public.project_closures set acceptance_status = 'accepted' where project_id = p1;
    out := out || ' | PM writing accepted: allowed';
  exception when others then out := out || ' | PM writing accepted: refused';
  end;
  update public.project_closures set acceptance_status = 'pending', acceptance_version = 1, acceptance_approver = null where project_id = p1;
  r := public.respond_closure(p1, 'accepted', null);
  out := out || ', non approver answering: ' || (r->>'reason');
  begin
    update public.project_closures set handover_status = 'accepted' where project_id = p1;
    out := out || ', PM accepting handover: allowed';
  exception when others then out := out || ', PM accepting handover: refused';
  end;

  -- M17.06: Close needs acceptance or a reason; closed is read only and off the limit; reopen is Admin only.
  r := public.close_project(p1, null);
  out := out || ' | close without acceptance or reason: ' || (r->>'reason');
  room_before := (select count(*) from public.projects where company_id = co.id and status <> 'closed' and deleted_at is null);
  r := public.close_project(p1, 'The sponsor left');
  out := out || ', close with reason: ' || (r->>'ok') || ', status ' || (select status from public.projects where id = p1)
      || ', reason kept: ' || ((select closed_without_acceptance from public.projects where id = p1) = 'The sponsor left');
  room_after := (select count(*) from public.projects where company_id = co.id and status <> 'closed' and deleted_at is null);
  out := out || ', counted toward the limit ' || room_before || ' to ' || room_after;
  out := out || ', can manage: ' || public.can_manage_project(p1) || ', can work: ' || public.can_work_on_project(p1) || ', can edit plan: ' || public.can_edit_plan(p1);
  update public.plan_items set title = 'Changed' where id = t1;
  out := out || ', plan edit after close changed: ' || ((select title from public.plan_items where id = t1) = 'Changed');
  r := public.reopen_project(p1, ' ');
  out := out || ' | reopen without reason: ' || (r->>'reason');
  r := public.reopen_project(p1, 'Phase two');
  out := out || ', reopen by Admin: ' || (r->>'ok') || ', status ' || (select status from public.projects where id = p1) || ', can manage again: ' || public.can_manage_project(p1);

  -- The portal: people who are not client users get nothing.
  out := out || ' | portal closure for non client: ' || coalesce(public.portal_closure(p1, null)::text, 'null');
  r := public.respond_handover(p1, 'accepted', null);
  out := out || ', handover answer by non receiver: ' || (r->>'reason');

  raise exception 'CHECK RESULT: %', out;
end $$;
