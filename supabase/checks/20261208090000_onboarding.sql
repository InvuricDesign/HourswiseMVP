-- Check for the M01 onboarding migration. Runs as real signed in people inside one block that always
-- rolls back (it ends by raising its result), so it leaves no data behind.
-- Replace the Admin's id and workspace with real ones.
--
-- Recorded result, 8 Dec 2026 (Invuric workspace), all as expected:
--   people cannot queue emails | notification links stay inside the app | preview: sent | expired preview: expired
--   ask for a new one: true | duplicate by name ignoring case and suffix: 1 | gmail and other name: 0
--   join request: true, again is the same | accept: true, accept again opens it | join request settled by invite: approved
--   member sees 0 projects (none assigned) | welcomed after dismiss | rate limit true,true,false
--   created: plan=free, role=admin, remembered | admin notified: invite_renewal_asked,join_request | admin cannot see the other workspace

do $$
declare
  admin uuid := '00000000-0000-0000-0000-000000000000';   -- an Admin's user id
  co uuid := '00000000-0000-0000-0000-000000000000';      -- their workspace
  newbie uuid := gen_random_uuid();
  tok text := 'TESTTOKEN_' || replace(gen_random_uuid()::text, '-', '');
  tok2 text := 'TESTTOKEN_' || replace(gen_random_uuid()::text, '-', '');
  r jsonb; n int; out text := ''; created public.companies; blocked boolean;
begin
  -- A second person, created only inside this check.
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
  values ('00000000-0000-0000-0000-000000000000', newbie, 'authenticated', 'authenticated', 'm01-check@example.test', '', now(), now(), now(), '{}', '{"full_name":"M01 Check"}');

  -- Admin invites the new person (as the Admin).
  perform set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public.invitations (company_id, email, role, token_hash, invited_by) values (co, 'm01-check@example.test', 'member', encode(extensions.digest(tok, 'sha256'), 'hex'), admin);
  insert into public.invitations (company_id, email, role, token_hash, invited_by, expires_at) values (co, 'm01-check@example.test', 'member', encode(extensions.digest(tok2, 'sha256'), 'hex'), admin, now() - interval '1 day');
  begin
    perform public.queue_email(co, '{"to_email":"x@y.test","from_name":"W","subject":"Hi","html":"<p>x</p>","text_body":"x"}');
    out := out || 'FAIL: a signed in person queued an email';
  exception when others then out := out || 'people cannot queue emails: ok';
  end;
  begin
    insert into public.notifications (company_id, user_id, type, title, link) values (co, admin, 't', 't', 'https://evil.test');
    out := out || ' | FAIL: outside link stored';
  exception when others then out := out || ' | notification links stay inside the app: ok';
  end;

  -- The new person, signed in.
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', newbie, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := public.invitation_preview(tok);
  out := out || ' | preview: ' || (r->>'status') || ', ' || (r->>'workspace_name') || ', has_account=' || (r->>'has_account');
  out := out || ' | expired preview: ' || (public.invitation_preview(tok2)->>'status');
  r := public.respond_to_invitation(tok2, 'ask_again');
  out := out || ' | ask for a new one: ' || (r->>'ok');
  out := out || ' | duplicate by name ignoring case and suffix (expect 1): ' || (select count(*) from public.find_possible_duplicate_companies('INVURIC technologies, pvt. ltd', null, 'gmail.com'));
  out := out || ' | gmail and other name (expect 0): ' || (select count(*) from public.find_possible_duplicate_companies('Something Else', null, 'gmail.com'));
  r := public.request_to_join(co);
  out := out || ' | join request: ' || (r->>'ok') || ', again is the same: ' || (public.request_to_join(co)->>'already');
  out := out || ' | my request: ' || (select status || ' asking ' || array_to_string(admins, ',') from public.my_join_requests() limit 1);
  r := public.accept_invitation(tok);
  out := out || ' | accept: ' || (r->>'ok') || ' | accept again opens it: ' || (public.accept_invitation(tok)->>'already');
  out := out || ' | memberships: ' || (select string_agg(company_name || ' ' || role || ' welcomed=' || welcomed, ',') from public.my_memberships());
  out := out || ' | join request settled by invite: ' || (select status from public.my_join_requests() limit 1);
  select count(*) into n from public.projects;
  out := out || ' | sees projects (member, none assigned): ' || n;
  perform public.mark_welcomed(co);
  out := out || ' | welcomed after dismiss: ' || (select welcomed from public.my_memberships() where company_id = co);
  out := out || ' | rate limit 3 tries of max 2: ' || (public.rate_limit('check:abcdefghijklmnop', 2, 60)->>'allowed') || ',' || (public.rate_limit('check:abcdefghijklmnop', 2, 60)->>'allowed') || ',' || (public.rate_limit('check:abcdefghijklmnop', 2, 60)->>'allowed');
  created := public.create_company('M01 Check Co', null, null, null, null, null, 'IN', 'Asia/Kolkata', '{}'::jsonb, null);
  out := out || ' | created: plan=' || created.plan_key || ', role=' || (select role from public.company_members where company_id = created.id and user_id = newbie)
             || ', remembered=' || ((select last_company_id from public.profiles where id = newbie) = created.id);

  -- Admin sees the decline and renewal notifications and the join request.
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  out := out || ' | admin notified: ' || (select string_agg(type, ',' order by type) from public.notifications where body = 'm01-check@example.test' or title like 'M01 Check%');
  out := out || ' | admin sees the other workspace (expect 0): ' || (select count(*) from public.companies where id = created.id);

  raise exception 'RESULT (rolled back): %', out;
end $$;
