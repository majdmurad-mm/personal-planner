-- Rollback of 20261206005400_body_note_parts.sql.
-- Takes the 3D part off the notes this migration moved (the ones listed in body_note_places_2d), puts their archived
-- 2D place back, then moves both tables into rollback_20261206 (kept, rows included). Nothing is deleted.
-- Notes added on the 3D body after the move are not touched.
create schema if not exists rollback_20261206;
revoke all on schema rollback_20261206 from public, anon, authenticated;
do $$ begin
  if to_regclass('public.body_note_places_2d') is not null then
    update public.body_notes n set part = null, part_name = null, point = null, layer = a.layer, region = a.region, updated_at = now()
    from public.body_note_places_2d a where a.note_id = n.id;
    if to_regclass('rollback_20261206.body_note_places_2d') is null then
      alter table public.body_note_places_2d set schema rollback_20261206;
    end if;
  end if;
  if to_regclass('public.body_region_parts') is not null and to_regclass('rollback_20261206.body_region_parts') is null then
    alter table public.body_region_parts set schema rollback_20261206;
  end if;
end $$;
