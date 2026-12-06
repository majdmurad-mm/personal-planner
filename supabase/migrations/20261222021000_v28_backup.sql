-- 20261222021000_v28_backup.sql
-- Planner V2.8. Run FIRST. Copies the tables this round touches into the private schema backup_20261222:
-- health_daily, experiences, location_visits, location_trips, gps_pings. Nothing in public is changed. Safe to re-run.
-- Rollback: supabase/migrations/rollback/20261222021000_v28_backup.down.sql (keeps the backup).
create schema if not exists backup_20261222;
revoke all on schema backup_20261222 from public, anon, authenticated;
do $$
declare t text;
begin
  foreach t in array array['health_daily', 'experiences', 'location_visits', 'location_trips', 'gps_pings'] loop
    if to_regclass('backup_20261222.' || t) is null then
      execute format('create table backup_20261222.%I as table public.%I', t, t);
      execute format('alter table backup_20261222.%I enable row level security', t);
    end if;
  end loop;
end $$;
select string_agg(t || ':' || (xpath('/row/n/text()', query_to_xml(format('select count(*) n from backup_20261222.%I', t), false, true, '')))[1]::text, ' ') as backup_rows
from unnest(array['health_daily', 'experiences', 'location_visits', 'location_trips', 'gps_pings']) t;
