// Generates migration 20261207006000_outer_to_inner.sql from shared/region_parts.js and the models' parts.json.
// Run: node shared/build-outer-move.js <path to parts.json>
// The Health redesign removed the outer body (MakeHuman) from the 3D viewer. This migration points the 32 outer
// regions of body_region_parts at the inner muscle or bone named for each, and moves any live note or medical mark
// still pinned to the outer body ("Body") to that inner part: by its region, or, without one, the outer region whose
// inner part is nearest to the note's point.
const fs = require("fs"), path = require("path");
global.self = global; require("./body_regions.js"); const R = global.PPBodyRegions;
const RP = require("./region_parts.js"), parts = JSON.parse(fs.readFileSync(process.argv[2], "utf8")).parts;
const byName = {}; parts.forEach((p) => (byName[p.name] = p));
const find = (n) => byName[n] || byName[String(n).replace(/, (left|right)$/, "")] || null;
const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
const rows = [];
R.list.filter((r) => r.layer === "outer").forEach((r) => {
  const f = RP.forRegion(r.id), p = find(f.part);
  if (!f.outer || !p) throw new Error("does not resolve: " + r.id);
  rows.push(`  (${q(r.id)}, ${q(p.node)}, ${q(p.name)}, ${p.layer === "muscles" ? "'muscle'" : p.layer === "organs" ? "'organ'" : "'skeleton'"}, ${p.center.map((v) => Math.round(v * 10000) / 10000).join(", ")})`);
});
const sql = `-- 20261207006000_outer_to_inner.sql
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
${rows.join(",\n")};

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
`;
fs.writeFileSync(path.join(__dirname, "../supabase/migrations/20261207006000_outer_to_inner.sql"), sql);
console.log("wrote 20261207006000_outer_to_inner.sql,", rows.length, "outer regions");
