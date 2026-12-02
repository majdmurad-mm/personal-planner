-- Rollback of 20261202000200_body_notes.sql. Run AFTER rolling back 000600 (appointments and doc links point here).
-- health_flags and health_conditions were never changed, so they need nothing. Notes added since the migration
-- are kept: the table is moved into the private schema rollback_20261202 instead of being dropped.
create schema if not exists rollback_20261202;
revoke all on schema rollback_20261202 from public, anon, authenticated;
do $$ begin
  if to_regclass('public.body_notes') is not null and to_regclass('rollback_20261202.body_notes') is null then
    alter table public.body_notes set schema rollback_20261202;
  end if;
  -- the kept copy no longer points at the region list, so the list can be removed by the next rollback
  if to_regclass('rollback_20261202.body_notes') is not null then
    alter table rollback_20261202.body_notes drop constraint if exists body_notes_region_fk;
  end if;
end $$;
drop index if exists public.body_regions_id_layer;
