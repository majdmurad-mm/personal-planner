-- 20261202000700_exercise_kind.sql
-- Planner V2 step 1 (Health): cardio in the Hevy muscle map.
-- Cardio exercises from Hevy get a muscle map row of kind 'cardio' with an activity type (a general list of
-- common cardio exercise names below): Training counts them as activities
-- (sessions and minutes) and the muscle-load layer skips them. Walks come from Garmin and need no row here.
-- Existing rows become kind 'strength' (unchanged otherwise).
-- Safe to re-run.
-- Rollback: supabase/migrations/rollback/20261202000700_exercise_kind.down.sql

alter table public.exercise_muscle_map add column if not exists kind text not null default 'strength';
alter table public.exercise_muscle_map add column if not exists activity_type text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'exercise_muscle_map_kind_check') then
    alter table public.exercise_muscle_map add constraint exercise_muscle_map_kind_check
      check (kind in ('strength', 'cardio') and (kind = 'strength' or activity_type in ('row', 'swim', 'walk', 'run', 'bike', 'other')));
  end if;
end $$;

-- one cardio row per user who has these exercises in Hevy; primary_muscle 'none' (load is not counted for cardio)
insert into public.exercise_muscle_map (user_id, exercise_key, exercise, primary_muscle, secondary_muscles, kind, activity_type)
select distinct s.user_id, lower(trim(s.exercise)), min(s.exercise) over (partition by s.user_id, lower(trim(s.exercise))), 'none', '{}'::text[], 'cardio', c.activity_type
from public.workout_sets s
join (values ('rowing machine', 'row'), ('rowing', 'row'), ('swimming', 'swim'), ('running', 'run'), ('treadmill', 'run'), ('cycling', 'bike'),
             ('stationary bike', 'bike'), ('spinning', 'bike'), ('walking', 'walk'), ('elliptical trainer', 'other'), ('stair machine', 'other'), ('jump rope', 'other')) c(key, activity_type) on c.key = lower(trim(s.exercise))
on conflict (user_id, exercise_key) do nothing;

-- check: exercises in the Hevy history still without a row (should be 0)
select count(distinct lower(trim(s.exercise))) as unmapped_exercises
from public.workout_sets s
where s.superseded_at is null and not exists (select 1 from public.exercise_muscle_map m where m.user_id = s.user_id and m.exercise_key = lower(trim(s.exercise)));
