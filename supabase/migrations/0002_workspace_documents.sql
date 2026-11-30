-- Alerts, alert history, journal and scripts: one JSON document per kind.
-- Run after 0001_foundation.sql.

create table public.user_documents (
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('alerts', 'alert_log', 'journal', 'scripts')),
  data jsonb not null check (jsonb_typeof(data) = 'array' and pg_column_size(data) <= 1572864),
  updated_at timestamptz not null default now(),
  primary key (user_id, kind)
);

create trigger touch before update on public.user_documents for each row execute function public.touch_updated_at();

alter table public.user_documents enable row level security;
revoke all on public.user_documents from anon, authenticated;
grant select, insert, update, delete on public.user_documents to authenticated;

create policy "own documents" on public.user_documents for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

insert into public.plan_limits (plan_id, key, value)
select p.id, l.key, l.value
from public.plans p
cross join (values
  ('charts_per_layout', 8),
  ('alerts', 100),
  ('scripts', 50)
) as l (key, value)
on conflict (plan_id, key) do nothing;
