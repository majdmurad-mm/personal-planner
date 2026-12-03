-- 20261209008000_work_map_backup.sql
-- Work redesign (mind map). Run FIRST. Copies goals, projects and actions as they are now into the private schema
-- backup_20261209. Nothing in public is changed. Safe to re-run: the first copy wins.
-- Rollback: supabase/migrations/rollback/20261209008000_work_map_backup.down.sql (keeps the backup).
create schema if not exists backup_20261209;
revoke all on schema backup_20261209 from public, anon, authenticated;
do $$
declare t text;
begin
  foreach t in array array['goals', 'projects', 'actions'] loop
    if to_regclass('backup_20261209.' || t) is null then
      execute format('create table backup_20261209.%I as table public.%I', t, t);
      execute format('alter table backup_20261209.%I enable row level security', t);   -- no policy: only the owner role can read
    end if;
  end loop;
end $$;
-- check (counts only)
select t as table_name,
       (xpath('/row/n/text()', query_to_xml(format('select count(*) n from public.%I', t), false, true, '')))[1]::text::int as live_rows,
       (xpath('/row/n/text()', query_to_xml(format('select count(*) n from backup_20261209.%I', t), false, true, '')))[1]::text::int as backup_rows
from unnest(array['goals', 'projects', 'actions']) t;
