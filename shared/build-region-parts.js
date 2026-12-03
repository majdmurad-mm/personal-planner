// Generates the body_region_parts migration from shared/region_parts.js and the models' parts.json.
// Run: node shared/build-region-parts.js <path to parts.json>   (parts.json = anatomy/v1/parts.json in storage)
const fs = require("fs"), path = require("path");
global.self = global; require("./body_regions.js"); const R = global.PPBodyRegions;
const RP = require("./region_parts.js"), parts = JSON.parse(fs.readFileSync(process.argv[2], "utf8")).parts;
const byName = {}; parts.forEach((p) => (byName[p.name] = p));
const find = (n) => byName[n] || byName[String(n).replace(/, (left|right)$/, "")] || null;
const q = (s) => (s == null ? "null" : "'" + String(s).replace(/'/g, "''") + "'");
const arr = (a) => (a ? "'{" + a.map((v) => Math.round(v * 10000) / 10000).join(",") + "}'::real[]" : "null");
const rows = [];
R.list.forEach((r) => {
  const f = RP.forRegion(r.id);
  if (f.fit === "none") { rows.push(`  (${q(r.id)}, null, null, null, 'none', ${q(f.why)})`); return; }
  const p = find(f.part), a = f.at ? find(f.at) : null;
  if (!p || (f.at && !a)) throw new Error("does not resolve: " + r.id);
  rows.push(`  (${q(r.id)}, ${q(p.node)}, ${q(p.name === "Body" ? "Outer body" : p.name)}, ${arr(a ? a.center : null)}, ${q(f.fit)}, null)`);
});
const sql = `-- 20261206005400_body_note_parts.sql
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
${rows.join(",\n")}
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
`;
fs.writeFileSync(path.join(__dirname, "../supabase/migrations/20261206005400_body_note_parts.sql"), sql);
console.log("wrote 20261206005400_body_note_parts.sql,", rows.length, "regions");
