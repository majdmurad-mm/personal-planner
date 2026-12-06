-- 20261224023050_v292_body_surface.sql
-- Planner V2.9.2 (Health): the muscle layer is the body's surface; the outer (skin) layer is retired.
-- Skin notes landed inside the body (a note on the upper inner thigh on the hip-joint capsule, "groin" on the bladder),
-- because the outer regions pinned to an inner bone or organ. Now:
--   1. affected rows are copied to the private schema backup_20261224 first (first copy wins);
--   2. 29 muscle-surface regions are added (head, face, upper back, upper arm, elbow, hand, hip, groin, thigh
--      front / inner / outer / back, knee, shin, ankle, foot; sided ones both sides) with their 3D parts;
--   3. every body note still on the outer layer moves to the nearest muscle-surface region (by its outer region; a
--      note whose words say "inner thigh" goes to the inner thigh), its part becomes that region's muscle part and its
--      point is cleared (the page puts the pin on the outside of the muscle layer);
--   4. the outer regions are retired (kept, never deleted).
-- Region ids and part names come from shared/body_regions.js and shared/region_parts.js. No personal data in here.
-- Needs: 20261206005400_body_note_parts.sql (body_region_parts). Run after 20261224022900_v292_backup.sql. Safe to re-run.
-- Rollback: supabase/migrations/rollback/20261224023050_v292_body_surface.down.sql

-- 1. backup
create schema if not exists backup_20261224;
revoke all on schema backup_20261224 from public, anon, authenticated;
do $$ begin
  if to_regclass('backup_20261224.body_notes_v292_surface') is null then
    create table backup_20261224.body_notes_v292_surface as
      select * from public.body_notes where layer = 'outer' or region like 'outer.%';
    alter table backup_20261224.body_notes_v292_surface enable row level security;   -- no policy: only the owner role reads it
  end if;
  if to_regclass('backup_20261224.body_regions_v292') is null then
    create table backup_20261224.body_regions_v292 as table public.body_regions;
    alter table backup_20261224.body_regions_v292 enable row level security;
  end if;
  if to_regclass('backup_20261224.body_region_parts_v292') is null then
    create table backup_20261224.body_region_parts_v292 as table public.body_region_parts;
    alter table backup_20261224.body_region_parts_v292 enable row level security;
  end if;
end $$;

-- 2. the muscle-surface regions and their 3D parts
insert into public.body_regions (id, layer, part, side, view, label_en, label_ar, position) values
  ('muscle.head', 'muscle', 'head', null, 'fb', 'Head (scalp)', 'فروة الرأس', 17),
  ('muscle.face', 'muscle', 'face', null, 'f', 'Face', 'الوجه', 18),
  ('muscle.upper_back', 'muscle', 'upper_back', null, 'b', 'Upper back', 'أعلى الظهر', 19),
  ('muscle.upper_arm.l', 'muscle', 'upper_arm', 'l', 'fb', 'Upper arm, outside, left', 'العضد اليسرى', 20),
  ('muscle.upper_arm.r', 'muscle', 'upper_arm', 'r', 'fb', 'Upper arm, outside, right', 'العضد اليمنى', 20),
  ('muscle.elbow.l', 'muscle', 'elbow', 'l', 'b', 'Elbow, back, left', 'المرفق اليسرى', 21),
  ('muscle.elbow.r', 'muscle', 'elbow', 'r', 'b', 'Elbow, back, right', 'المرفق اليمنى', 21),
  ('muscle.hand.l', 'muscle', 'hand', 'l', 'fb', 'Hand, left', 'اليد اليسرى', 22),
  ('muscle.hand.r', 'muscle', 'hand', 'r', 'fb', 'Hand, right', 'اليد اليمنى', 22),
  ('muscle.hip.l', 'muscle', 'hip', 'l', 'fb', 'Hip, outside, left', 'جانب الورك اليسرى', 23),
  ('muscle.hip.r', 'muscle', 'hip', 'r', 'fb', 'Hip, outside, right', 'جانب الورك اليمنى', 23),
  ('muscle.groin.l', 'muscle', 'groin', 'l', 'f', 'Groin, left', 'الأربية اليسرى', 24),
  ('muscle.groin.r', 'muscle', 'groin', 'r', 'f', 'Groin, right', 'الأربية اليمنى', 24),
  ('muscle.thigh_front.l', 'muscle', 'thigh_front', 'l', 'f', 'Thigh, front, left', 'مقدمة الفخذ اليسرى', 25),
  ('muscle.thigh_front.r', 'muscle', 'thigh_front', 'r', 'f', 'Thigh, front, right', 'مقدمة الفخذ اليمنى', 25),
  ('muscle.thigh_inner.l', 'muscle', 'thigh_inner', 'l', 'f', 'Thigh, inner, left', 'باطن الفخذ اليسرى', 26),
  ('muscle.thigh_inner.r', 'muscle', 'thigh_inner', 'r', 'f', 'Thigh, inner, right', 'باطن الفخذ اليمنى', 26),
  ('muscle.thigh_outer.l', 'muscle', 'thigh_outer', 'l', 'fb', 'Thigh, outer, left', 'جانب الفخذ اليسرى', 27),
  ('muscle.thigh_outer.r', 'muscle', 'thigh_outer', 'r', 'fb', 'Thigh, outer, right', 'جانب الفخذ اليمنى', 27),
  ('muscle.thigh_back.l', 'muscle', 'thigh_back', 'l', 'b', 'Thigh, back, left', 'خلف الفخذ اليسرى', 28),
  ('muscle.thigh_back.r', 'muscle', 'thigh_back', 'r', 'b', 'Thigh, back, right', 'خلف الفخذ اليمنى', 28),
  ('muscle.knee.l', 'muscle', 'knee', 'l', 'f', 'Knee, front, left', 'مقدمة الركبة اليسرى', 29),
  ('muscle.knee.r', 'muscle', 'knee', 'r', 'f', 'Knee, front, right', 'مقدمة الركبة اليمنى', 29),
  ('muscle.shin.l', 'muscle', 'shin', 'l', 'f', 'Shin, front, left', 'مقدمة الساق اليسرى', 30),
  ('muscle.shin.r', 'muscle', 'shin', 'r', 'f', 'Shin, front, right', 'مقدمة الساق اليمنى', 30),
  ('muscle.ankle.l', 'muscle', 'ankle', 'l', 'fb', 'Ankle, front, left', 'مقدمة الكاحل اليسرى', 31),
  ('muscle.ankle.r', 'muscle', 'ankle', 'r', 'fb', 'Ankle, front, right', 'مقدمة الكاحل اليمنى', 31),
  ('muscle.foot.l', 'muscle', 'foot', 'l', 'fb', 'Foot, top, left', 'ظهر القدم اليسرى', 32),
  ('muscle.foot.r', 'muscle', 'foot', 'r', 'fb', 'Foot, top, right', 'ظهر القدم اليمنى', 32)
on conflict (id) do update set layer = excluded.layer, part = excluded.part, side = excluded.side, view = excluded.view,
  label_en = excluded.label_en, label_ar = excluded.label_ar, position = excluded.position, retired_at = null;

insert into public.body_region_parts (region, part, part_name, point, fit, why) values
  ('muscle.head', 'Epicranial aponeurosis.r', 'Epicranial aponeurosis, right', null, 'approx', null),
  ('muscle.face', 'Zygomaticus major muscle.r', 'Zygomaticus major muscle, right', null, 'approx', null),
  ('muscle.upper_back', 'Transverse part of trapezius muscle.r', 'Transverse part of trapezius muscle, right', null, 'approx', null),
  ('muscle.upper_arm.l', 'Lateral head of triceps brachii.l', 'Lateral head of triceps brachii, left', null, 'clear', null),
  ('muscle.upper_arm.r', 'Lateral head of triceps brachii.r', 'Lateral head of triceps brachii, right', null, 'clear', null),
  ('muscle.elbow.l', 'Anconeus muscle.l', 'Anconeus muscle, left', null, 'clear', null),
  ('muscle.elbow.r', 'Anconeus muscle.r', 'Anconeus muscle, right', null, 'clear', null),
  ('muscle.hand.l', 'Abductor pollicis brevis.l', 'Abductor pollicis brevis, left', null, 'approx', null),
  ('muscle.hand.r', 'Abductor pollicis brevis.r', 'Abductor pollicis brevis, right', null, 'approx', null),
  ('muscle.hip.l', 'Gluteus medius muscle.l', 'Gluteus medius muscle, left', null, 'clear', null),
  ('muscle.hip.r', 'Gluteus medius muscle.r', 'Gluteus medius muscle, right', null, 'clear', null),
  ('muscle.groin.l', 'Pectineus muscle.l', 'Pectineus muscle, left', null, 'clear', null),
  ('muscle.groin.r', 'Pectineus muscle.r', 'Pectineus muscle, right', null, 'clear', null),
  ('muscle.thigh_front.l', 'Rectus femoris muscle.l', 'Rectus femoris muscle, left', null, 'approx', null),
  ('muscle.thigh_front.r', 'Rectus femoris muscle.r', 'Rectus femoris muscle, right', null, 'approx', null),
  ('muscle.thigh_inner.l', 'Adductor longus.l', 'Adductor longus, left', null, 'approx', null),
  ('muscle.thigh_inner.r', 'Adductor longus.r', 'Adductor longus, right', null, 'approx', null),
  ('muscle.thigh_outer.l', 'Vastus lateralis muscle.l', 'Vastus lateralis muscle, left', null, 'clear', null),
  ('muscle.thigh_outer.r', 'Vastus lateralis muscle.r', 'Vastus lateralis muscle, right', null, 'clear', null),
  ('muscle.thigh_back.l', 'Long head of biceps femoris.l', 'Long head of biceps femoris, left', null, 'approx', null),
  ('muscle.thigh_back.r', 'Long head of biceps femoris.r', 'Long head of biceps femoris, right', null, 'approx', null),
  ('muscle.knee.l', 'Subfacial prepatellar bursa.l', 'Subfacial prepatellar bursa, left', null, 'clear', null),
  ('muscle.knee.r', 'Subfacial prepatellar bursa.r', 'Subfacial prepatellar bursa, right', null, 'clear', null),
  ('muscle.shin.l', 'Tibialis anterior muscle.l', 'Tibialis anterior muscle, left', null, 'clear', null),
  ('muscle.shin.r', 'Tibialis anterior muscle.r', 'Tibialis anterior muscle, right', null, 'clear', null),
  ('muscle.ankle.l', 'Tendon sheath of tibialis anterior.l', 'Tendon sheath of tibialis anterior, left', null, 'approx', null),
  ('muscle.ankle.r', 'Tendon sheath of tibialis anterior.r', 'Tendon sheath of tibialis anterior, right', null, 'approx', null),
  ('muscle.foot.l', 'Extensor digitorum brevis.l', 'Extensor digitorum brevis, left', null, 'clear', null),
  ('muscle.foot.r', 'Extensor digitorum brevis.r', 'Extensor digitorum brevis, right', null, 'clear', null)
on conflict (region) do update set part = excluded.part, part_name = excluded.part_name, point = excluded.point, fit = excluded.fit, why = excluded.why;

-- 3. notes on the outer layer → the muscle surface
drop table if exists pg_temp.outer_surface;
create temporary table outer_surface (outer_base text primary key, surface text not null, sided_target boolean not null);
insert into outer_surface values
  ('outer.scalp', 'muscle.head', false), ('outer.face', 'muscle.face', false), ('outer.neck', 'muscle.neck', false),
  ('outer.chest', 'muscle.chest', true), ('outer.belly', 'muscle.abs', false), ('outer.upper_back', 'muscle.upper_back', false),
  ('outer.lower_back', 'muscle.lower_back', true), ('outer.shoulder', 'muscle.shoulders', true), ('outer.upper_arm', 'muscle.upper_arm', true),
  ('outer.elbow', 'muscle.elbow', true), ('outer.forearm', 'muscle.forearms', true), ('outer.hand', 'muscle.hand', true),
  ('outer.hip', 'muscle.hip', true), ('outer.groin', 'muscle.groin', true), ('outer.buttock', 'muscle.glutes', true),
  ('outer.thigh', 'muscle.thigh_front', true), ('outer.knee', 'muscle.knee', true), ('outer.shin', 'muscle.shin', true),
  ('outer.ankle', 'muscle.ankle', true), ('outer.foot', 'muscle.foot', true);

with src as (
  select n.id, n.region, n.point, coalesce(n.title, '') || ' ' || coalesce(n.note, '') as words,
         regexp_replace(coalesce(n.region, ''), '\.(l|r)$', '') as base,
         substring(coalesce(n.region, '') from '\.(l|r)$') as side
  from public.body_notes n where n.layer = 'outer' or n.region like 'outer.%'),
pick as (
  select s.id,
    -- the side: the outer region's own; else the side of its point (the body's left is +x); else right
    coalesce(s.side, case when s.point is not null and s.point[1] > 0 then 'l' when s.point is not null then 'r' end,
             case when s.words ~* '\mleft\M' then 'l' end, 'r') as side,
    case
      when s.base in ('outer.hip', 'outer.thigh', 'outer.groin') and s.words ~* '(inner|inside|upper inner)[^.]{0,20}thigh|thigh[^.]{0,20}(inner|inside)' then 'muscle.thigh_inner'
      when s.base in ('outer.hip', 'outer.thigh') and s.words ~* '(outer|outside)[^.]{0,20}thigh' then 'muscle.thigh_outer'
      when s.base = 'outer.thigh' and s.words ~* '(back|rear) of[^.]{0,10}thigh|hamstring' then 'muscle.thigh_back'
      else o.surface end as surface
  from src s left join outer_surface o on o.outer_base = s.base),
target as (
  select p.id, r.id as region, rp.part, rp.part_name
  from pick p
  join public.body_regions r on r.id = case when exists (select 1 from public.body_regions x where x.id = p.surface || '.' || p.side) then p.surface || '.' || p.side else p.surface end
  left join public.body_region_parts rp on rp.region = r.id
  where p.surface is not null)
update public.body_notes n
   set layer = 'muscle', region = t.region, part = t.part, part_name = t.part_name, point = null, updated_at = now()
  from target t where n.id = t.id;

drop table if exists pg_temp.outer_surface;

-- 4. retire the outer regions (a note can no longer be pinned to them)
update public.body_regions set retired_at = now() where layer = 'outer' and retired_at is null;

-- check (counts and ids only, no note text)
select (select count(*) from public.body_regions where layer = 'muscle' and retired_at is null) as muscle_regions,
       (select count(*) from public.body_regions where layer = 'outer' and retired_at is null) as outer_regions_live,
       (select count(*) from public.body_notes where layer = 'outer' or region like 'outer.%') as notes_still_outer,
       (select count(*) from backup_20261224.body_notes_v292_surface) as notes_backed_up;
select n.id, n.region, n.part from public.body_notes n join backup_20261224.body_notes_v292_surface b on b.id = n.id order by n.id;
