-- 20261222021300_v28_dupes.sql
-- Planner V2.8: location rows the older JSON import could have doubled. gps_pings has no archived_at, so an extra copy
-- (same owner, same time, same position to 5 decimals; the first one is kept) is MOVED to backup_20261222.gps_pings_duplicates,
-- not destroyed. location_visits and location_trips had no doubles on 6 Dec 2026 (unique start times); nothing to do there.
-- Safe to re-run. Rollback: supabase/migrations/rollback/20261222021300_v28_dupes.down.sql (puts the moved rows back).
create table if not exists backup_20261222.gps_pings_duplicates as table public.gps_pings with no data;
alter table backup_20261222.gps_pings_duplicates enable row level security;
with ranked as (
  select id, row_number() over (partition by user_id, recorded_at, round(lat::numeric, 5), round(lng::numeric, 5) order by id) as rn
  from public.gps_pings
), extra as (select id from ranked where rn > 1),
moved as (insert into backup_20261222.gps_pings_duplicates select g.* from public.gps_pings g join extra e on e.id = g.id returning id)
delete from public.gps_pings g using moved m where g.id = m.id;
select (select count(*) from backup_20261222.gps_pings_duplicates) as moved_total;
