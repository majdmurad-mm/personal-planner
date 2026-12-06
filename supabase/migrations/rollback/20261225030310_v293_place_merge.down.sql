-- Rollback of 20261225030310_v293_place_merge.sql. First keeps every merge in backup_20261225 (by id / key), then drops
-- the columns: merged places split again. A saved place archived by a merge stays archived (restore it by hand with
-- update public.points_of_interest set archived_at = null where id = '<id from v293_place_merge_poi>').
-- Undo the one-time data migration (20261225030320_v293_merge_old_flat.down.sql) first if it ran.
create schema if not exists backup_20261225;
revoke all on schema backup_20261225 from public, anon, authenticated;
create table if not exists backup_20261225.v293_place_merge_poi (id uuid not null, merged_from jsonb, merged_into uuid, archived_at timestamptz, saved_at timestamptz not null default now());
create table if not exists backup_20261225.v293_place_merge_names (user_id uuid not null, key text not null, merged_into uuid, merged_at timestamptz, saved_at timestamptz not null default now());
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'points_of_interest' and column_name = 'merged_from') then
    insert into backup_20261225.v293_place_merge_poi (id, merged_from, merged_into, archived_at)
      select id, merged_from, merged_into, archived_at from public.points_of_interest where merged_from is not null or merged_into is not null;
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'location_names' and column_name = 'merged_into') then
    insert into backup_20261225.v293_place_merge_names (user_id, key, merged_into, merged_at)
      select user_id, key, merged_into, merged_at from public.location_names where merged_into is not null;
  end if;
end $$;
alter table public.points_of_interest drop constraint if exists points_of_interest_merged_from_check;
alter table public.points_of_interest drop column if exists merged_from;
alter table public.points_of_interest drop column if exists merged_into;
alter table public.location_names drop column if exists merged_into;
alter table public.location_names drop column if exists merged_at;
select (select count(*) from backup_20261225.v293_place_merge_poi) as places_kept, (select count(*) from backup_20261225.v293_place_merge_names) as cells_kept;
