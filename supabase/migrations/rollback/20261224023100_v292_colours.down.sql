-- Rollback of 20261224023100_v292_colours.sql. Drops the new columns and checks (life_chapters.colour itself is older
-- and stays). The values are in backup_20261224 (20261224022900_v292_backup.sql) only as they were before this round;
-- copy them out first if the colours set since should be kept.
-- keep what was set since go-live before the columns go (archive, never delete)
create schema if not exists backup_20261224;
create table if not exists backup_20261224.v292_colours_undo as
  select 'life_chapters'::text as tbl, id::text as id, subtype, colour from public.life_chapters where subtype is not null or colour is not null
  union all select 'milestones', id::text, null, colour from public.milestones where colour is not null;
alter table backup_20261224.v292_colours_undo enable row level security;
create table if not exists backup_20261224.v292_row_tints_undo as select * from public.planner_settings where life_row_tints <> '{}'::jsonb;
alter table backup_20261224.v292_row_tints_undo enable row level security;
alter table public.life_chapters drop constraint if exists life_chapters_subtype_check;
alter table public.life_chapters drop constraint if exists life_chapters_colour_check;
alter table public.life_chapters drop column if exists subtype;
alter table public.milestones drop constraint if exists milestones_colour_check;
alter table public.milestones drop column if exists colour;
alter table public.planner_settings drop column if exists life_row_tints;
