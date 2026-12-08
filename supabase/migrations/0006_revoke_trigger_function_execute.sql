-- Trigger functions are never meant to be called through the API (Supabase advisor 0028/0029).
-- Safe to run more than once. Triggers still fire: EXECUTE is not checked for trigger calls.
revoke execute on function public.enforce_document_limits() from public, anon, authenticated;
revoke execute on function public.enforce_row_limit() from public, anon, authenticated;
revoke execute on function public.enforce_watchlist_limits() from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
