-- 20261215014000_followup_backup.sql
-- Follow-up (Admin rename, pillar backfill, habit purge). Run FIRST. Copies every table these migrations touch into
-- the private schema backup_20261215. Nothing in public is changed. Safe to re-run: the first copy wins.
-- The habit purge's rollback restores from here (plus the dated file export in backups/, outside version control).
-- Rollback: supabase/migrations/rollback/20261215014000_followup_backup.down.sql (keeps the backup).
create schema if not exists backup_20261215;
revoke all on schema backup_20261215 from public, anon, authenticated;
do $$
declare t text;
begin
  foreach t in array array['pillars', 'goals', 'projects', 'actions', 'events', 'journal', 'habits', 'day_summaries', 'tracker_variables', 'tracker_entries'] loop
    if to_regclass('backup_20261215.' || t) is null then
      execute format('create table backup_20261215.%I as table public.%I', t, t);
      execute format('alter table backup_20261215.%I enable row level security', t);
    end if;
  end loop;
end $$;
select t as table_name,
       (xpath('/row/n/text()', query_to_xml(format('select count(*) n from public.%I', t), false, true, '')))[1]::text::int as live_rows,
       (xpath('/row/n/text()', query_to_xml(format('select count(*) n from backup_20261215.%I', t), false, true, '')))[1]::text::int as backup_rows
from unnest(array['pillars', 'goals', 'projects', 'actions', 'events', 'journal', 'habits', 'day_summaries', 'tracker_variables', 'tracker_entries']) t;
