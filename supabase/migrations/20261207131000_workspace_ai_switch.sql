-- Workspace AI switch (Spec A M02.05.S1). When off, no AI calls are made anywhere in the workspace.
-- Stored on the workspace, read by the one AI service before every call.
alter table public.companies add column ai_enabled boolean not null default true;
