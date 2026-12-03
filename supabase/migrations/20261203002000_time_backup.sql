-- 20261203002000_time_backup.sql
-- Planner V2 step 3 (Time). Run FIRST, before the other Time migrations.
-- Copies the planning tables, as they are now, into the private schema backup_20261203.
-- Nothing in public is changed. Safe to re-run: the first copy wins.
-- Rollback: supabase/migrations/rollback/20261203002000_time_backup.down.sql (keeps the backup).

create schema if not exists backup_20261203;
revoke all on schema backup_20261203 from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['actions', 'events', 'habits', 'goals', 'projects', 'planner_settings', 'health_milestones', 'tracker_variables', 'tracker_entries', 'journal', 'day_summaries'] loop
    if to_regclass('public.' || t) is not null and to_regclass('backup_20261203.' || t) is null then
      execute format('create table backup_20261203.%I as table public.%I', t, t);
    end if;
    if to_regclass('backup_20261203.' || t) is not null then
      execute format('alter table backup_20261203.%I enable row level security', t);   -- no policy: only the owner role can read
    end if;
  end loop;
end $$;

-- check: rows per table, live next to backup (counts only)
select t as table_name,
       (xpath('/row/n/text()', query_to_xml(format('select count(*) n from public.%I', t), false, true, '')))[1]::text::int as live_rows,
       (xpath('/row/n/text()', query_to_xml(format('select count(*) n from backup_20261203.%I', t), false, true, '')))[1]::text::int as backup_rows
from unnest(array['actions', 'events', 'habits', 'goals', 'projects', 'planner_settings', 'health_milestones', 'tracker_variables', 'tracker_entries', 'journal', 'day_summaries']) t
where to_regclass('backup_20261203.' || t) is not null;
