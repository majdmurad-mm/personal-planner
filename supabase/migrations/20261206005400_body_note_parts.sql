-- 20261206005400_body_note_parts.sql
-- GENERATED from shared/region_parts.js and the models' parts.json by shared/build-region-parts.js. Do not edit by hand.
-- 3D body step 5: move the notes from the 2D figure to the 3D body.
--   body_region_parts      the fixed list: each 2D region → its 3D part (the models' object name), the clear name,
--                          a point for the outer body, and how well it fits (clear / approx / none). Not personal
--                          data: everyone signed in reads the same list; the connector uses it too.
--   body_note_places_2d    archive of each note's 2D place, copied before the note gets its 3D part.
-- Then every live note that has a 2D region but no 3D part gets the part of its region (clear and approx fits).
-- The 2D region stays on the note as well, so the 2D figure (the fallback) still shows it. A region with no match
-- (fit none) leaves the note as it is. Safe to re-run: notes that already have a part are not touched, and a place
-- already archived is not archived again.
-- Needs: 20261206005200_body_notes_3d.sql.
-- Rollback: supabase/migrations/rollback/20261206005400_body_note_parts.down.sql

create table if not exists public.body_region_parts (
  region    text primary key references public.body_regions (id),
  part      text,
  part_name text,
  point     real[] check (point is null or array_length(point, 1) = 3),
  fit       text not null check (fit in ('clear', 'approx', 'none')),
  why       text,
  constraint body_region_parts_part check ((fit = 'none') = (part is null))
);
alter table public.body_region_parts enable row level security;
drop policy if exists "everyone signed in can read" on public.body_region_parts;
create policy "everyone signed in can read" on public.body_region_parts for select to authenticated using (true);
revoke all on public.body_region_parts from anon;

insert into public.body_region_parts (region, part, part_name, point, fit, why) values
  ('any.whole_body', null, null, null, 'none', 'the whole body, not one part'),
  ('muscle.chest.l', 'Sternocostal head of pectoralis major muscle.l', 'Sternocostal head of pectoralis major muscle, left', null, 'clear', null),
  ('muscle.chest.r', 'Sternocostal head of pectoralis major muscle.r', 'Sternocostal head of pectoralis major muscle, right', null, 'clear', null),
  ('muscle.shoulders.l', 'Acromial part of deltoid muscle.l', 'Acromial part of deltoid muscle, left', null, 'clear', null),
  ('muscle.shoulders.r', 'Acromial part of deltoid muscle.r', 'Acromial part of deltoid muscle, right', null, 'clear', null),
  ('muscle.rear.l', 'Scapular spinal part of deltoid muscle.l', 'Scapular spinal part of deltoid muscle, left', null, 'clear', null),
  ('muscle.rear.r', 'Scapular spinal part of deltoid muscle.r', 'Scapular spinal part of deltoid muscle, right', null, 'clear', null),
  ('muscle.traps.l', 'Descending part of trapezius muscle.l', 'Descending part of trapezius muscle, left', null, 'clear', null),
  ('muscle.traps.r', 'Descending part of trapezius muscle.r', 'Descending part of trapezius muscle, right', null, 'clear', null),
  ('muscle.lats.l', 'Latissimus dorsi muscle.l', 'Latissimus dorsi muscle, left', null, 'clear', null),
  ('muscle.lats.r', 'Latissimus dorsi muscle.r', 'Latissimus dorsi muscle, right', null, 'clear', null),
  ('muscle.lower_back.l', 'Longissimus thoracis muscle.l', 'Longissimus thoracis muscle, left', null, 'clear', null),
  ('muscle.lower_back.r', 'Longissimus thoracis muscle.r', 'Longissimus thoracis muscle, right', null, 'clear', null),
  ('muscle.biceps.l', 'Long head of biceps brachii.l', 'Long head of biceps brachii, left', null, 'clear', null),
  ('muscle.biceps.r', 'Long head of biceps brachii.r', 'Long head of biceps brachii, right', null, 'clear', null),
  ('muscle.triceps.l', 'Long head of triceps brachii.l', 'Long head of triceps brachii, left', null, 'clear', null),
  ('muscle.triceps.r', 'Long head of triceps brachii.r', 'Long head of triceps brachii, right', null, 'clear', null),
  ('muscle.forearms.l', 'Brachioradialis muscle.l', 'Brachioradialis muscle, left', null, 'clear', null),
  ('muscle.forearms.r', 'Brachioradialis muscle.r', 'Brachioradialis muscle, right', null, 'clear', null),
  ('muscle.abs', 'Rectus abdominis muscle.r', 'Rectus abdominis muscle, right', null, 'clear', null),
  ('muscle.obliques.l', 'External abdominal oblique muscle.l', 'External abdominal oblique muscle, left', null, 'clear', null),
  ('muscle.obliques.r', 'External abdominal oblique muscle.r', 'External abdominal oblique muscle, right', null, 'clear', null),
  ('muscle.glutes.l', 'Gluteus maximus muscle.l', 'Gluteus maximus muscle, left', null, 'clear', null),
  ('muscle.glutes.r', 'Gluteus maximus muscle.r', 'Gluteus maximus muscle, right', null, 'clear', null),
  ('muscle.quads.l', 'Rectus femoris muscle.l', 'Rectus femoris muscle, left', null, 'clear', null),
  ('muscle.quads.r', 'Rectus femoris muscle.r', 'Rectus femoris muscle, right', null, 'clear', null),
  ('muscle.hamstrings.l', 'Long head of biceps femoris.l', 'Long head of biceps femoris, left', null, 'clear', null),
  ('muscle.hamstrings.r', 'Long head of biceps femoris.r', 'Long head of biceps femoris, right', null, 'clear', null),
  ('muscle.adductors.l', 'Adductor longus.l', 'Adductor longus, left', null, 'clear', null),
  ('muscle.adductors.r', 'Adductor longus.r', 'Adductor longus, right', null, 'clear', null),
  ('muscle.calves.l', 'Medial head of gastrocnemius.l', 'Medial head of gastrocnemius, left', null, 'clear', null),
  ('muscle.calves.r', 'Medial head of gastrocnemius.r', 'Medial head of gastrocnemius, right', null, 'clear', null),
  ('muscle.neck', 'Sternocleidomastoid muscle.r', 'Sternocleidomastoid muscle, right', null, 'approx', null),
  ('skeleton.skull', 'Frontal bone', 'Frontal bone', null, 'approx', null),
  ('skeleton.jaw', 'Mandible', 'Mandible', null, 'clear', null),
  ('skeleton.cervical', 'Vertebra C4', 'Vertebra C4', null, 'approx', null),
  ('skeleton.thoracic', 'Vertebra T7', 'Vertebra T7', null, 'approx', null),
  ('skeleton.lumbar', 'Vertebra L3', 'Vertebra L3', null, 'approx', null),
  ('skeleton.c1', 'Atlas (C1)', 'Atlas (C1)', null, 'clear', null),
  ('skeleton.c2', 'Axis (C2)', 'Axis (C2)', null, 'clear', null),
  ('skeleton.c3', 'Vertebra C3', 'Vertebra C3', null, 'clear', null),
  ('skeleton.c4', 'Vertebra C4', 'Vertebra C4', null, 'clear', null),
  ('skeleton.c5', 'Vertebra C5', 'Vertebra C5', null, 'clear', null),
  ('skeleton.c6', 'Vertebra C6', 'Vertebra C6', null, 'clear', null),
  ('skeleton.c7', 'Vertebra C7', 'Vertebra C7', null, 'clear', null),
  ('skeleton.t1', 'Vertebra T1', 'Vertebra T1', null, 'clear', null),
  ('skeleton.t2', 'Vertebra T2', 'Vertebra T2', null, 'clear', null),
  ('skeleton.t3', 'Vertebra T3', 'Vertebra T3', null, 'clear', null),
  ('skeleton.t4', 'Vertebra T4', 'Vertebra T4', null, 'clear', null),
  ('skeleton.t5', 'Vertebra T5', 'Vertebra T5', null, 'clear', null),
  ('skeleton.t6', 'Vertebra T6', 'Vertebra T6', null, 'clear', null),
  ('skeleton.t7', 'Vertebra T7', 'Vertebra T7', null, 'clear', null),
  ('skeleton.t8', 'Vertebra T8', 'Vertebra T8', null, 'clear', null),
  ('skeleton.t9', 'Vertebra T9', 'Vertebra T9', null, 'clear', null),
  ('skeleton.t10', 'Vertebra T10', 'Vertebra T10', null, 'clear', null),
  ('skeleton.t11', 'Vertebra T11', 'Vertebra T11', null, 'clear', null),
  ('skeleton.t12', 'Vertebra T12', 'Vertebra T12', null, 'clear', null),
  ('skeleton.l1', 'Vertebra L1', 'Vertebra L1', null, 'clear', null),
  ('skeleton.l2', 'Vertebra L2', 'Vertebra L2', null, 'clear', null),
  ('skeleton.l3', 'Vertebra L3', 'Vertebra L3', null, 'clear', null),
  ('skeleton.l4', 'Vertebra L4', 'Vertebra L4', null, 'clear', null),
  ('skeleton.l5', 'Vertebra L5', 'Vertebra L5', null, 'clear', null),
  ('skeleton.sacrum', 'Sacrum', 'Sacrum', null, 'clear', null),
  ('skeleton.clavicle.l', 'Clavicle.l', 'Clavicle, left', null, 'clear', null),
  ('skeleton.clavicle.r', 'Clavicle.r', 'Clavicle, right', null, 'clear', null),
  ('skeleton.scapula.l', 'Scapula.l', 'Scapula, left', null, 'clear', null),
  ('skeleton.scapula.r', 'Scapula.r', 'Scapula, right', null, 'clear', null),
  ('skeleton.sternum', 'Body of sternum', 'Body of sternum', null, 'clear', null),
  ('skeleton.ribs.l', 'Sixth rib.l', 'Sixth rib, left', null, 'approx', null),
  ('skeleton.ribs.r', 'Sixth rib.r', 'Sixth rib, right', null, 'approx', null),
  ('skeleton.shoulder.l', 'Articular capsule of glenohumeral joint.l', 'Articular capsule of glenohumeral joint, left', null, 'clear', null),
  ('skeleton.shoulder.r', 'Articular capsule of glenohumeral joint.r', 'Articular capsule of glenohumeral joint, right', null, 'clear', null),
  ('skeleton.humerus.l', 'Humerus.l', 'Humerus, left', null, 'clear', null),
  ('skeleton.humerus.r', 'Humerus.r', 'Humerus, right', null, 'clear', null),
  ('skeleton.elbow.l', 'Articular capsule of elbow joint.l', 'Articular capsule of elbow joint, left', null, 'clear', null),
  ('skeleton.elbow.r', 'Articular capsule of elbow joint.r', 'Articular capsule of elbow joint, right', null, 'clear', null),
  ('skeleton.forearm.l', 'Radius.l', 'Radius, left', null, 'approx', null),
  ('skeleton.forearm.r', 'Radius.r', 'Radius, right', null, 'approx', null),
  ('skeleton.wrist.l', 'Lunate bone.l', 'Lunate bone, left', null, 'approx', null),
  ('skeleton.wrist.r', 'Lunate bone.r', 'Lunate bone, right', null, 'approx', null),
  ('skeleton.hand.l', 'Third metacarpal bone.l', 'Third metacarpal bone, left', null, 'approx', null),
  ('skeleton.hand.r', 'Third metacarpal bone.r', 'Third metacarpal bone, right', null, 'approx', null),
  ('skeleton.pelvis', 'Hip bone.r', 'Hip bone, right', null, 'approx', null),
  ('skeleton.hip.l', 'Articular capsule of hip joint.l', 'Articular capsule of hip joint, left', null, 'clear', null),
  ('skeleton.hip.r', 'Articular capsule of hip joint.r', 'Articular capsule of hip joint, right', null, 'clear', null),
  ('skeleton.femur.l', 'Femur.l', 'Femur, left', null, 'clear', null),
  ('skeleton.femur.r', 'Femur.r', 'Femur, right', null, 'clear', null),
  ('skeleton.knee.l', 'Patella.l', 'Patella, left', null, 'clear', null),
  ('skeleton.knee.r', 'Patella.r', 'Patella, right', null, 'clear', null),
  ('skeleton.shin.l', 'Tibia.l', 'Tibia, left', null, 'approx', null),
  ('skeleton.shin.r', 'Tibia.r', 'Tibia, right', null, 'approx', null),
  ('skeleton.ankle.l', 'Talus.l', 'Talus, left', null, 'clear', null),
  ('skeleton.ankle.r', 'Talus.r', 'Talus, right', null, 'clear', null),
  ('skeleton.foot.l', 'Third metatarsal bone.l', 'Third metatarsal bone, left', null, 'approx', null),
  ('skeleton.foot.r', 'Third metatarsal bone.r', 'Third metatarsal bone, right', null, 'approx', null),
  ('organ.brain', 'Middle frontal gyrus.l', 'Middle frontal gyrus, left', null, 'approx', null),
  ('organ.eyes', 'Sclera.r', 'Sclera, right', null, 'approx', null),
  ('organ.ears', null, null, null, 'none', 'the inner-ear models are left out (licence)'),
  ('organ.nose', 'Nasal septal cartilage', 'Nasal septal cartilage', null, 'clear', null),
  ('organ.mouth', 'Tongue', 'Tongue', null, 'approx', null),
  ('organ.throat', 'Oropharynx', 'Oropharynx', null, 'clear', null),
  ('organ.thyroid', 'Thyroid gland', 'Thyroid gland', null, 'clear', null),
  ('organ.lungs.l', 'Inferior lobe of left lung', 'Inferior lobe of lung, left', null, 'approx', null),
  ('organ.lungs.r', 'Inferior lobe of right lung', 'Inferior lobe of lung, right', null, 'approx', null),
  ('organ.heart', 'Left ventricle', 'Ventricle, left', null, 'approx', null),
  ('organ.liver', 'Liver', 'Liver', null, 'clear', null),
  ('organ.gallbladder', 'Gallbladder', 'Gallbladder', null, 'clear', null),
  ('organ.stomach', 'Stomach', 'Stomach', null, 'clear', null),
  ('organ.pancreas', 'Pancreas', 'Pancreas', null, 'clear', null),
  ('organ.spleen', 'Spleen', 'Spleen', null, 'clear', null),
  ('organ.kidneys.l', null, null, null, 'none', 'the kidney models are left out (licence)'),
  ('organ.kidneys.r', null, null, null, 'none', 'the kidney models are left out (licence)'),
  ('organ.intestines', 'Transverse colon', 'Transverse colon', null, 'approx', null),
  ('organ.bladder', 'Urinary bladder', 'Urinary bladder', null, 'clear', null),
  ('organ.reproductive', 'Prostate', 'Prostate', null, 'approx', null),
  ('organ.blood', null, null, null, 'none', 'blood and vessels are everywhere, not one part'),
  ('organ.skin', null, null, null, 'none', 'the whole skin, not one part'),
  ('outer.scalp', 'Body', 'Outer body', '{0,1.6459,0.0525}'::real[], 'approx', null),
  ('outer.face', 'Body', 'Outer body', '{-0.0001,1.5682,0.0946}'::real[], 'clear', null),
  ('outer.neck', 'Body', 'Outer body', '{0.0001,1.4931,-0.0266}'::real[], 'clear', null),
  ('outer.chest', 'Body', 'Outer body', '{0,1.2992,0.1}'::real[], 'clear', null),
  ('outer.belly', 'Body', 'Outer body', '{0.006,1.1009,0.0436}'::real[], 'clear', null),
  ('outer.upper_back', 'Body', 'Outer body', '{0,1.3473,-0.0661}'::real[], 'clear', null),
  ('outer.lower_back', 'Body', 'Outer body', '{0,1.0433,-0.0231}'::real[], 'clear', null),
  ('outer.shoulder.l', 'Body', 'Outer body', '{0.163,1.379,-0.0283}'::real[], 'clear', null),
  ('outer.shoulder.r', 'Body', 'Outer body', '{-0.1631,1.379,-0.0283}'::real[], 'clear', null),
  ('outer.upper_arm.l', 'Body', 'Outer body', '{0.1967,1.2458,-0.0274}'::real[], 'clear', null),
  ('outer.upper_arm.r', 'Body', 'Outer body', '{-0.1967,1.2458,-0.0274}'::real[], 'clear', null),
  ('outer.elbow.l', 'Body', 'Outer body', '{0.2196,1.1069,-0.0371}'::real[], 'clear', null),
  ('outer.elbow.r', 'Body', 'Outer body', '{-0.2197,1.1071,-0.0371}'::real[], 'clear', null),
  ('outer.forearm.l', 'Body', 'Outer body', '{0.2577,0.9748,-0.0077}'::real[], 'clear', null),
  ('outer.forearm.r', 'Body', 'Outer body', '{-0.2577,0.9748,-0.0077}'::real[], 'clear', null),
  ('outer.hand.l', 'Body', 'Outer body', '{0.2711,0.8021,0.0268}'::real[], 'clear', null),
  ('outer.hand.r', 'Body', 'Outer body', '{-0.2711,0.8021,0.0268}'::real[], 'clear', null),
  ('outer.hip.l', 'Body', 'Outer body', '{0.0935,0.8496,-0.0059}'::real[], 'clear', null),
  ('outer.hip.r', 'Body', 'Outer body', '{-0.0935,0.8497,-0.0059}'::real[], 'clear', null),
  ('outer.groin', 'Body', 'Outer body', '{0.0002,0.8549,0.0003}'::real[], 'clear', null),
  ('outer.buttock.l', 'Body', 'Outer body', '{0.0743,0.8446,-0.0635}'::real[], 'clear', null),
  ('outer.buttock.r', 'Body', 'Outer body', '{-0.0743,0.8446,-0.0635}'::real[], 'clear', null),
  ('outer.thigh.l', 'Body', 'Outer body', '{0.0904,0.6571,-0.0202}'::real[], 'clear', null),
  ('outer.thigh.r', 'Body', 'Outer body', '{-0.0904,0.6571,-0.0202}'::real[], 'clear', null),
  ('outer.knee.l', 'Body', 'Outer body', '{0.0844,0.4443,0.0073}'::real[], 'clear', null),
  ('outer.knee.r', 'Body', 'Outer body', '{-0.0844,0.4443,0.0073}'::real[], 'clear', null),
  ('outer.shin.l', 'Body', 'Outer body', '{0.0764,0.2542,-0.0289}'::real[], 'clear', null),
  ('outer.shin.r', 'Body', 'Outer body', '{-0.0764,0.2542,-0.0289}'::real[], 'clear', null),
  ('outer.ankle.l', 'Body', 'Outer body', '{0.0748,0.0674,-0.0365}'::real[], 'clear', null),
  ('outer.ankle.r', 'Body', 'Outer body', '{-0.0748,0.0674,-0.0365}'::real[], 'clear', null),
  ('outer.foot.l', 'Body', 'Outer body', '{0.1006,0.0356,0.0475}'::real[], 'clear', null),
  ('outer.foot.r', 'Body', 'Outer body', '{-0.1006,0.0356,0.0475}'::real[], 'clear', null)
on conflict (region) do update set part = excluded.part, part_name = excluded.part_name, point = excluded.point, fit = excluded.fit, why = excluded.why;

create table if not exists public.body_note_places_2d (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id),
  note_id     uuid not null references public.body_notes (id),
  layer       text not null,
  region      text not null,
  archived_at timestamptz not null default now()
);
create unique index if not exists body_note_places_2d_note on public.body_note_places_2d (note_id);
alter table public.body_note_places_2d enable row level security;
drop policy if exists "own rows only" on public.body_note_places_2d;
create policy "own rows only" on public.body_note_places_2d for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.body_note_places_2d from anon;

-- archive the 2D place of every live note that is about to get a 3D part
insert into public.body_note_places_2d (user_id, note_id, layer, region)
select n.user_id, n.id, n.layer, n.region
from public.body_notes n join public.body_region_parts m on m.region = n.region
where n.archived_at is null and n.part is null and m.fit <> 'none'
on conflict (note_id) do nothing;

-- give those notes their 3D part
update public.body_notes n set part = m.part, part_name = m.part_name, point = m.point, updated_at = now()
from public.body_region_parts m
where m.region = n.region and n.archived_at is null and n.part is null and m.fit <> 'none';

-- check (counts only)
select (select count(*) from public.body_region_parts) as regions,
       (select count(*) from public.body_notes where archived_at is null and part is not null) as notes_on_parts,
       (select count(*) from public.body_notes where archived_at is null and part is null) as notes_2d_only,
       (select count(*) from public.body_note_places_2d) as places_archived;
