-- Rollback of 20261205004400_invoices.sql. Run the 004600 rollback first (the view reads this table).
-- The table moves into rollback_20261205 (kept, rows included).
create schema if not exists rollback_20261205;
revoke all on schema rollback_20261205 from public, anon, authenticated;
do $$ begin
  if to_regclass('public.fin_invoices') is not null and to_regclass('rollback_20261205.fin_invoices') is null then
    drop trigger if exists log_activity on public.fin_invoices;
    alter table public.fin_invoices set schema rollback_20261205;
  end if;
end $$;
