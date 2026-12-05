-- 20261220019000_v25_backup.sql
-- Planner V2.5. Run FIRST. Copies the tables this round touches into the private schema backup_20261220:
-- life_chapters, milestones, points_of_interest, location_visits. Nothing in public is changed. Safe to re-run.
-- Rollback: supabase/migrations/rollback/20261220019000_v25_backup.down.sql (keeps the backup).
create schema if not exists backup_20261220;
revoke all on schema backup_20261220 from public, anon, authenticated;
do $$
declare t text;
begin
  foreach t in array array['life_chapters', 'milestones', 'points_of_interest', 'location_visits'] loop
    if to_regclass('backup_20261220.' || t) is null then
      execute format('create table backup_20261220.%I as table public.%I', t, t);
      execute format('alter table backup_20261220.%I enable row level security', t);
    end if;
  end loop;
end $$;
select string_agg(t || ':' || (xpath('/row/n/text()', query_to_xml(format('select count(*) n from backup_20261220.%I', t), false, true, '')))[1]::text, ' ') as backup_rows
from unnest(array['life_chapters', 'milestones', 'points_of_interest', 'location_visits']) t;
