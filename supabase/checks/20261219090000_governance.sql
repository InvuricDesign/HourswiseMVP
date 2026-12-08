-- Check for Spec D Part 2 (governance and communication, M13). Runs as a real user inside one block that always
-- rolls back (it ends by raising its result), in a throwaway workspace. Replace the user's id.
--
-- A client's note after an escalation (portal_add_note) needs a client account; its rules are in the unit tests.
--
-- Recorded result, 8 Dec 2026, all as expected:
--   PM saves governance: true, a list refused | escalation recorded: 1, on the action: true round 1
--   sent in someone else's name: refused | team writing a client note: refused, non client adding a note: not_found
--   contact added: 1, bad email refused | message logged: 1 | digest runs visible: 0, writing one: refused
--   own unsubscribe: 1, someone else's: refused | stranger sees escalations 0, contacts 0, notes 0, messages 0, logging one: refused

do $$
declare
  me uuid := '00000000-0000-0000-0000-000000000000';
  stranger uuid := gen_random_uuid();
  co public.companies;
  p1 uuid; a1 uuid; s1 uuid; r jsonb; out text := '';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
  set local role authenticated;
  co := public.create_company('Governance Check Co', null, null, null, null, null, 'IN', 'Asia/Kolkata', '{}'::jsonb, null);
  insert into public.projects (company_id, name, kind, created_by) values (co.id, 'Governance check', 'internal', me) returning id into p1;

  -- M13.01: the PM saves the project's overrides.
  update public.projects set governance = '{"escalationDays": 5, "paused": true}'::jsonb where id = p1;
  out := 'PM saves governance: ' || ((select governance->>'escalationDays' from public.projects where id = p1) = '5');
  begin
    update public.projects set governance = '[]'::jsonb where id = p1;
    out := out || ' | FAIL: governance stored as a list';
  exception when others then out := out || ', a list refused';
  end;

  -- M13.03: an escalation is recorded on the action.
  insert into public.action_items (project_id, company_id, title, owner_id, source, created_by) values (p1, co.id, 'Overdue thing', me, 'manual', me) returning id into a1;
  insert into public.escalations (company_id, project_id, kind, action_item_id, recipients, message, round, days_overdue, sent_by)
  values (co.id, p1, 'client', a1, array[me], 'Hi, please help.', 1, 4, me);
  out := out || ' | escalation recorded: ' || (select count(*) from public.escalations where project_id = p1)
      || ', on the action: ' || ((select escalated_at from public.action_items where id = a1) is not null)
      || ' round ' || (select escalation_round from public.action_items where id = a1);
  begin
    insert into public.escalations (company_id, project_id, kind, action_item_id, recipients, message, sent_by) values (co.id, p1, 'client', a1, array[me], 'x', stranger);
    out := out || ' | FAIL: sent in someone else''s name';
  exception when others then out := out || ' | sent in someone else''s name: refused';
  end;
  begin
    update public.action_items set client_followup = 'Following up' where id = a1;
    out := out || ' | FAIL: the team wrote a client note';
  exception when others then out := out || ' | team writing a client note: refused';
  end;
  r := public.portal_add_note(a1, 'Following up');
  out := out || ', non client adding a note: ' || (r->>'reason');

  -- M13.04 and M13.05: stakeholders and messages.
  insert into public.project_stakeholders (company_id, project_id, name, email, note, created_by) values (co.id, p1, 'Ravi', 'ravi@example.com', 'Signs off budget', me) returning id into s1;
  begin
    insert into public.project_stakeholders (company_id, project_id, name, email) values (co.id, p1, 'Bad', 'not-an-email');
    out := out || ' | FAIL: a bad email accepted';
  exception when others then out := out || ' | contact added: 1, bad email refused';
  end;
  insert into public.project_stakeholder_notes (project_id, user_id, company_id, note) values (p1, me, co.id, 'Decides scope');
  insert into public.project_messages (company_id, project_id, purpose, subject, body, channel, delivery, created_by)
  values (co.id, p1, 'status_update', 'Update', 'Hello', 'outside', 'recorded', me);
  out := out || ' | message logged: ' || (select count(*) from public.project_messages where project_id = p1);

  -- M13.02: digest runs are for the job only; unsubscribing is your own.
  out := out || ' | digest runs visible: ' || (select count(*) from public.digest_runs);
  begin
    insert into public.digest_runs (company_id, user_id, audience, scope, period, signature, sent) values (co.id, me, 'teamMembers', 'all', '2026-12-08', 'x', true);
    out := out || ' | FAIL: a person wrote a digest run';
  exception when others then out := out || ', writing one: refused';
  end;
  insert into public.digest_unsubscribes (company_id, user_id) values (co.id, me);
  begin
    insert into public.digest_unsubscribes (company_id, user_id) values (co.id, stranger);
    out := out || ' | FAIL: unsubscribed someone else';
  exception when others then out := out || ' | own unsubscribe: 1, someone else''s: refused';
  end;

  -- Someone outside the workspace sees nothing.
  perform set_config('request.jwt.claims', json_build_object('sub', stranger, 'role', 'authenticated')::text, true);
  out := out || ' | stranger sees escalations ' || (select count(*) from public.escalations where project_id = p1)
      || ', contacts ' || (select count(*) from public.project_stakeholders where project_id = p1)
      || ', notes ' || (select count(*) from public.project_stakeholder_notes where project_id = p1)
      || ', messages ' || (select count(*) from public.project_messages where project_id = p1);
  begin
    insert into public.project_messages (company_id, project_id, purpose, subject, body, channel, created_by) values (co.id, p1, 'other', 'x', 'x', 'outside', stranger);
    out := out || ' | FAIL: a stranger logged a message';
  exception when others then out := out || ', logging one: refused';
  end;

  raise exception 'RESULT: %', out;
end $$;
