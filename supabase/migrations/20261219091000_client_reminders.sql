-- Reminder emails to the owner of a client action (Ankit, 8 Dec 2026; M13.02 with M14.03): before it is due, on the
-- day, and once when overdue. One row per action and kind, so each goes once. Written only by the scheduled job.
create table public.client_reminders (
    action_item_id uuid not null references public.action_items (id) on delete cascade,
    company_id uuid not null references public.companies (id) on delete cascade,
    kind text not null check (kind in ('before', 'due', 'overdue')),
    sent_at timestamptz not null default now(),
    primary key (action_item_id, kind)
);
alter table public.client_reminders enable row level security;
create policy "client_reminders: team reads" on public.client_reminders for select to authenticated
    using (exists (select 1 from public.action_items a where a.id = action_item_id and public.can_view_project(a.project_id)));
