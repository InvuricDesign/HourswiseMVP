-- Setup A6 (11 Dec 2026): the Free plan's AI credits and storage, set for testing and reviewed at launch.
-- Plans are data (Spec D M19.01); no limit number lives in the code.
update public.plans
set limits = limits || '{"ai_credits_per_month": 50, "storage_gb": 1}'::jsonb
where key = 'free';
