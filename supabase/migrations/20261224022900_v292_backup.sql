-- 20261224022900_v292_backup.sql
-- Planner V2.9.2. Run FIRST. Copies the tables this round touches into the private schema backup_20261224.
-- Nothing in public is changed. Safe to re-run (a table already copied is left as it is).
-- Rollback: supabase/migrations/rollback/20261224022900_v292_backup.down.sql (keeps the backup).
create schema if not exists backup_20261224;
revoke all on schema backup_20261224 from public, anon, authenticated;
do $$
declare t text;
begin
  foreach t in array array['life_chapters', 'milestones', 'milestone_people', 'goals', 'projects', 'actions', 'people', 'person_moments', 'body_notes', 'body_note_places_2d', 'location_names', 'day_summaries', 'planner_settings', 'pillars', 'sync_status', 'events', 'notes'] loop
    if to_regclass('public.' || t) is not null and to_regclass('backup_20261224.' || t) is null then
      execute format('create table backup_20261224.%I as table public.%I', t, t);
      execute format('alter table backup_20261224.%I enable row level security', t);
    end if;
  end loop;
end $$;
select string_agg(t || ':' || (xpath('/row/n/text()', query_to_xml(format('select count(*) n from backup_20261224.%I', t), false, true, '')))[1]::text, ' ') as backup_rows
from unnest(array['life_chapters', 'milestones', 'milestone_people', 'goals', 'projects', 'actions', 'people', 'person_moments', 'body_notes', 'body_note_places_2d', 'location_names', 'day_summaries', 'planner_settings', 'pillars', 'sync_status', 'events', 'notes']) t where to_regclass('backup_20261224.' || t) is not null;
