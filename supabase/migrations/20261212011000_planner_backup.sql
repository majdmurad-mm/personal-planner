-- 20261212011000_planner_backup.sql
-- Planner pillar. Run FIRST. Copies pillars, goals, projects, actions, events and journal into the private schema
-- backup_20261212. Nothing in public is changed. Safe to re-run: the first copy wins.
-- Rollback: supabase/migrations/rollback/20261212011000_planner_backup.down.sql (keeps the backup).
create schema if not exists backup_20261212;
revoke all on schema backup_20261212 from public, anon, authenticated;
do $$
declare t text;
begin
  foreach t in array array['pillars', 'goals', 'projects', 'actions', 'events', 'journal'] loop
    if to_regclass('backup_20261212.' || t) is null then
      execute format('create table backup_20261212.%I as table public.%I', t, t);
      execute format('alter table backup_20261212.%I enable row level security', t);
    end if;
  end loop;
end $$;
select t as table_name,
       (xpath('/row/n/text()', query_to_xml(format('select count(*) n from public.%I', t), false, true, '')))[1]::text::int as live_rows,
       (xpath('/row/n/text()', query_to_xml(format('select count(*) n from backup_20261212.%I', t), false, true, '')))[1]::text::int as backup_rows
from unnest(array['pillars', 'goals', 'projects', 'actions', 'events', 'journal']) t;
