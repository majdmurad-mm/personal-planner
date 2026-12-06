-- 20261222021100_v28_sync.sql
-- Planner V2.8: the nightly Garmin sync, its status, and the through-the-day detail.
--   health_daily.heart_rate_series  [[hour 0-24, bpm], ...] every 5 minutes (Garmin's intraday heart rate, downsampled)
--   health_daily.hrv_readings       [[hour 0-24, ms], ...] the overnight HRV readings, when Garmin gives them
--   health_daily.hrv_weekly_avg     Garmin's 7-day HRV average (ms)
--   sync_status        one row per owner and service (garmin, spotify, timeline): last ok, last failure, a plain reason,
--                      how many failures in a row, counts of what came in. No health values, no tokens.
--   sync_keys          the HASH (sha-256, hex) of a sync key made in Settings. The key itself is shown once and kept by
--                      the owner as a GitHub secret; with it the health-ingest function can write health data for this
--                      owner and nothing else.
--   integration_secrets  tokens the sync jobs must keep and refresh (Garmin session, Spotify refresh token). Row-level
--                      security is on with NO policy, and anon/authenticated have no grant: only the edge functions
--                      (service role) can read or write them. The page never sees them.
-- Hand-set values live in their own columns (bed_time_corrected, wake_time_corrected, sleep_minutes_corrected) and the
-- sync never writes those, so a correction always wins.
-- Safe to re-run. Rollback: supabase/migrations/rollback/20261222021100_v28_sync.down.sql
alter table public.health_daily add column if not exists heart_rate_series jsonb;
alter table public.health_daily add column if not exists hrv_readings jsonb;
alter table public.health_daily add column if not exists hrv_weekly_avg int check (hrv_weekly_avg is null or hrv_weekly_avg between 1 and 300);

create table if not exists public.sync_status (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  service text not null check (service in ('garmin', 'spotify', 'timeline')),
  last_ok_at timestamptz,
  last_attempt_at timestamptz,
  last_failed_at timestamptz,
  last_failed_for date,                 -- the day the failed run was for
  reason_code text check (reason_code is null or reason_code in ('login_expired', 'changed', 'unreachable', 'refused', 'not_connected', 'other')),
  reason text,                          -- the plain sentence shown on the pages
  fail_streak int not null default 0,
  last_days int,                        -- how many days (or plays) the last good run brought in
  detail jsonb not null default '{}'::jsonb,   -- counts and dates only
  meta jsonb not null default '{}'::jsonb,     -- settings the page may edit (e.g. the Spotify app's client id, which is public)
  updated_at timestamptz not null default now(),
  primary key (user_id, service)
);
alter table public.sync_status enable row level security;
drop policy if exists "own rows only" on public.sync_status;
create policy "own rows only" on public.sync_status for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create table if not exists public.sync_keys (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  service text not null check (service in ('garmin')),
  key_hash text not null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  primary key (user_id, service)
);
create unique index if not exists sync_keys_hash on public.sync_keys (key_hash);
alter table public.sync_keys enable row level security;
drop policy if exists "own rows only" on public.sync_keys;
create policy "own rows only" on public.sync_keys for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create table if not exists public.integration_secrets (
  user_id uuid not null references auth.users (id) on delete cascade,
  service text not null check (service in ('garmin', 'spotify')),
  secret text,
  updated_at timestamptz not null default now(),
  primary key (user_id, service)
);
alter table public.integration_secrets enable row level security;   -- no policy on purpose: service role only

grant select, insert, update, delete on public.sync_status, public.sync_keys to authenticated;
revoke all on public.sync_status, public.sync_keys from anon;
revoke all on public.integration_secrets from anon, authenticated;

select (select count(*) from public.sync_status) as statuses, (select count(*) from public.sync_keys) as keys,
       (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'health_daily'
          and column_name in ('heart_rate_series', 'hrv_readings', 'hrv_weekly_avg')) as new_health_columns;
