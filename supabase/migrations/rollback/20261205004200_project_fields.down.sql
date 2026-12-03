-- Rollback of 20261205004200_project_fields.sql. The added columns' values are copied into rollback_20261205
-- first, then the trigger, constraints and columns are removed. done keeps its last value.
create schema if not exists rollback_20261205;
revoke all on schema rollback_20261205 from public, anon, authenticated;
do $$ begin
  if to_regclass('rollback_20261205.projects_v2_columns') is null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'projects' and column_name = 'side') then
    create table rollback_20261205.projects_v2_columns as select id, side, status, start_date, end_date, client, aim, summary, key_links, info_fields from public.projects;
    alter table rollback_20261205.projects_v2_columns enable row level security;
  end if;
  if to_regclass('rollback_20261205.goals_side') is null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'goals' and column_name = 'side') then
    create table rollback_20261205.goals_side as select id, side from public.goals where side is not null;
    alter table rollback_20261205.goals_side enable row level security;
  end if;
end $$;
drop trigger if exists project_status_sync on public.projects;
drop function if exists public.project_status_sync();
alter table public.projects drop constraint if exists projects_side_check, drop constraint if exists projects_status_check, drop constraint if exists projects_dates_check, drop constraint if exists projects_info_fields_check, drop constraint if exists projects_key_links_check;
alter table public.goals drop constraint if exists goals_side_check;
alter table public.projects drop column if exists side, drop column if exists status, drop column if exists start_date, drop column if exists end_date, drop column if exists client, drop column if exists aim, drop column if exists summary, drop column if exists key_links, drop column if exists info_fields;
alter table public.goals drop column if exists side;
