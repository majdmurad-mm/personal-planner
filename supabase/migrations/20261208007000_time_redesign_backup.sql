-- 20261208007000_time_redesign_backup.sql
-- Time redesign step 1. Run FIRST. Copies planner_settings as it is now into the private schema backup_20261208.
-- Nothing in public is changed. Safe to re-run: the first copy wins.
-- Rollback: supabase/migrations/rollback/20261208007000_time_redesign_backup.down.sql (keeps the backup).
create schema if not exists backup_20261208;
revoke all on schema backup_20261208 from public, anon, authenticated;
do $$ begin
  if to_regclass('backup_20261208.planner_settings') is null then
    create table backup_20261208.planner_settings as table public.planner_settings;
    alter table backup_20261208.planner_settings enable row level security;   -- no policy: only the owner role can read
  end if;
end $$;
-- check (counts only)
select (select count(*) from public.planner_settings) as live_rows, (select count(*) from backup_20261208.planner_settings) as backup_rows;
