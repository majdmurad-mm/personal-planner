-- Rollback of 20261222021100_v28_sync.sql. The new health columns are copied to backup_20261222 first, then dropped.
-- sync_status, sync_keys and integration_secrets are renamed (kept), not dropped.
create table if not exists backup_20261222.health_daily_v28_cols as
  select id, heart_rate_series, hrv_readings, hrv_weekly_avg from public.health_daily
  where heart_rate_series is not null or hrv_readings is not null or hrv_weekly_avg is not null;
alter table public.health_daily drop column if exists heart_rate_series;
alter table public.health_daily drop column if exists hrv_readings;
alter table public.health_daily drop column if exists hrv_weekly_avg;
alter table if exists public.sync_status set schema backup_20261222;
alter table if exists public.sync_keys set schema backup_20261222;
alter table if exists public.integration_secrets set schema backup_20261222;
