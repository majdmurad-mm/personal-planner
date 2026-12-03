-- Rollback of 20261208007100_work_since.sql. The column's values are copied into rollback_20261208 first,
-- then the column is removed.
create schema if not exists rollback_20261208;
revoke all on schema rollback_20261208 from public, anon, authenticated;
do $$ begin
  if to_regclass('rollback_20261208.planner_settings_work_since') is null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'planner_settings' and column_name = 'work_since') then
    create table rollback_20261208.planner_settings_work_since as select user_id, work_since from public.planner_settings;
    alter table rollback_20261208.planner_settings_work_since enable row level security;
  end if;
end $$;
alter table public.planner_settings drop column if exists work_since;
