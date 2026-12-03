-- 20261203002500_planner_settings_time.sql
-- Planner V2 step 3 (Time): what free hours are computed from.
--   * sleep_start / sleep_end: the usual sleep window (it may cross midnight).
--   * work_source / sleep_source: 'set' when the owner gave the value, 'default' when it is an assumption,
--     'garmin' when it was taken from synced sleep. The page shows which it is.
--   * birth_date: where the life timeline starts. Stored here, never in code.
-- No row is written here.
-- Safe to re-run.
-- Rollback: supabase/migrations/rollback/20261203002500_planner_settings_time.down.sql

alter table public.planner_settings add column if not exists sleep_start time;
alter table public.planner_settings add column if not exists sleep_end time;
alter table public.planner_settings add column if not exists work_source text;
alter table public.planner_settings add column if not exists sleep_source text;
alter table public.planner_settings add column if not exists birth_date date;
alter table public.planner_settings drop constraint if exists planner_settings_sources_check;
alter table public.planner_settings add constraint planner_settings_sources_check check (
  (work_source is null or work_source in ('set', 'default')) and (sleep_source is null or sleep_source in ('set', 'default', 'garmin')));

-- check (counts only)
select count(*) as settings_rows from public.planner_settings;
