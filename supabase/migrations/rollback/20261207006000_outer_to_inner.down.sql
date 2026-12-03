-- Rollback of 20261207006000_outer_to_inner.sql.
-- Puts back, from backup_20261207 (kept), the outer regions of body_region_parts and the part, clear name and point
-- of every note and mark the migration moved off the outer body. Nothing is deleted.
do $$ begin
  if to_regclass('backup_20261207.body_region_parts') is not null then
    update public.body_region_parts b set part = k.part, part_name = k.part_name, point = k.point
    from backup_20261207.body_region_parts k where k.region = b.region and b.region like 'outer.%';
  end if;
  if to_regclass('backup_20261207.body_notes') is not null then
    update public.body_notes n set part = k.part, part_name = k.part_name, point = k.point
    from backup_20261207.body_notes k where k.id = n.id and k.part = 'Body' and n.part is distinct from 'Body';
  end if;
  if to_regclass('backup_20261207.body_marks') is not null then
    update public.body_marks m set part = k.part, part_name = k.part_name, layer = k.layer, point = k.point
    from backup_20261207.body_marks k where k.id = m.id and k.part = 'Body' and m.part is distinct from 'Body';
  end if;
end $$;
