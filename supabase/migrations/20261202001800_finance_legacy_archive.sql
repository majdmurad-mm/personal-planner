-- 20261202001800_finance_legacy_archive.sql
-- Planner V2 step 2 (Money): retire the legacy finance_accounts and finance_transactions. They are checked to be
-- empty; then they are marked archived (a table comment) and the app can no longer write to them (insert, update
-- and delete taken from the app roles). They stay readable and are NOT dropped. If either holds rows, nothing is
-- changed and a notice says so.
-- Safe to re-run.
-- Rollback: supabase/migrations/rollback/20261202001800_finance_legacy_archive.down.sql

do $$
declare na int; nt int;
begin
  select count(*) into na from public.finance_accounts;
  select count(*) into nt from public.finance_transactions;
  if na = 0 and nt = 0 then
    comment on table public.finance_accounts is 'ARCHIVED (Planner V2, 2026-12-02): replaced by fin_accounts and fin_loans. Kept, never dropped. Read-only for the app.';
    comment on table public.finance_transactions is 'ARCHIVED (Planner V2, 2026-12-02): replaced by fin_transactions. Kept, never dropped. Read-only for the app.';
    revoke insert, update, delete on public.finance_accounts, public.finance_transactions from anon, authenticated;
  else
    raise notice 'finance_accounts has % rows and finance_transactions % rows: left as they are', na, nt;
  end if;
end $$;

-- check
select c.relname as table_name, obj_description(c.oid) is not null as archived_note,
       has_table_privilege('authenticated', c.oid, 'INSERT') as app_can_insert, has_table_privilege('authenticated', c.oid, 'SELECT') as app_can_read
from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname in ('finance_accounts', 'finance_transactions');
