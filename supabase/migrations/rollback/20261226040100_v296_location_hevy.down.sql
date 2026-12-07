-- Rollback of 20261226040100_v296_location_hevy.sql.
-- Puts the moved duplicate fixes back, drops the unique index and the new columns' use (the columns are kept: dropping
-- them would lose the arrival times), restores the old service list and the V2.4 get_day_bundle, and stops the cron job.
drop index if exists public.gps_pings_owntracks_once;
insert into public.gps_pings select d.* from backup_20261226.gps_pings_duplicates d where not exists (select 1 from public.gps_pings g where g.id = d.id);
update public.location_visits set source = 'owntracks-kept' where source = 'live';
alter table public.sync_status drop constraint if exists sync_status_service_check;
alter table public.sync_status add constraint sync_status_service_check check (service in ('garmin', 'spotify', 'timeline', 'hevy'));   -- 'hevy' kept: its row may exist
do $$ begin if exists (select 1 from cron.job where jobname = 'hevy-sync') then perform cron.unschedule('hevy-sync'); end if; end $$;
-- get_day_bundle: re-run the function part of supabase/migrations/20261219018100_v24_day.sql (it ignores the new columns).
select 'rolled back (re-run the get_day_bundle part of 20261219018100_v24_day.sql)' as note;
