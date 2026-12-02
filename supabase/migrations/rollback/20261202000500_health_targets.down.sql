-- Rollback of 20261202000500_health_targets.sql. The added columns are copied into rollback_20261202 first.
-- The owner's health_settings row is left in place (it held no values before; its old columns are untouched).
create schema if not exists rollback_20261202;
revoke all on schema rollback_20261202 from public, anon, authenticated;
do $$ begin
  if to_regclass('rollback_20261202.health_settings_v2_columns') is null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'health_settings' and column_name = 'sessions_min') then
    create table rollback_20261202.health_settings_v2_columns as select id, user_id, sessions_min, sessions_goal, sessions_bonus, weight_goal_kg, updated_at from public.health_settings;
    alter table rollback_20261202.health_settings_v2_columns enable row level security;
  end if;
end $$;
alter table public.health_settings drop constraint if exists health_settings_sessions_range;
alter table public.health_settings drop column if exists sessions_min, drop column if exists sessions_goal, drop column if exists sessions_bonus,
  drop column if exists weight_goal_kg, drop column if exists updated_at;
