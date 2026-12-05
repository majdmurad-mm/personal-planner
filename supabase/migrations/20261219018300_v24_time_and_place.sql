-- 20261219018300_v24_time_and_place.sql
-- Planner V2.4: the Time pillar is shown as "Time and Place". The key stays 'time' (old links and rows keep working).
-- Rollback: supabase/migrations/rollback/20261219018300_v24_time_and_place.down.sql
update public.pillars set name = 'Time and Place' where key = 'time' and name <> 'Time and Place';
select key, name from public.pillars where key = 'time';
