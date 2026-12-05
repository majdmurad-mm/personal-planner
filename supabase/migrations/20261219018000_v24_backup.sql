-- 20261219018000_v24_backup.sql
-- Planner V2.4. Run FIRST. Copies the tables this round touches into the private schema backup_20261219:
-- person_moments, day_summaries, points_of_interest, health_daily, people. Nothing in public is changed.
-- Safe to re-run: the first copy wins.
-- Rollback: supabase/migrations/rollback/20261219018000_v24_backup.down.sql (keeps the backup).
create schema if not exists backup_20261219;
revoke all on schema backup_20261219 from public, anon, authenticated;
do $$
declare t text;
begin
  foreach t in array array['person_moments', 'day_summaries', 'points_of_interest', 'health_daily', 'people'] loop
    if to_regclass('backup_20261219.' || t) is null then
      execute format('create table backup_20261219.%I as table public.%I', t, t);
      execute format('alter table backup_20261219.%I enable row level security', t);
    end if;
  end loop;
end $$;
select t as table_name,
       (xpath('/row/n/text()', query_to_xml(format('select count(*) n from public.%I', t), false, true, '')))[1]::text::int as live_rows,
       (xpath('/row/n/text()', query_to_xml(format('select count(*) n from backup_20261219.%I', t), false, true, '')))[1]::text::int as backup_rows
from unnest(array['person_moments', 'day_summaries', 'points_of_interest', 'health_daily', 'people']) t;
