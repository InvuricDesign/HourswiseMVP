-- Check for Spec C Part 4 (log, action items, priority board, gaps, replies). Runs as a real user inside one block
-- that always rolls back (it ends by raising its result), in a throwaway workspace. Replace the user's id.
--
-- Recorded result, 8 Dec 2026, all as expected:
--   PM logs a client visible decision with a link: 1 | owner outside the project: refused | PM places a card: 1
--   member edits someone else's entry: unchanged, member making it client visible: refused, edits own: edited
--   owner marks own action done: done, completed true, owner renaming it: refused | member reorders: unchanged, delete 0
--   member replies to a question: not_pm | stranger sees entries 0, actions 0, placements 0

do $$
declare
  me uuid := '00000000-0000-0000-0000-000000000000';
  stranger uuid := gen_random_uuid();
  co public.companies;
  p1 uuid; t1 uuid; e1 uuid; e2 uuid; a1 uuid; a2 uuid; r jsonb; out text := '';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
  set local role authenticated;
  co := public.create_company('Coordination Check Co', null, null, null, null, null, 'IN', 'Asia/Kolkata', '{}'::jsonb, null);
  insert into public.projects (company_id, name, kind, created_by) values (co.id, 'Coordination check', 'internal', me) returning id into p1;
  insert into public.plan_items (project_id, company_id, type, title, owner_id, start_date, end_date) values (p1, co.id, 'task', 'Design', me, current_date, current_date + 4) returning id into t1;

  -- As the PM.
  insert into public.project_log_entries (project_id, company_id, kind, title, occurred_on, context, created_by, client_visible)
  values (p1, co.id, 'decision', 'Use Stripe for payments', current_date, 'Lower fees', me, true) returning id into e1;
  insert into public.log_entry_links (entry_id, plan_item_id) values (e1, t1);
  out := 'PM logs a client visible decision with a link: ' || (select count(*) from public.log_entry_links where entry_id = e1);
  insert into public.action_items (project_id, company_id, title, owner_id, due_date, created_by) values (p1, co.id, 'Send wireframes', me, current_date + 2, me) returning id into a1;
  begin
    insert into public.action_items (project_id, company_id, title, owner_id, created_by) values (p1, co.id, 'Someone outside', stranger, me);
    out := out || ' | FAIL: an owner outside the project was saved';
  exception when others then out := out || ' | owner outside the project: refused';
  end;
  insert into public.priority_placements (project_id, company_id, item_kind, item_id, board_column, rank, placed_by) values (p1, co.id, 'task', t1, 'now', 1000, me);
  out := out || ' | PM places a card: ' || (select count(*) from public.priority_placements where project_id = p1);

  -- The same person as a Team Member who didn't write those.
  reset role;
  alter table public.company_members disable trigger user;
  alter table public.project_members disable trigger user;
  update public.company_members set role = 'member' where company_id = co.id and user_id = me;
  update public.project_members set role = 'member' where project_id = p1 and user_id = me;
  update public.project_log_entries set created_by = null where id = e1;
  update public.action_items set created_by = null where id = a1;
  alter table public.company_members enable trigger user;
  alter table public.project_members enable trigger user;
  set local role authenticated;

  update public.project_log_entries set title = 'Changed' where id = e1;
  out := out || ' | member edits someone else''s entry: ' || (select title from public.project_log_entries where id = e1);
  begin
    insert into public.project_log_entries (project_id, company_id, kind, title, occurred_on, created_by, client_visible)
    values (p1, co.id, 'decision', 'Member decision', current_date, me, true) returning id into e2;
    out := out || ', FAIL: member made a client visible entry';
  exception when others then out := out || ', member making it client visible: refused';
  end;
  insert into public.project_log_entries (project_id, company_id, kind, title, occurred_on, created_by) values (p1, co.id, 'decision', 'Member decision', current_date, me) returning id into e2;
  update public.project_log_entries set title = 'Member decision, edited' where id = e2;
  out := out || ', edits own: ' || (select title from public.project_log_entries where id = e2);

  update public.action_items set status = 'done' where id = a1;
  out := out || ' | owner marks own action done: ' || (select status from public.action_items where id = a1) || ', completed ' || ((select completed_at from public.action_items where id = a1) is not null);
  begin
    update public.action_items set title = 'Renamed by owner' where id = a1;
    out := out || ', FAIL: owner renamed it';
  exception when others then out := out || ', owner renaming it: refused';
  end;
  update public.priority_placements set rank = 1 where project_id = p1;
  out := out || ' | member reorders: rank ' || (select rank from public.priority_placements where project_id = p1);
  delete from public.priority_placements where project_id = p1;
  out := out || ', delete ' || (1 - (select count(*) from public.priority_placements where project_id = p1));
  r := public.reply_check_in_question(gen_random_uuid(), p1, 'Yes');
  out := out || ' | member replies to a question: ' || (r->>'reason');

  -- Someone outside the workspace.
  perform set_config('request.jwt.claims', json_build_object('sub', stranger, 'role', 'authenticated')::text, true);
  out := out || ' | stranger sees entries ' || (select count(*) from public.project_log_entries where project_id = p1)
      || ', actions ' || (select count(*) from public.action_items where project_id = p1)
      || ', placements ' || (select count(*) from public.priority_placements where project_id = p1);
  raise exception 'RESULT: %', out;
end $$;
