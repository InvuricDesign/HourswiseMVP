-- Spec D M19: the AI tab's top features count the same credit period as the limit (monthly from the workspace's creation day).
create or replace function public.workspace_ai_features(target_company uuid)
returns table (feature text, credits numeric, runs integer)
language sql
stable
security definer
set search_path = ''
as $$
    select r.feature, coalesce(sum(r.credits) filter (where not r.complimentary), 0), count(*)::int
    from public.ai_runs r, public.ai_credit_period(target_company, 0) per
    where public.is_company_admin(target_company) and r.company_id = target_company
      and r.created_at >= per.period_start
    group by r.feature
    order by 2 desc, 3 desc
    limit 3;
$$;
