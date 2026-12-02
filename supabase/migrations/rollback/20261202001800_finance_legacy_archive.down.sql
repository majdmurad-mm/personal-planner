-- Rollback of 20261202001800_finance_legacy_archive.sql. Gives the app its write access back and removes the
-- archived note. The tables were never changed otherwise.
grant insert, update, delete on public.finance_accounts, public.finance_transactions to anon, authenticated;
comment on table public.finance_accounts is null;
comment on table public.finance_transactions is null;
