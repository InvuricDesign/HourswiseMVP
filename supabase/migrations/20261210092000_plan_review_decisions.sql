-- M07.05.S2: Keep or Remove per draft item is remembered until Finish review, so the PM can change their mind.
alter table public.plan_drafts add column decisions jsonb not null default '{}'::jsonb check (jsonb_typeof(decisions) = 'object');
