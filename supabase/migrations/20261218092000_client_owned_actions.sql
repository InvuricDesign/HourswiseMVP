-- Whether an action is owned by a client user (a client action), kept by the database so every screen agrees.
alter table public.action_items add column for_client boolean not null default false;
create index action_items_client_idx on public.action_items (project_id, status) where for_client;

create or replace function public.mark_client_action()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    new.for_client := new.owner_id is not null and exists (
        select 1 from public.projects p join public.client_memberships c on c.client_org_id = p.client_org_id and c.user_id = new.owner_id
        where p.id = new.project_id);
    return new;
end;
$$;
revoke execute on function public.mark_client_action() from public, anon, authenticated;
create trigger action_items_for_client before insert or update of owner_id on public.action_items for each row execute function public.mark_client_action();
update public.action_items a set for_client = true
where exists (select 1 from public.projects p join public.client_memberships c on c.client_org_id = p.client_org_id and c.user_id = a.owner_id where p.id = a.project_id);
