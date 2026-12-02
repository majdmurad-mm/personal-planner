-- 20261202000300_measurements.sql
-- Planner V2 step 1 (Health): one table for body measurements over time (weight, waist, blood pressure, ...).
-- body_metrics and bp_readings are COPIED in and stay as they are. tracker_entries is not
-- touched: those are habits, not measurements. Resting heart rate is NOT copied from health_daily (Garmin
-- keeps it there); the chart reads it from health_daily, and a hand-taken reading can still be logged here.
-- Safe to re-run (legacy ids + one reading per metric and moment).
-- Rollback: supabase/migrations/rollback/20261202000300_measurements.down.sql

create table if not exists public.measurements (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id),
  date        date not null,                       -- the day in Europe/Berlin
  measured_at timestamptz not null,                -- the moment; a reading with only a date gets 08:00 Berlin
  metric      text not null check (metric in ('weight', 'waist', 'blood_pressure', 'resting_hr', 'body_fat')),
  value       numeric not null,                    -- blood_pressure: systolic
  value2      numeric,                             -- blood_pressure: diastolic (required for it, empty otherwise)
  pulse       int check (pulse is null or pulse between 25 and 230),
  unit        text not null,                       -- kg, cm, mmHg, bpm, %
  source      text not null default 'manual' check (source in ('manual', 'claude', 'voice', 'garmin', 'import')),
  note        text,
  legacy_table text,
  legacy_id    uuid,
  archived_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint measurements_bp check ((metric = 'blood_pressure') = (value2 is not null))
);
create unique index if not exists measurements_one_reading on public.measurements (user_id, metric, measured_at);
create unique index if not exists measurements_legacy on public.measurements (legacy_table, legacy_id) where legacy_id is not null;

alter table public.measurements enable row level security;
drop policy if exists "own rows only" on public.measurements;
create policy "own rows only" on public.measurements for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

do $$ begin
  if to_regprocedure('public.log_activity()') is not null then
    drop trigger if exists log_activity on public.measurements;
    create trigger log_activity after insert or update or delete on public.measurements for each row execute function public.log_activity();
  end if;
end $$;

-- body_metrics → measurements (known metric names only; anything else stays in body_metrics and is listed by the check)
insert into public.measurements (user_id, date, measured_at, metric, value, unit, source, legacy_table, legacy_id, archived_at, created_at, updated_at)
select b.user_id, b.date, (b.date + time '08:00') at time zone 'Europe/Berlin',
       m.metric, b.value, m.unit, case when b.source in ('manual', 'claude', 'voice', 'garmin') then b.source else 'import' end,
       'body_metrics', b.id, b.archived_at, b.created_at, b.updated_at
from public.body_metrics b
join (values ('weight_kg', 'weight', 'kg'), ('weight', 'weight', 'kg'), ('waist_cm', 'waist', 'cm'), ('waist', 'waist', 'cm'),
             ('body_fat_pct', 'body_fat', '%'), ('body_fat', 'body_fat', '%'), ('resting_hr', 'resting_hr', 'bpm')) m(old, metric, unit) on m.old = b.metric
on conflict do nothing;

-- bp_readings → measurements
insert into public.measurements (user_id, date, measured_at, metric, value, value2, pulse, unit, source, note, legacy_table, legacy_id, archived_at, created_at, updated_at)
select b.user_id, b.date, b.measured_at, 'blood_pressure', b.systolic, b.diastolic, b.pulse, 'mmHg',
       case when b.source in ('manual', 'claude', 'voice', 'garmin') then b.source else 'import' end, b.note,
       'bp_readings', b.id, b.archived_at, b.created_at, b.updated_at
from public.bp_readings b
on conflict do nothing;

-- check (counts only)
select (select count(*) from public.body_metrics) as body_metrics,
       (select count(*) from public.bp_readings) as bp_readings,
       (select count(*) from public.measurements where legacy_table = 'body_metrics') as from_body_metrics,
       (select count(*) from public.measurements where legacy_table = 'bp_readings') as from_bp_readings,
       (select count(*) from public.body_metrics b where not exists (select 1 from public.measurements m where m.legacy_table = 'body_metrics' and m.legacy_id = b.id)) as body_metrics_not_copied;
