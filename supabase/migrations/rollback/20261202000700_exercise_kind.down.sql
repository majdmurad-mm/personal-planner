-- Rollback of 20261202000700_exercise_kind.sql. The two cardio rows are archived into rollback_20261202 and then
-- removed from the map (they did not exist before); the two added columns are removed.
create schema if not exists rollback_20261202;
revoke all on schema rollback_20261202 from public, anon, authenticated;
do $$ begin
  if to_regclass('rollback_20261202.exercise_muscle_map_cardio') is null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'exercise_muscle_map' and column_name = 'kind') then
    create table rollback_20261202.exercise_muscle_map_cardio as select * from public.exercise_muscle_map where kind = 'cardio';
    alter table rollback_20261202.exercise_muscle_map_cardio enable row level security;
  end if;
end $$;
delete from public.exercise_muscle_map m using rollback_20261202.exercise_muscle_map_cardio c where m.id = c.id;
alter table public.exercise_muscle_map drop constraint if exists exercise_muscle_map_kind_check;
alter table public.exercise_muscle_map drop column if exists kind, drop column if exists activity_type;
