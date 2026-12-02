-- 20261202000000_health_backup.sql
-- Planner V2 step 1 (Health). Run FIRST, before any other V2 migration.
-- Copies every health table, as it is now, into a private schema backup_20261202 inside the same database.
-- Nothing in public is changed. The schema is not exposed to the API (only the database owner can read it).
-- Safe to re-run: a table that is already backed up is left as it was (the first copy wins).
-- A second, off-database copy is exported as JSON to backups/ on the owner's computer (gitignored), see step 3.
-- Rollback: supabase/migrations/rollback/20261202000000_health_backup.down.sql (keeps the backup; see there).

create schema if not exists backup_20261202;
revoke all on schema backup_20261202 from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array[
    'health_daily', 'workouts', 'workout_sets', 'exercise_muscle_map', 'activities', 'health_routines',
    'health_flags', 'health_conditions', 'health_status', 'health_milestones', 'health_checkins', 'health_briefs',
    'health_settings', 'body_metrics', 'bp_readings', 'meals', 'sleep_scores', 'workout_sessions', 'workout_templates'
  ] loop
    if to_regclass('public.' || t) is not null and to_regclass('backup_20261202.' || t) is null then
      execute format('create table backup_20261202.%I as table public.%I', t, t);
    end if;
    if to_regclass('backup_20261202.' || t) is not null then
      execute format('alter table backup_20261202.%I enable row level security', t);   -- no policy: only the owner role can read
    end if;
  end loop;
end $$;

-- check: rows per table, original next to backup (counts only)
select t as table_name,
       (xpath('/row/n/text()', query_to_xml(format('select count(*) n from public.%I', t), false, true, '')))[1]::text::int as live_rows,
       (xpath('/row/n/text()', query_to_xml(format('select count(*) n from backup_20261202.%I', t), false, true, '')))[1]::text::int as backup_rows
from unnest(array['health_daily', 'workouts', 'workout_sets', 'exercise_muscle_map', 'activities', 'health_routines', 'health_flags',
  'health_conditions', 'health_status', 'health_milestones', 'health_checkins', 'health_briefs', 'health_settings', 'body_metrics',
  'bp_readings', 'meals', 'sleep_scores', 'workout_sessions', 'workout_templates']) t
where to_regclass('backup_20261202.' || t) is not null;
