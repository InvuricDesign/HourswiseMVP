-- Log entries link to change requests too (Spec C M09.01, completed with M11).
alter table public.log_entry_links add column change_request_id uuid references public.change_requests (id) on delete cascade;
alter table public.log_entry_links drop constraint log_entry_links_check;
alter table public.log_entry_links add constraint log_entry_links_check check (num_nonnulls(plan_item_id, risk_id, document_id, change_request_id) = 1);
drop index public.log_entry_links_unique;
create unique index log_entry_links_unique on public.log_entry_links (entry_id, coalesce(plan_item_id, risk_id, document_id, change_request_id));

drop policy "log_entry_links: change" on public.log_entry_links;
create policy "log_entry_links: change" on public.log_entry_links for all to authenticated
    using (exists (select 1 from public.project_log_entries e where e.id = entry_id and public.can_work_on_project(e.project_id)))
    with check (exists (
        select 1 from public.project_log_entries e where e.id = entry_id and public.can_work_on_project(e.project_id)
          and (plan_item_id is null or exists (select 1 from public.plan_items i where i.id = plan_item_id and i.project_id = e.project_id))
          and (risk_id is null or exists (select 1 from public.project_risks r where r.id = risk_id and r.project_id = e.project_id))
          and (document_id is null or exists (select 1 from public.documents d where d.id = document_id and d.project_id = e.project_id))
          and (change_request_id is null or exists (select 1 from public.change_requests c where c.id = change_request_id and c.project_id = e.project_id))));
