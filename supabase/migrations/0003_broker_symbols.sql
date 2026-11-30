-- Symbols now name their broker, for example DERIV:XAUUSD. Plain names saved
-- earlier stay valid. Run after 0002_workspace_documents.sql.

alter table public.drawings drop constraint if exists drawings_symbol_check;
alter table public.drawings add constraint drawings_symbol_check
  check (symbol ~ '^([A-Z]{3,12}:[A-Za-z0-9_.-]{1,30}|[A-Z0-9]{1,20})$');
