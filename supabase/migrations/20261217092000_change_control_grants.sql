-- Trigger functions of change control are not callable through the API (they still run as triggers).
revoke execute on function public.check_change_cost() from public, anon, authenticated;
revoke execute on function public.guard_change_request() from public, anon, authenticated;
