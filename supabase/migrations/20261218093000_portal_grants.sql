-- Trigger functions are not callable through the API (security advisor). guard_action_item was recreated in the
-- client portal migration, which gave it the default grants back.
revoke execute on function public.guard_action_item() from public, anon, authenticated;
