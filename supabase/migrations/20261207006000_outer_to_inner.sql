-- 20261207006000_outer_to_inner.sql
-- GENERATED from shared/region_parts.js and the models' parts.json by shared/build-outer-move.js. Do not edit by hand.
-- Health redesign: the outer body (MakeHuman) is no longer shown in the 3D viewer (its files are archived, see
-- tools/anatomy/archive). So:
--   1. the 32 outer regions (both sides) in body_region_parts now point at the inner muscle or bone named for each region
--      (the connector puts "a cut on my left forearm" on that part);
--   2. any live note or medical mark still pinned to the outer body ("Body") moves to that inner part: by its own
--      outer region, or, without one, the outer region whose inner part is nearest to its point. Its point is cleared
--      (the pin then sits on the inner part's surface); its 2D region stays, so the 2D figure still shows it.
-- Backs up the three tables first (backup_20261207, first copy wins). Safe to re-run.
-- Rollback: supabase/migrations/rollback/20261207006000_outer_to_inner.down.sql

create schema if not exists backup_20261207;
revoke all on schema backup_20261207 from public, anon, authenticated;
do $$
declare t text;
begin
  foreach t in array array['body_region_parts', 'body_notes', 'body_marks'] loop
    if to_regclass('public.' || t) is not null and to_regclass('backup_20261207.' || t) is null then
      execute format('create table backup_20261207.%I as table public.%I', t, t);
      execute format('alter table backup_20261207.%I enable row level security', t);   -- no policy: only the owner role can read
    end if;
  end loop;
end $$;

drop table if exists pg_temp.outer_inner;
create temporary table outer_inner (region text primary key, part text, part_name text, layer text, cx real, cy real, cz real) on commit drop;
insert into outer_inner values
  ('outer.scalp', 'Frontal bone', 'Frontal bone', 'skeleton', 0, 1.6459, 0.0525),
  ('outer.face', 'Nasal septal cartilage', 'Nasal septal cartilage', 'skeleton', -0.0001, 1.5682, 0.0946),
  ('outer.neck', 'Vertebra C4', 'Vertebra C4', 'skeleton', 0.0001, 1.4931, -0.0266),
  ('outer.chest', 'Body of sternum', 'Body of sternum', 'skeleton', 0, 1.2992, 0.1),
  ('outer.belly', 'Transverse colon', 'Transverse colon', 'organ', 0.006, 1.1009, 0.0436),
  ('outer.upper_back', 'Vertebra T5', 'Vertebra T5', 'skeleton', 0, 1.3473, -0.0661),
  ('outer.lower_back', 'Vertebra L3', 'Vertebra L3', 'skeleton', 0, 1.0433, -0.0231),
  ('outer.shoulder.l', 'Articular capsule of glenohumeral joint.l', 'Articular capsule of glenohumeral joint, left', 'skeleton', 0.163, 1.379, -0.0283),
  ('outer.shoulder.r', 'Articular capsule of glenohumeral joint.r', 'Articular capsule of glenohumeral joint, right', 'skeleton', -0.1631, 1.379, -0.0283),
  ('outer.upper_arm.l', 'Humerus.l', 'Humerus, left', 'skeleton', 0.1967, 1.2458, -0.0274),
  ('outer.upper_arm.r', 'Humerus.r', 'Humerus, right', 'skeleton', -0.1967, 1.2458, -0.0274),
  ('outer.elbow.l', 'Articular capsule of elbow joint.l', 'Articular capsule of elbow joint, left', 'skeleton', 0.2196, 1.1069, -0.0371),
  ('outer.elbow.r', 'Articular capsule of elbow joint.r', 'Articular capsule of elbow joint, right', 'skeleton', -0.2197, 1.1071, -0.0371),
  ('outer.forearm.l', 'Radius.l', 'Radius, left', 'skeleton', 0.2577, 0.9748, -0.0077),
  ('outer.forearm.r', 'Radius.r', 'Radius, right', 'skeleton', -0.2577, 0.9748, -0.0077),
  ('outer.hand.l', 'Third metacarpal bone.l', 'Third metacarpal bone, left', 'skeleton', 0.2711, 0.8021, 0.0268),
  ('outer.hand.r', 'Third metacarpal bone.r', 'Third metacarpal bone, right', 'skeleton', -0.2711, 0.8021, 0.0268),
  ('outer.hip.l', 'Articular capsule of hip joint.l', 'Articular capsule of hip joint, left', 'skeleton', 0.0935, 0.8496, -0.0059),
  ('outer.hip.r', 'Articular capsule of hip joint.r', 'Articular capsule of hip joint, right', 'skeleton', -0.0935, 0.8497, -0.0059),
  ('outer.groin', 'Urinary bladder', 'Urinary bladder', 'organ', 0.0002, 0.8549, 0.0003),
  ('outer.buttock.l', 'Gluteus maximus muscle.l', 'Gluteus maximus muscle, left', 'muscle', 0.0743, 0.8446, -0.0635),
  ('outer.buttock.r', 'Gluteus maximus muscle.r', 'Gluteus maximus muscle, right', 'muscle', -0.0743, 0.8446, -0.0635),
  ('outer.thigh.l', 'Femur.l', 'Femur, left', 'skeleton', 0.0904, 0.6571, -0.0202),
  ('outer.thigh.r', 'Femur.r', 'Femur, right', 'skeleton', -0.0904, 0.6571, -0.0202),
  ('outer.knee.l', 'Patella.l', 'Patella, left', 'skeleton', 0.0844, 0.4443, 0.0073),
  ('outer.knee.r', 'Patella.r', 'Patella, right', 'skeleton', -0.0844, 0.4443, 0.0073),
  ('outer.shin.l', 'Tibia.l', 'Tibia, left', 'skeleton', 0.0764, 0.2542, -0.0289),
  ('outer.shin.r', 'Tibia.r', 'Tibia, right', 'skeleton', -0.0764, 0.2542, -0.0289),
  ('outer.ankle.l', 'Talus.l', 'Talus, left', 'skeleton', 0.0748, 0.0674, -0.0365),
  ('outer.ankle.r', 'Talus.r', 'Talus, right', 'skeleton', -0.0748, 0.0674, -0.0365),
  ('outer.foot.l', 'Third metatarsal bone.l', 'Third metatarsal bone, left', 'skeleton', 0.1006, 0.0356, 0.0475),
  ('outer.foot.r', 'Third metatarsal bone.r', 'Third metatarsal bone, right', 'skeleton', -0.1006, 0.0356, 0.0475);

-- 1. the reference table
update public.body_region_parts b set part = o.part, part_name = o.part_name, point = null
from outer_inner o where b.region = o.region and (b.part is distinct from o.part or b.point is not null);

-- 2. notes and marks still on the outer body
with target as (
  select n.id, coalesce(
           (select o.region from outer_inner o where o.region = n.region),
           (select o.region from outer_inner o where n.point is not null
              order by (n.point[1] - o.cx) ^ 2 + (n.point[2] - o.cy) ^ 2 + (n.point[3] - o.cz) ^ 2 limit 1)) as region
  from public.body_notes n where n.part = 'Body' and n.archived_at is null)
update public.body_notes n set part = o.part, part_name = o.part_name, point = null, updated_at = now()
from target t join outer_inner o on o.region = t.region where n.id = t.id;

with target as (
  select m.id, (select o.region from outer_inner o where m.point is not null
                  order by (m.point[1] - o.cx) ^ 2 + (m.point[2] - o.cy) ^ 2 + (m.point[3] - o.cz) ^ 2 limit 1) as region
  from public.body_marks m where m.part = 'Body' and m.archived_at is null)
update public.body_marks m set part = o.part, part_name = o.part_name, layer = o.layer, point = null
from target t join outer_inner o on o.region = t.region where m.id = t.id;

-- check (counts only)
select (select count(*) from public.body_region_parts where region like 'outer.%' and part = 'Body') as outer_regions_on_body,
       (select count(*) from public.body_notes where part = 'Body' and archived_at is null) as notes_on_body,
       (select count(*) from public.body_marks where part = 'Body' and archived_at is null) as marks_on_body;
