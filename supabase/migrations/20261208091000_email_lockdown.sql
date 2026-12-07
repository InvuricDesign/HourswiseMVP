-- Security fix found while building M01: a signed in person could queue an email with any content
-- (and edit a pending one) through the database, and the scheduled job would send it from our address.
-- From now on only the server, with the service role key, queues and updates emails.
-- Notification links must be paths inside Hourswise, never outside addresses.

revoke execute on function public.queue_email(uuid, jsonb) from authenticated;
grant execute on function public.queue_email(uuid, jsonb) to service_role;

drop policy "email_messages: sender updates status" on public.email_messages;

alter table public.notifications
    add constraint notifications_link_inside_app check (link is null or (link ~ '^/[^/\\]' or link = '/'));

-- Called only by the server now: the caller passes who caused the email.
create or replace function public.queue_email(target_company uuid, message jsonb)
returns public.email_messages
language plpgsql
security definer
set search_path = ''
as $$
declare
    pending public.email_messages;
    last_sent timestamptz;
    result public.email_messages;
    g text := nullif(message->>'group_key', '');
begin
    if g is not null then
        select * into pending from public.email_messages
        where group_key = g and status = 'pending' and send_after > now() order by created_at desc limit 1 for update;
        if found then
            update public.email_messages
            set html = html || '<hr style="border:none;border-top:1px solid #EAECF0;margin:24px 0" />' || (message->>'html'),
                text_body = text_body || E'\n\n' || (message->>'text_body'),
                subject = coalesce(message->>'group_subject', subject)
            where id = pending.id
            returning * into result;
            return result;
        end if;
        select max(sent_at) into last_sent from public.email_messages where group_key = g and status in ('sent', 'logged');
    end if;
    insert into public.email_messages (company_id, notification_id, to_user_id, to_email, from_name, reply_to, subject, html, text_body,
                                       group_key, send_after, created_by)
    values (target_company, nullif(message->>'notification_id', '')::uuid, nullif(message->>'to_user_id', '')::uuid,
            lower(trim(message->>'to_email')), message->>'from_name', nullif(message->>'reply_to', ''), message->>'subject',
            message->>'html', message->>'text_body', g,
            case when last_sent is not null and last_sent > now() - interval '15 minutes' then last_sent + interval '15 minutes' else now() end,
            nullif(message->>'created_by', '')::uuid)
    returning * into result;
    return result;
end;
$$;
revoke execute on function public.queue_email(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.queue_email(uuid, jsonb) to service_role;
