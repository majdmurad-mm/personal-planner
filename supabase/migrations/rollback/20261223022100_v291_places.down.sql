-- Rollback of 20261223022100_v291_places.sql: the two columns are copied to backup_20261223 first, then dropped.
create schema if not exists backup_20261223;
create table if not exists backup_20261223.location_names_v291_cols as select user_id, key, osm_class, transit from public.location_names;
alter table public.location_names drop column if exists osm_class;
alter table public.location_names drop column if exists transit;
