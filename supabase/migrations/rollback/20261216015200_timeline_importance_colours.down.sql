-- Rollback of 20261216015200_timeline_importance_colours.sql: the values are copied into backup_20261216 first
-- (archive, never delete), then the columns go.
do $$ begin
  if to_regclass('backup_20261216.timeline_settings_rolled_back') is null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'milestones' and column_name = 'importance') then
    create table backup_20261216.timeline_settings_rolled_back as
      select 'milestone' kind, id, importance, null::jsonb lane_colours from public.milestones
      union all select 'chapter', id, importance, null from public.life_chapters
      union all select 'settings', user_id, null, life_lane_colours from public.planner_settings;
    alter table backup_20261216.timeline_settings_rolled_back enable row level security;
  end if;
end $$;
alter table public.milestones drop constraint if exists milestones_importance_check;
alter table public.life_chapters drop constraint if exists life_chapters_importance_check;
alter table public.milestones drop column if exists importance;
alter table public.life_chapters drop column if exists importance;
alter table public.planner_settings drop column if exists life_lane_colours;
select 'timeline_importance_colours rolled back (values kept in backup_20261216)' as note;
