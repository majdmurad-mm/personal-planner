-- Rollback of 20261206005200_body_notes_3d.sql.
-- Nothing is deleted. Notes that only live on the 3D body (no 2D region) get the "whole body" region so the old
-- "region not null" rule can come back; their part and point are copied to rollback_20261206.body_notes_3d first,
-- then the three columns are dropped.
create schema if not exists rollback_20261206;
revoke all on schema rollback_20261206 from public, anon, authenticated;
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'body_notes' and column_name = 'part') then
    if to_regclass('rollback_20261206.body_notes_3d') is null then
      execute 'create table rollback_20261206.body_notes_3d as select id, region, layer, part, part_name, point from public.body_notes where part is not null';
      execute 'alter table rollback_20261206.body_notes_3d enable row level security';
    end if;
    update public.body_notes set layer = 'any', region = 'any.whole_body' where region is null;
  end if;
end $$;
alter table public.body_notes drop constraint if exists body_notes_point_xyz;
alter table public.body_notes drop constraint if exists body_notes_has_place;
alter table public.body_notes drop constraint if exists body_notes_part_len;
drop index if exists public.body_notes_user_part;
alter table public.body_notes alter column region set not null;
alter table public.body_notes drop column if exists point;
alter table public.body_notes drop column if exists part_name;
alter table public.body_notes drop column if exists part;
