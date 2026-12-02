-- 20261202001000_finance_backup.sql
-- Planner V2 step 2 (Money). Run FIRST, before the other Money migrations.
-- Copies every finance table, as it is now, into the private schema backup_20261202 (made by the Health backup;
-- created here too if missing). Nothing in public is changed. Safe to re-run: the first copy wins.
-- Rollback: supabase/migrations/rollback/20261202001000_finance_backup.down.sql (keeps the backup).

create schema if not exists backup_20261202;
revoke all on schema backup_20261202 from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['fin_accounts', 'fin_balances', 'fin_transactions', 'fin_rules', 'fin_settings', 'finance_accounts', 'finance_transactions', 'finance_snapshots'] loop
    if to_regclass('public.' || t) is not null and to_regclass('backup_20261202.' || t) is null then
      execute format('create table backup_20261202.%I as table public.%I', t, t);
    end if;
    if to_regclass('backup_20261202.' || t) is not null then
      execute format('alter table backup_20261202.%I enable row level security', t);   -- no policy: only the owner role can read
    end if;
  end loop;
end $$;

-- check: rows per table, live next to backup (counts only)
select t as table_name,
       (xpath('/row/n/text()', query_to_xml(format('select count(*) n from public.%I', t), false, true, '')))[1]::text::int as live_rows,
       (xpath('/row/n/text()', query_to_xml(format('select count(*) n from backup_20261202.%I', t), false, true, '')))[1]::text::int as backup_rows
from unnest(array['fin_accounts', 'fin_balances', 'fin_transactions', 'fin_rules', 'fin_settings', 'finance_accounts', 'finance_transactions', 'finance_snapshots']) t
where to_regclass('backup_20261202.' || t) is not null;
