-- 20261214013000_datapass_backup.sql
-- Data pass. Run FIRST. Copies the tables the data pass touches into the private schema backup_20261214.
-- Nothing in public is changed. Safe to re-run: the first copy wins.
-- Rollback: supabase/migrations/rollback/20261214013000_datapass_backup.down.sql (keeps the backup).
create schema if not exists backup_20261214;
revoke all on schema backup_20261214 from public, anon, authenticated;
do $$
declare t text;
begin
  foreach t in array array['pillars', 'habits', 'day_summaries', 'people', 'person_situations', 'person_band_history', 'journal'] loop
    if to_regclass('backup_20261214.' || t) is null then
      execute format('create table backup_20261214.%I as table public.%I', t, t);
      execute format('alter table backup_20261214.%I enable row level security', t);
    end if;
  end loop;
end $$;
select t as table_name,
       (xpath('/row/n/text()', query_to_xml(format('select count(*) n from public.%I', t), false, true, '')))[1]::text::int as live_rows,
       (xpath('/row/n/text()', query_to_xml(format('select count(*) n from backup_20261214.%I', t), false, true, '')))[1]::text::int as backup_rows
from unnest(array['pillars', 'habits', 'day_summaries', 'people', 'person_situations', 'person_band_history', 'journal']) t;
