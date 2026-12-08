-- 20261228060100_v298_waiting_mail_ocr.sql
-- Planner V2.9.8. Run after 20261228060000_v298_backup.sql. Safe to re-run.
-- 1. Mail status from the last successful read (search, fetch or sync), not from an old failure.
-- 2. Tasks waiting on someone: who and since when; after how many days they count (Settings, default 7).
-- 3. The hourly Hevy job is switched off (its code stays; the owner will not add the key). The Garmin job is switched
--    off in .github/workflows/garmin-sync.yml.
-- Rollback: supabase/migrations/rollback/20261228060100_v298_waiting_mail_ocr.down.sql

-- 1. mail
alter table public.comm_accounts add column if not exists last_ok_at timestamptz;
alter table public.comm_accounts add column if not exists last_ok_via text;
alter table public.comm_accounts add column if not exists last_failed_at timestamptz;
alter table public.comm_accounts add column if not exists last_failed_via text;
comment on column public.comm_accounts.last_ok_at is 'V2.9.8: the last successful read of this account (search, fetch, attachment or sync)';
comment on column public.comm_accounts.last_failed_at is 'V2.9.8: the last read the server refused; a warning shows only while this is newer than last_ok_at';
-- the old state as dates: an account that synced has its last good read; a failing one keeps its failure (dated by its
-- last sync, the only date kept). The next real read (or the hourly retry) decides from now on.
update public.comm_accounts set last_ok_at = last_sync_at where last_ok_at is null and last_sync_at is not null and status not in ('reconnect', 'error');
update public.comm_accounts set last_failed_at = coalesce(last_sync_at, now()), last_failed_via = 'sync'
  where last_failed_at is null and status in ('reconnect', 'error');

-- 2. waiting
alter table public.actions add column if not exists waiting_on text;
alter table public.actions add column if not exists waiting_since date;
comment on column public.actions.waiting_on is 'V2.9.8: who a waiting task waits on (a person or company)';
comment on column public.actions.waiting_since is 'V2.9.8: since when it waits; empty = when its status became waiting';
alter table public.planner_settings add column if not exists waiting_days integer not null default 7;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'planner_settings_waiting_days_check') then
    alter table public.planner_settings add constraint planner_settings_waiting_days_check check (waiting_days between 1 and 60);
  end if;
end $$;

-- 3. the Hevy job off (kept in backup_20261228.cron_job to switch it back on)
do $$ begin
  if exists (select 1 from cron.job where jobname = 'hevy-sync') then perform cron.unschedule('hevy-sync'); end if;
end $$;

select (select count(*) from cron.job where jobname = 'hevy-sync') as hevy_jobs_left,
       (select count(*) from public.comm_accounts where last_failed_at is not null) as mail_failures_dated,
       (select count(*) from public.actions where status = 'waiting' and not done and archived_at is null) as waiting_tasks;
