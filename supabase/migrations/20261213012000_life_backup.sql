-- 20261213012000_life_backup.sql
-- Time Life improvements. Run FIRST. Copies milestones and life_chapters into the private schema backup_20261213.
-- Nothing in public is changed. Safe to re-run: the first copy wins.
-- Rollback: supabase/migrations/rollback/20261213012000_life_backup.down.sql (keeps the backup).
create schema if not exists backup_20261213;
revoke all on schema backup_20261213 from public, anon, authenticated;
do $$
declare t text;
begin
  foreach t in array array['milestones', 'life_chapters'] loop
    if to_regclass('backup_20261213.' || t) is null then
      execute format('create table backup_20261213.%I as table public.%I', t, t);
      execute format('alter table backup_20261213.%I enable row level security', t);
    end if;
  end loop;
end $$;
select t as table_name,
       (xpath('/row/n/text()', query_to_xml(format('select count(*) n from public.%I', t), false, true, '')))[1]::text::int as live_rows,
       (xpath('/row/n/text()', query_to_xml(format('select count(*) n from backup_20261213.%I', t), false, true, '')))[1]::text::int as backup_rows
from unnest(array['milestones', 'life_chapters']) t;
