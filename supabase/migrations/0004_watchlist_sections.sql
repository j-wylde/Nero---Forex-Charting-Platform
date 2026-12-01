-- Watchlist section headings ("###Name") are stored in the same array as the
-- symbols. They must not count towards the plan's symbols-per-watchlist limit.
-- Safe to run more than once.
create or replace function public.enforce_watchlist_limits() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  max_lists integer := public.plan_limit(new.user_id, 'watchlists');
  max_symbols integer := public.plan_limit(new.user_id, 'watchlist_symbols');
  held integer := (select count(*) from unnest(new.symbols) entry where entry not like '###%');
begin
  if max_symbols is not null and held > max_symbols then
    raise exception 'Plan limit reached: watchlist_symbols' using errcode = 'P0001';
  end if;
  -- Headings are free, but the list cannot grow without bound.
  if cardinality(new.symbols) - held > 40 then
    raise exception 'Plan limit reached: watchlist_sections' using errcode = 'P0001';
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
