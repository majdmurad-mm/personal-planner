// Generates the body_regions seed migration from shared/body_regions.js. Run: node shared/build-regions.js
const fs = require("fs"), path = require("path");
const R = require("./body_regions.js");
const q = (s) => (s == null ? "null" : "'" + String(s).replace(/'/g, "''") + "'");
const rows = R.list.map((r) => `  (${q(r.id)}, ${q(r.layer)}, ${q(r.part)}, ${q(r.side)}, ${q(r.view)}, ${q(r.en)}, ${q(r.ar)}, ${r.pos || 0})`).join(",\n");
const sql = `-- 20261202000100_body_regions.sql
-- GENERATED from shared/body_regions.js by shared/build-regions.js. Do not edit by hand.
-- The fixed list of body regions shared by the body figure, body_notes and the connector. Not personal data:
-- every user reads the same list, nobody writes it from the app. Safe to re-run (upserts by id).
-- Rollback: supabase/migrations/rollback/20261202000100_body_regions.down.sql

create table if not exists public.body_regions (
  id         text primary key,
  layer      text not null check (layer in ('muscle', 'skeleton', 'organ', 'outer', 'any')),
  part       text not null,
  side       text check (side in ('l', 'r')),
  view       text not null check (view in ('f', 'b', 'fb')),
  label_en   text not null,
  label_ar   text not null,
  position   int  not null default 0,
  retired_at timestamptz            -- a region that is no longer drawn is retired, never deleted
);
alter table public.body_regions enable row level security;
drop policy if exists "everyone signed in can read" on public.body_regions;
create policy "everyone signed in can read" on public.body_regions for select to authenticated using (true);

insert into public.body_regions (id, layer, part, side, view, label_en, label_ar, position) values
${rows}
on conflict (id) do update set layer = excluded.layer, part = excluded.part, side = excluded.side, view = excluded.view,
  label_en = excluded.label_en, label_ar = excluded.label_ar, position = excluded.position, retired_at = null;

-- check
select layer, count(*) from public.body_regions where retired_at is null group by 1 order by 1;
`;
fs.writeFileSync(path.join(__dirname, "..", "supabase", "migrations", "20261202000100_body_regions.sql"), sql);
console.log("regions:", R.list.length);
