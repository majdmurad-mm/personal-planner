-- Rollback of 20261218017100_location.sql. Saves the four new tables and the stress series into backup_20261218
-- first (so nothing imported is lost), then drops them. gps_pings keeps its rows; to also remove the imported and
-- phone points, run the commented line at the end.
create schema if not exists backup_20261218;
drop table if exists backup_20261218.location_visits_rolled_back, backup_20261218.location_trips_rolled_back,
  backup_20261218.location_settings_rolled_back, backup_20261218.location_names_rolled_back, backup_20261218.stress_series_rolled_back;
do $$ begin
  if to_regclass('public.location_visits') is not null then create table backup_20261218.location_visits_rolled_back as table public.location_visits; end if;
  if to_regclass('public.location_trips') is not null then create table backup_20261218.location_trips_rolled_back as table public.location_trips; end if;
  if to_regclass('public.location_settings') is not null then create table backup_20261218.location_settings_rolled_back as table public.location_settings; end if;
  if to_regclass('public.location_names') is not null then create table backup_20261218.location_names_rolled_back as table public.location_names; end if;
end $$;
create table backup_20261218.stress_series_rolled_back as select id, stress_series from public.health_daily where stress_series is not null;
do $$ declare t text; begin
  foreach t in array array['location_visits_rolled_back', 'location_trips_rolled_back', 'location_settings_rolled_back', 'location_names_rolled_back', 'stress_series_rolled_back'] loop
    if to_regclass('backup_20261218.' || t) is not null then execute format('alter table backup_20261218.%I enable row level security', t); end if;
  end loop;
end $$;
drop table if exists public.location_visits, public.location_trips, public.location_settings, public.location_names;
drop index if exists public.gps_pings_user_time;
alter table public.health_daily drop column if exists stress_series;
-- delete from public.gps_pings where source in ('import', 'owntracks');   -- only if the points should go too
