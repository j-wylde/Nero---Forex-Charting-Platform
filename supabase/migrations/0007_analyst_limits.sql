-- Daily cap on AI explanations in the Chart Analyst panel, per plan. Generous while in development;
-- tune per plan without touching application code. The server currently applies the default (20 a day)
-- until it reads a signed-in user's plan.
insert into public.plan_limits (plan_id, key, value)
select p.id, 'ai_explanations_per_day', 20
from public.plans p
on conflict (plan_id, key) do nothing;
