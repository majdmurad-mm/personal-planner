-- Rollback of 20261210009100_people_connection.sql. The new columns' values and the band history are copied into
-- rollback_20261210 first, then the constraints, columns and the history table's access are removed. The history
-- table itself is renamed into the rollback schema (archive, never delete).
create schema if not exists rollback_20261210;
revoke all on schema rollback_20261210 from public, anon, authenticated;
do $$ begin
  if to_regclass('rollback_20261210.people_connection') is null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'people' and column_name = 'band') then
    create table rollback_20261210.people_connection as
      select id, photo_path, connection_score, connection_parts, score_on, band, band_since, band_pin, band_pinned_at from public.people;
    alter table rollback_20261210.people_connection enable row level security;
  end if;
  if to_regclass('public.person_band_history') is not null and to_regclass('rollback_20261210.person_band_history') is null then
    drop policy if exists "own band history" on public.person_band_history;
    alter table public.person_band_history set schema rollback_20261210;
  end if;
end $$;
alter table public.people drop constraint if exists people_band_check, drop constraint if exists people_band_pin_check, drop constraint if exists people_connection_score_check;
alter table public.people drop column if exists photo_path, drop column if exists connection_score, drop column if exists connection_parts,
  drop column if exists score_on, drop column if exists band, drop column if exists band_since, drop column if exists band_pin, drop column if exists band_pinned_at;
