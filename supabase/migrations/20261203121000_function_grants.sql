-- Functions are executable by PUBLIC by default. Lock them down:
-- signed-out visitors can call none of them, and the trigger function is callable by nobody.
revoke execute on function public.handle_new_user() from public, anon, authenticated;

revoke execute on function public.is_company_member(uuid) from public, anon;
revoke execute on function public.is_company_admin(uuid) from public, anon;
revoke execute on function public.shares_company_with(uuid) from public, anon;
revoke execute on function public.create_company(text, text, text, text, text, text, text, jsonb) from public, anon;
revoke execute on function public.find_possible_duplicate_companies(text, text) from public, anon;

grant execute on function public.is_company_member(uuid) to authenticated;
grant execute on function public.is_company_admin(uuid) to authenticated;
grant execute on function public.shares_company_with(uuid) to authenticated;
grant execute on function public.create_company(text, text, text, text, text, text, text, jsonb) to authenticated;
grant execute on function public.find_possible_duplicate_companies(text, text) to authenticated;
