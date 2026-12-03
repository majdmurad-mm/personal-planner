-- Rollback of 20261203002500_planner_settings_time.sql. The added columns' values are copied into
-- rollback_20261203 first, then the constraint and the columns are removed.
create schema if not exists rollback_20261203;
revoke all on schema rollback_20261203 from public, anon, authenticated;
do $$ begin
  if to_regclass('rollback_20261203.planner_settings_time_columns') is null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'planner_settings' and column_name = 'sleep_start') then
    create table rollback_20261203.planner_settings_time_columns as select user_id, sleep_start, sleep_end, work_source, sleep_source, birth_date from public.planner_settings;
    alter table rollback_20261203.planner_settings_time_columns enable row level security;
  end if;
end $$;
alter table public.planner_settings drop constraint if exists planner_settings_sources_check;
alter table public.planner_settings drop column if exists sleep_start, drop column if exists sleep_end, drop column if exists work_source, drop column if exists sleep_source, drop column if exists birth_date;
