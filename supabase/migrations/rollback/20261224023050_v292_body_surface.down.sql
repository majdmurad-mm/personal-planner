-- Rollback of 20261224023050_v292_body_surface.sql: the moved notes get their outer place back (from
-- backup_20261224.body_notes_v292_surface), the outer regions are live again, and the muscle-surface regions are
-- retired (retired, not deleted, in case a newer note uses one; a note added since keeps its place). The backup stays.
update public.body_regions set retired_at = null where layer = 'outer';
update public.body_notes n
   set layer = b.layer, region = b.region, part = b.part, part_name = b.part_name, point = b.point, updated_at = now()
  from backup_20261224.body_notes_v292_surface b where n.id = b.id;
update public.body_regions set retired_at = now()
 where layer = 'muscle' and part in ('head', 'face', 'upper_back', 'upper_arm', 'elbow', 'hand', 'hip', 'groin', 'thigh_front',
   'thigh_inner', 'thigh_outer', 'thigh_back', 'knee', 'shin', 'ankle', 'foot') and retired_at is null;
select (select count(*) from public.body_notes where layer = 'outer') as notes_back_on_outer,
       (select count(*) from public.body_regions where layer = 'outer' and retired_at is null) as outer_regions_live;
