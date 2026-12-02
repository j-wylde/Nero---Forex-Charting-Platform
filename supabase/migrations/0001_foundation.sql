-- ChartingPips foundation schema: accounts, entitlements and saved chart data.
-- Every user table has Row Level Security; users can only reach their own rows.

create table public.plans (
  id text primary key,
  name text not null
);

create table public.plan_limits (
  plan_id text not null references public.plans (id) on delete cascade,
  key text not null,
  -- NULL means unlimited.
  value integer check (value is null or value >= 0),
  primary key (plan_id, key)
);

insert into public.plans (id, name) values
  ('free', 'Free'), ('professional', 'Professional'), ('premium', 'Premium');

-- Generous during development; tune per plan without touching application code.
insert into public.plan_limits (plan_id, key, value)
select p.id, l.key, l.value
from public.plans p
cross join (values
  ('indicators_per_chart', 25),
  ('saved_layouts', 100),
  ('watchlists', 20),
  ('watchlist_symbols', 60)
) as l (key, value);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text unique check (username ~ '^[A-Za-z0-9_]{3,24}$'),
  display_name text check (char_length(display_name) <= 60),
  avatar_url text check (char_length(avatar_url) <= 500),
  plan_id text not null default 'free' references public.plans (id),
  created_at timestamptz not null default now()
);

create table public.user_preferences (
  user_id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null check (pg_column_size(data) <= 262144),
  updated_at timestamptz not null default now()
);

create table public.chart_layouts (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  document jsonb not null check (pg_column_size(document) <= 262144),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index chart_layouts_user on public.chart_layouts (user_id, updated_at desc);

create table public.watchlists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  symbols text[] not null default '{}',
  updated_at timestamptz not null default now(),
  unique (user_id, name)
);

create table public.drawings (
  user_id uuid not null references auth.users (id) on delete cascade,
  symbol text not null check (symbol ~ '^[A-Z0-9]{1,20}$'),
  objects jsonb not null check (jsonb_typeof(objects) = 'array' and pg_column_size(objects) <= 524288),
  updated_at timestamptz not null default now(),
  primary key (user_id, symbol)
);

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, left(coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)), 60));
  return new;
end $$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

create function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end $$;

create trigger touch before update on public.user_preferences for each row execute function public.touch_updated_at();
create trigger touch before update on public.chart_layouts for each row execute function public.touch_updated_at();
create trigger touch before update on public.watchlists for each row execute function public.touch_updated_at();
create trigger touch before update on public.drawings for each row execute function public.touch_updated_at();

-- Server-side entitlement checks, driven entirely by plan_limits.
create function public.plan_limit(target uuid, limit_key text) returns integer
language sql stable security definer set search_path = '' as $$
  select l.value
  from public.profiles p
  join public.plan_limits l on l.plan_id = p.plan_id and l.key = limit_key
  where p.id = target
$$;

create function public.enforce_row_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  allowed integer := public.plan_limit(new.user_id, tg_argv[0]);
  used integer;
  present boolean;
begin
  if allowed is null then return new; end if;
  -- Serialise inserts per user so concurrent requests cannot exceed the limit.
  perform pg_advisory_xact_lock(hashtext(new.user_id::text || tg_argv[0]));
  -- An upsert of an existing row also fires this trigger and must be allowed.
  execute format('select exists (select 1 from public.%I where id = $1)', tg_table_name)
    into present using new.id;
  if present then return new; end if;
  execute format('select count(*) from public.%I where user_id = $1', tg_table_name)
    into used using new.user_id;
  if used >= allowed then
    raise exception 'Plan limit reached: %', tg_argv[0] using errcode = 'P0001';
  end if;
  return new;
end $$;

create trigger limit_layouts before insert on public.chart_layouts
for each row execute function public.enforce_row_limit('saved_layouts');

-- Watchlists upsert by (user_id, name), so existing names are exempt.
create function public.enforce_watchlist_limits() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  max_lists integer := public.plan_limit(new.user_id, 'watchlists');
  max_symbols integer := public.plan_limit(new.user_id, 'watchlist_symbols');
begin
  if max_symbols is not null and cardinality(new.symbols) > max_symbols then
    raise exception 'Plan limit reached: watchlist_symbols' using errcode = 'P0001';
  end if;
  if tg_op = 'INSERT' and max_lists is not null then
    perform pg_advisory_xact_lock(hashtext(new.user_id::text || 'watchlists'));
    if not exists (select 1 from public.watchlists w where w.user_id = new.user_id and w.name = new.name)
       and (select count(*) from public.watchlists w where w.user_id = new.user_id) >= max_lists then
      raise exception 'Plan limit reached: watchlists' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;

create trigger limit_watchlists before insert or update on public.watchlists
for each row execute function public.enforce_watchlist_limits();

-- Access control -------------------------------------------------------------

alter table public.plans enable row level security;
alter table public.plan_limits enable row level security;
alter table public.profiles enable row level security;
alter table public.user_preferences enable row level security;
alter table public.chart_layouts enable row level security;
alter table public.watchlists enable row level security;
alter table public.drawings enable row level security;

revoke all on public.plans, public.plan_limits, public.profiles, public.user_preferences,
  public.chart_layouts, public.watchlists, public.drawings from anon, authenticated;

grant select on public.plans, public.plan_limits to anon, authenticated;
grant select on public.profiles to authenticated;
-- plan_id is deliberately absent: only the service role may change a plan.
grant update (username, display_name, avatar_url) on public.profiles to authenticated;
grant select, insert, update, delete on public.user_preferences, public.chart_layouts,
  public.watchlists, public.drawings to authenticated;

revoke execute on function public.plan_limit(uuid, text) from public, anon, authenticated;

create policy "plans are readable" on public.plans for select using (true);
create policy "limits are readable" on public.plan_limits for select using (true);

create policy "read own profile" on public.profiles for select to authenticated
  using ((select auth.uid()) = id);
create policy "update own profile" on public.profiles for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

create policy "own preferences" on public.user_preferences for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own layouts" on public.chart_layouts for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own watchlists" on public.watchlists for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own drawings" on public.drawings for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Profile pictures: public to view, writable only inside the owner's folder.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

create policy "upload own avatar" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "replace own avatar" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "read own avatar object" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "delete own avatar" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
