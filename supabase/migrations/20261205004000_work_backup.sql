-- 20261205004000_work_backup.sql
-- Planner V2 step 4 (Work). Run FIRST, before the other Work migrations.
-- Copies the tables the Work step changes, as they are now, into the private schema backup_20261205.
-- Nothing in public is changed. Safe to re-run: the first copy wins.
-- Rollback: supabase/migrations/rollback/20261205004000_work_backup.down.sql (keeps the backup).

create schema if not exists backup_20261205;
revoke all on schema backup_20261205 from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['pillars', 'goals', 'projects', 'actions', 'events', 'journal', 'milestones', 'fin_transactions'] loop
    if to_regclass('public.' || t) is not null and to_regclass('backup_20261205.' || t) is null then
      execute format('create table backup_20261205.%I as table public.%I', t, t);
    end if;
    if to_regclass('backup_20261205.' || t) is not null then
      execute format('alter table backup_20261205.%I enable row level security', t);   -- no policy: only the owner role can read
    end if;
  end loop;
end $$;

-- check: rows per table, live next to backup (counts only)
select t as table_name,
       (xpath('/row/n/text()', query_to_xml(format('select count(*) n from public.%I', t), false, true, '')))[1]::text::int as live_rows,
       (xpath('/row/n/text()', query_to_xml(format('select count(*) n from backup_20261205.%I', t), false, true, '')))[1]::text::int as backup_rows
from unnest(array['pillars', 'goals', 'projects', 'actions', 'events', 'journal', 'milestones', 'fin_transactions']) t
where to_regclass('backup_20261205.' || t) is not null;
