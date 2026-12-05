-- 20261218017100_location.sql
-- Planner V2.3: location history and live tracking.
--   location_visits   stays (from the Google Timeline import, and stays kept from live pings before old raw points are pruned)
--   location_trips    trips between stays (import), with distance and mode
--   location_settings one row per owner: pause switch, retention, the phone's username and the HASH of its password
--   location_names    reverse-geocoding cache, so each spot (about 100 m) is looked up once
--   health_daily.stress_series   intraday stress readings pushed by upsert_health (stress_series option)
--   gps_pings index on (user_id, recorded_at) for day and range reads
-- Every table is owner-only with the same row-level security as gps_pings ("own rows only", auth.uid() = user_id).
-- Safe to re-run. Rollback: supabase/migrations/rollback/20261218017100_location.down.sql
-- No location values are written here.

create table if not exists public.location_visits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  start_time timestamptz not null,
  end_time timestamptz not null,
  lat double precision not null,
  lng double precision not null,
  semantic_type text,
  google_place_id text,
  probability double precision,
  source text not null default 'import',
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  constraint location_visits_order check (end_time >= start_time),
  constraint location_visits_once unique (user_id, start_time)
);
create index if not exists location_visits_user_time on public.location_visits (user_id, start_time);
alter table public.location_visits enable row level security;
drop policy if exists "own rows only" on public.location_visits;
create policy "own rows only" on public.location_visits for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create table if not exists public.location_trips (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  start_time timestamptz not null,
  end_time timestamptz not null,
  start_lat double precision, start_lng double precision,
  end_lat double precision, end_lng double precision,
  distance_m double precision,
  mode text,
  source text not null default 'import',
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  constraint location_trips_order check (end_time >= start_time),
  constraint location_trips_once unique (user_id, start_time)
);
create index if not exists location_trips_user_time on public.location_trips (user_id, start_time);
alter table public.location_trips enable row level security;
drop policy if exists "own rows only" on public.location_trips;
create policy "own rows only" on public.location_trips for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create table if not exists public.location_settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  paused boolean not null default false,
  retention_months int check (retention_months is null or retention_months between 1 and 240),   -- null = keep everything
  owntracks_user text unique check (owntracks_user is null or owntracks_user ~ '^[a-z0-9_-]{3,40}$'),
  owntracks_token_hash text,              -- sha-256 (hex) of the phone's password; the password itself is never stored
  owntracks_set_at timestamptz,
  last_ping_at timestamptz,
  last_pruned_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.location_settings enable row level security;
drop policy if exists "own rows only" on public.location_settings;
create policy "own rows only" on public.location_settings for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create table if not exists public.location_names (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  key text not null,                      -- lat,lng rounded to 3 decimals (about 100 m)
  lat double precision not null,
  lng double precision not null,
  name text,                              -- street or neighbourhood
  area text,                              -- neighbourhood or district
  city text,
  country text,
  country_code text,
  looked_up_at timestamptz not null default now(),
  primary key (user_id, key)
);
alter table public.location_names enable row level security;
drop policy if exists "own rows only" on public.location_names;
create policy "own rows only" on public.location_names for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create index if not exists gps_pings_user_time on public.gps_pings (user_id, recorded_at);

alter table public.health_daily add column if not exists stress_series jsonb;   -- [[hour 0-24, stress 0-100], ...], like body_battery_curve

grant select, insert, update, delete on public.location_visits, public.location_trips, public.location_settings, public.location_names to authenticated;
revoke all on public.location_visits, public.location_trips, public.location_settings, public.location_names from anon;

select (select count(*) from public.location_visits) as visits, (select count(*) from public.location_trips) as trips,
       (select count(*) from public.location_settings) as settings, (select count(*) from public.location_names) as names;
