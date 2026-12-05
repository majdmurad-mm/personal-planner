-- 20261218017000_v23_backup.sql
-- Planner V2.3 (Day timeline, location). Run FIRST. Copies the tables this round touches into the private schema
-- backup_20261218: gps_pings, points_of_interest, milestones, health_daily. Nothing in public is changed.
-- Safe to re-run: the first copy wins.
-- Rollback: supabase/migrations/rollback/20261218017000_v23_backup.down.sql (keeps the backup).
create schema if not exists backup_20261218;
revoke all on schema backup_20261218 from public, anon, authenticated;
do $$
declare t text;
begin
  foreach t in array array['gps_pings', 'points_of_interest', 'milestones', 'health_daily'] loop
    if to_regclass('backup_20261218.' || t) is null then
      execute format('create table backup_20261218.%I as table public.%I', t, t);
      execute format('alter table backup_20261218.%I enable row level security', t);
    end if;
  end loop;
end $$;
select t as table_name,
       (xpath('/row/n/text()', query_to_xml(format('select count(*) n from public.%I', t), false, true, '')))[1]::text::int as live_rows,
       (xpath('/row/n/text()', query_to_xml(format('select count(*) n from backup_20261218.%I', t), false, true, '')))[1]::text::int as backup_rows
from unnest(array['gps_pings', 'points_of_interest', 'milestones', 'health_daily']) t;
