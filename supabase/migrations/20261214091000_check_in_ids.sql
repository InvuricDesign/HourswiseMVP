-- The server chooses the check-in id, so the email link (derived from the id with a server secret)
-- can be rebuilt for reminders without ever being stored.
create or replace function public.create_check_in(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
    new_id uuid;
    pr jsonb;
begin
    if not public.is_service_role() then raise exception 'server only' using errcode = '42501'; end if;
    insert into public.check_ins (id, company_id, user_id, day, due_by, link_expires_at, token_hash)
    values (coalesce((p->>'id')::uuid, gen_random_uuid()), (p->>'company_id')::uuid, (p->>'user_id')::uuid, (p->>'day')::date,
            (p->>'due_by')::timestamptz, (p->>'link_expires_at')::timestamptz, p->>'token_hash')
    on conflict (company_id, user_id, day) do nothing
    returning id into new_id;
    if new_id is null then return null; end if;
    update public.check_ins set closed_at = now()
     where company_id = (p->>'company_id')::uuid and user_id = (p->>'user_id')::uuid and id <> new_id and closed_at is null;
    for pr in select * from jsonb_array_elements(p->'projects') loop
        insert into public.check_in_projects (check_in_id, project_id, company_id, questions, task_ids)
        values (new_id, (pr->>'project_id')::uuid, (p->>'company_id')::uuid, pr->'questions',
                coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(pr->'task_ids') x), '{}'));
    end loop;
    return new_id;
end;
$$;
revoke execute on function public.create_check_in(jsonb) from public, anon, authenticated;
grant execute on function public.create_check_in(jsonb) to service_role;
