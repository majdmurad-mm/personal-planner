-- 20261215014300_habits_purge.sql
-- Follow-up step 5: the owner removes every habit. A PERMANENT DELETE, the one approved exception to archive-never-
-- delete, for habits only. It deletes, in order:
--   1. the ticks (tracker_entries) of the habits' own tick lists,
--   2. the habits (all 16),
--   3. the habits' own tick lists (tracker_variables), only where nothing else uses them.
-- Nothing else is touched: tasks, events, goals, projects, notes, people, Hevy workouts, Garmin and health data, the
-- work-hour settings and every other tracker variable stay as they are. The habit feature stays (habit add).
-- Backups first: backup_20261215 (20261215014000) and the dated file export backups/habits-backup-2026-12-04.json/.sql.
-- Rollback: supabase/migrations/rollback/20261215014300_habits_purge.down.sql (restores everything from backup_20261215)
drop table if exists pg_temp.purge_vars;
create temp table purge_vars as select distinct tracker_variable_id as id from public.habits where tracker_variable_id is not null;
select (select count(*) from public.habits) habits_before, (select count(*) from public.tracker_entries where variable_id in (select id from purge_vars)) ticks_before, (select count(*) from purge_vars) lists_before;
delete from public.tracker_entries where variable_id in (select id from purge_vars);
delete from public.habits;
delete from public.tracker_variables v where v.id in (select id from purge_vars) and not exists (select 1 from public.habits h where h.tracker_variable_id = v.id);
select (select count(*) from public.habits) habits_after, (select count(*) from public.tracker_entries where variable_id in (select id from purge_vars)) ticks_after,
       (select count(*) from public.tracker_variables where id in (select id from purge_vars)) lists_after, (select count(*) from public.tracker_variables) other_lists_kept,
       (select count(*) from public.actions) actions, (select count(*) from public.workouts) workouts, (select count(*) from public.health_daily) health_days;
