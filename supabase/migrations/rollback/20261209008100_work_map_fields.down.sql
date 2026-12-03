-- Rollback of 20261209008100_work_map_fields.sql. The new columns' values are copied into rollback_20261209 first,
-- then the constraints and columns are removed. Titles were never changed, so nothing else needs restoring.
create schema if not exists rollback_20261209;
revoke all on schema rollback_20261209 from public, anon, authenticated;
do $$ begin
  if to_regclass('rollback_20261209.goals_map') is null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'goals' and column_name = 'colour') then
    create table rollback_20261209.goals_map as select id, colour, map_icon, map_pos from public.goals;
    create table rollback_20261209.projects_map as select id, map_icon, map_pos from public.projects;
    create table rollback_20261209.actions_status as select id, status from public.actions where status is not null;
    alter table rollback_20261209.goals_map enable row level security;
    alter table rollback_20261209.projects_map enable row level security;
    alter table rollback_20261209.actions_status enable row level security;
  end if;
end $$;
alter table public.goals drop constraint if exists goals_colour_check, drop constraint if exists goals_map_icon_check;
alter table public.projects drop constraint if exists projects_map_icon_check;
alter table public.actions drop constraint if exists actions_status_check;
alter table public.goals drop column if exists colour, drop column if exists map_icon, drop column if exists map_pos;
alter table public.projects drop column if exists map_icon, drop column if exists map_pos;
alter table public.actions drop column if exists status;
