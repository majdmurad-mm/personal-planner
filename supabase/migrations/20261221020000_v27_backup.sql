-- 20261221020000_v27_backup.sql
-- Planner V2.7. Run FIRST. Copies the tables this round touches into the private schema backup_20261221:
-- milestones, life_chapters, location_names, points_of_interest. Nothing in public is changed. Safe to re-run.
-- Rollback: supabase/migrations/rollback/20261221020000_v27_backup.down.sql (keeps the backup).
create schema if not exists backup_20261221;
revoke all on schema backup_20261221 from public, anon, authenticated;
do $$
declare t text;
begin
  foreach t in array array['milestones', 'life_chapters', 'location_names', 'points_of_interest'] loop
    if to_regclass('backup_20261221.' || t) is null then
      execute format('create table backup_20261221.%I as table public.%I', t, t);
      execute format('alter table backup_20261221.%I enable row level security', t);
    end if;
  end loop;
end $$;
select string_agg(t || ':' || (xpath('/row/n/text()', query_to_xml(format('select count(*) n from backup_20261221.%I', t), false, true, '')))[1]::text, ' ') as backup_rows
from unnest(array['milestones', 'life_chapters', 'location_names', 'points_of_interest']) t;
