-- 20261202000500_health_targets.sql
-- Planner V2 step 1 (Health): targets live in health_settings (one row per user) instead of a new
-- health_targets table. It already has calorie_target, protein_min/protein_max, bedtime_target and
-- strength_target_per_week; this adds the training range, a weight goal and updated_at, then creates the
-- owner's row with the defaults below. The owner sets the real numbers on the page or through Claude; no target
-- value is written in this file except the session range the brief fixes (2 minimum, 3 goal, 4 bonus).
-- Safe to re-run.
-- Rollback: supabase/migrations/rollback/20261202000500_health_targets.down.sql

alter table public.health_settings add column if not exists sessions_min   int not null default 2;
alter table public.health_settings add column if not exists sessions_goal  int not null default 3;
alter table public.health_settings add column if not exists sessions_bonus int not null default 4;
alter table public.health_settings add column if not exists weight_goal_kg numeric;
alter table public.health_settings add column if not exists updated_at timestamptz not null default now();
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'health_settings_sessions_range') then
    alter table public.health_settings add constraint health_settings_sessions_range
      check (sessions_min between 0 and 14 and sessions_goal >= sessions_min and sessions_bonus >= sessions_goal);
  end if;
end $$;

-- the owner's row (the planner has one user: the one who owns the health data)
insert into public.health_settings (user_id)
select distinct user_id from public.health_daily
where not exists (select 1 from public.health_settings s where s.user_id = health_daily.user_id)
on conflict (user_id) do nothing;

-- check
select count(*) as settings_rows, count(*) filter (where calorie_target is not null) as with_calorie_target,
       count(*) filter (where bedtime_target is not null) as with_bedtime_target, count(*) filter (where weight_goal_kg is not null) as with_weight_goal
from public.health_settings;
