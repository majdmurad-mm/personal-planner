-- Rollback of 20261219018100_v24_day.sql. Saves what the new columns hold into backup_20261219 first, then removes them.
-- A change-history row becomes an ordinary moment again; archived bullets and cards are kept in the backup table.
create schema if not exists backup_20261219;
drop table if exists backup_20261219.v24_moment_kinds, backup_20261219.v24_archived_entries, backup_20261219.v24_place_likes;
create table backup_20261219.v24_moment_kinds as select id, kind from public.person_moments where kind <> 'moment';
create table backup_20261219.v24_archived_entries as select id, archived_bullets, archived_cards from public.day_summaries where archived_bullets <> '[]'::jsonb or archived_cards <> '[]'::jsonb;
create table backup_20261219.v24_place_likes as select id, liked, status, category, rating, source from public.points_of_interest where liked or status is not null or category is not null or rating is not null or source is not null;
alter table backup_20261219.v24_moment_kinds enable row level security;
alter table backup_20261219.v24_archived_entries enable row level security;
alter table backup_20261219.v24_place_likes enable row level security;
drop function if exists public.get_day_bundle(date, date);
alter table public.person_moments drop constraint if exists person_moments_kind_check;
alter table public.person_moments drop column if exists kind;
alter table public.day_summaries drop column if exists archived_bullets;
alter table public.day_summaries drop column if exists archived_cards;
alter table public.points_of_interest drop constraint if exists poi_status_check, drop constraint if exists poi_rating_check, drop constraint if exists poi_category_check;
alter table public.points_of_interest drop column if exists liked, drop column if exists status, drop column if exists category, drop column if exists rating, drop column if exists source;
