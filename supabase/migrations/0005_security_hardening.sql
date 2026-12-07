-- Security hardening. Run after 0004_watchlist_sections.sql. Safe to run more than once.

-- A profile picture address must be an https address. It is only ever shown as an image.
-- NOT VALID: rows saved earlier are left as they are; every new or changed value is checked.
alter table public.profiles drop constraint if exists profiles_avatar_url_https;
alter table public.profiles add constraint profiles_avatar_url_https
  check (avatar_url is null or avatar_url ~ '^https://[^[:space:]<>"'']+$') not valid;

-- The plan limits for saved alerts and scripts are enforced here, not only in the browser.
create or replace function public.enforce_document_limits() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  allowed integer;
begin
  if new.kind in ('alerts', 'scripts') then
    allowed := public.plan_limit(new.user_id, new.kind);
    if allowed is not null and jsonb_array_length(new.data) > allowed then
      raise exception 'Plan limit reached: %', new.kind using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists limit_documents on public.user_documents;
create trigger limit_documents before insert or update on public.user_documents
for each row execute function public.enforce_document_limits();
