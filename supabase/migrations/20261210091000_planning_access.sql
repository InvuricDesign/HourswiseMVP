-- M07 follow up: who may change the plan.
-- Product Definition section 5 (permissions): Planning and Baseline is Full for Admins and PMs, View for
-- Team Members and Leadership. The M03 rules (PMs and Admins write) stay; the team wide write rules added by
-- 20261210090000 are removed. Baselines are written only by save_baseline, and client users don't read
-- baselines directly (their snapshot holds internal tasks); the portal gets its own view in Spec D.

drop policy if exists "plan_items: team add" on public.plan_items;
drop policy if exists "plan_items: team change" on public.plan_items;
drop policy if exists "plan_items: team remove" on public.plan_items;
drop policy if exists "plan_items: read with project" on public.plan_items;

drop policy if exists "plan_dependencies: team add" on public.plan_dependencies;
drop policy if exists "plan_dependencies: team change" on public.plan_dependencies;
drop policy if exists "plan_dependencies: team remove" on public.plan_dependencies;
drop policy if exists "plan_dependencies: read with project" on public.plan_dependencies;
create policy "plan_dependencies: pms change" on public.plan_dependencies for update to authenticated
    using (public.can_manage_project(project_id)) with check (public.can_manage_project(project_id));

drop policy if exists "plan_drafts: team read" on public.plan_drafts;
drop policy if exists "plan_drafts: team add" on public.plan_drafts;
drop policy if exists "plan_drafts: team change" on public.plan_drafts;
drop policy if exists "plan_drafts: team remove" on public.plan_drafts;

drop policy if exists "plan_baselines: pms add" on public.plan_baselines;
drop policy if exists "plan_baselines: read with project" on public.plan_baselines;
