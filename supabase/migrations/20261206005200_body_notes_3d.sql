-- 20261206005200_body_notes_3d.sql
-- 3D body step 4: a body note can pin to a part of the 3D body and a point on it.
--   part       the 3D part's name in the models (Z-Anatomy object name, e.g. "Patella.l"); see anatomy/v1/parts.json
--   part_name  its clear name ("Patella, left"), kept with the note so lists read well without the models
--   point      where on the part: x, y, z in the models' own space (metres, y up), or null for the whole part
-- region (the 2D figure's place) may now be empty for a note that only lives on the 3D body; a note needs a
-- region or a part. Existing notes are not changed: their 2D region stays, and step 5 maps them to parts.
-- Needs: 20261202000200_body_notes.sql. Safe to re-run.
-- Rollback: supabase/migrations/rollback/20261206005200_body_notes_3d.down.sql

alter table public.body_notes add column if not exists part text;
alter table public.body_notes add column if not exists part_name text;
alter table public.body_notes add column if not exists point real[];
alter table public.body_notes alter column region drop not null;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'body_notes_point_xyz') then
    alter table public.body_notes add constraint body_notes_point_xyz
      check (point is null or (array_length(point, 1) = 3 and array_ndims(point) = 1 and part is not null));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'body_notes_has_place') then
    alter table public.body_notes add constraint body_notes_has_place check (region is not null or part is not null);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'body_notes_part_len') then
    alter table public.body_notes add constraint body_notes_part_len check (part is null or (length(part) between 1 and 160 and length(coalesce(part_name, '')) <= 200));
  end if;
end $$;
create index if not exists body_notes_user_part on public.body_notes (user_id, part) where archived_at is null and part is not null;

comment on column public.body_notes.part is '3D body part (Z-Anatomy object name, e.g. "Patella.l"); null for a note that only has a 2D region.';
comment on column public.body_notes.part_name is 'Clear name of the 3D part, e.g. "Patella, left".';
comment on column public.body_notes.point is 'Point on the 3D part: {x,y,z} in the models'' space (metres, y up); null = the whole part.';

-- check (counts only)
select count(*) as notes, count(part) as on_3d_parts, count(region) as with_2d_region from public.body_notes;
