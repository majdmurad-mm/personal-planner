-- 20261217016000_v21_backup.sql
-- Planner V2.1. Run FIRST. Copies the tables this round touches into the private schema backup_20261217:
-- fin_accounts (the shared account's share) and people (the score override). Nothing in public is changed.
-- Safe to re-run: the first copy wins.
-- Rollback: supabase/migrations/rollback/20261217016000_v21_backup.down.sql (keeps the backup).
create schema if not exists backup_20261217;
revoke all on schema backup_20261217 from public, anon, authenticated;
do $$
declare t text;
begin
  foreach t in array array['fin_accounts', 'people'] loop
    if to_regclass('backup_20261217.' || t) is null then
      execute format('create table backup_20261217.%I as table public.%I', t, t);
      execute format('alter table backup_20261217.%I enable row level security', t);
    end if;
  end loop;
end $$;
select t as table_name,
       (xpath('/row/n/text()', query_to_xml(format('select count(*) n from public.%I', t), false, true, '')))[1]::text::int as live_rows,
       (xpath('/row/n/text()', query_to_xml(format('select count(*) n from backup_20261217.%I', t), false, true, '')))[1]::text::int as backup_rows
from unnest(array['fin_accounts', 'people']) t;
