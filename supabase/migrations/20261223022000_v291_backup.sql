-- 20261223022000_v291_backup.sql
-- Planner V2.9.1. Run FIRST. Copies the tables this round touches into the private schema backup_20261223.
-- Nothing in public is changed. Safe to re-run (a table already copied is left as it is).
-- Rollback: supabase/migrations/rollback/20261223022000_v291_backup.down.sql (keeps the backup).
create schema if not exists backup_20261223;
revoke all on schema backup_20261223 from public, anon, authenticated;
do $$
declare t text;
begin
  foreach t in array array['location_visits', 'location_trips', 'location_names', 'points_of_interest', 'sync_status', 'milestones', 'milestone_people', 'experiences', 'day_moods', 'day_summaries', 'health_status', 'body_notes', 'actions', 'music_artists'] loop
    if to_regclass('public.' || t) is not null and to_regclass('backup_20261223.' || t) is null then
      execute format('create table backup_20261223.%I as table public.%I', t, t);
      execute format('alter table backup_20261223.%I enable row level security', t);
    end if;
  end loop;
end $$;
select string_agg(t || ':' || (xpath('/row/n/text()', query_to_xml(format('select count(*) n from backup_20261223.%I', t), false, true, '')))[1]::text, ' ') as backup_rows
from unnest(array['location_visits', 'location_trips', 'location_names', 'points_of_interest', 'sync_status', 'milestones', 'milestone_people', 'experiences', 'day_moods', 'day_summaries', 'health_status', 'body_notes', 'actions', 'music_artists']) t where to_regclass('backup_20261223.' || t) is not null;
