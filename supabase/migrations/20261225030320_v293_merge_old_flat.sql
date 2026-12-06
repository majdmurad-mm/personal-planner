-- 20261225030320_v293_merge_old_flat.sql
-- Planner V2.9.3, ONE-TIME DATA CHANGE (owner-approved in the brief, section 4). Run AFTER 20261225030310_v293_place_merge.
-- PLACE NAMES REDACTED: the repository is public, so the three names below are placeholders. The owner's real names
-- (the saved old-flat place, the street the auto places are named after, and the west auto place's label) were typed
-- in the SQL editor when this ran on 6 Dec 2026. To re-run, put them back in the three constants first.
-- The west auto place on the Places list is the owner's old flat: it is folded into the saved old-flat place exactly
-- like the place tool's action merge does it:
--   * the saved place gets a merged_from entry with the cluster's ~100 m cells, so all its stays (and future ones there)
--     count as the old flat on the Places page, the Day page and in the connector
--   * the cluster's cached cells (location_names) are archived for it: merged_into = the saved place, merged_at = now
-- By names only. The cluster is found the way the Places list finds it (_shared/places.js P.known): stays that do not
-- already belong to a saved place (a home reaches 120 m, other places 75 m), named after that street by their own
-- cell's cached name (else the nearest cached name within 250 m), grouped into places 150 m apart; "west" is the more
-- western of the two biggest groups. Guard: the west group must have 25–70 visits (about 41 expected), else nothing
-- changes and the error says what was found.
-- Check, NOT merged: whether the east auto place lies within 220 m of the saved place (yes/no and metres only).
-- Prints: result, visits moved, hours moved, cells archived, the east check. No coordinates are printed.
-- Safe to re-run: a second run finds the entry and says "already merged" (nothing changes).
-- Rollback: supabase/migrations/rollback/20261225030320_v293_merge_old_flat.down.sql
create or replace function pg_temp.v293_m(a1 float8, o1 float8, a2 float8, o2 float8) returns float8 language sql immutable as
  $f$ select sqrt(power((o2 - o1) * pi() / 180 * cos((a1 + a2) / 2 * pi() / 180), 2) + power((a2 - a1) * pi() / 180, 2)) * 6371000 $f$;
create temp table if not exists v293_flat_result (result text, visits_moved int, hours_moved numeric, cells_archived int, east_within_220m text, east_distance_m int, note text);
truncate v293_flat_result;
do $$
declare
  tname constant text := '<saved old-flat place name>';
  rd constant text := '<street name>';
  label constant text := '<street name> (west)';
  tgt record; n_t int; prev jsonb; w record; e record; sizes text; cells int := 0; e_m numeric;
begin
  select count(*) into n_t from public.points_of_interest where name = tname and archived_at is null;
  if n_t <> 1 then raise exception 'V2.9.3 old flat merge: expected one saved place "%", found %. Nothing changed.', tname, n_t; end if;
  select id, user_id, lat, lng, merged_from into tgt from public.points_of_interest where name = tname and archived_at is null;
  select x.v into prev from jsonb_array_elements(coalesce(tgt.merged_from, '[]'::jsonb)) as x(v) where x.v->>'name' = label limit 1;

  -- every stay, with its ~100 m cell (the same key as PPPlaces.key: lat and lng to 3 decimals)
  drop table if exists v293_vis;
  create temp table v293_vis as
    select v.lat, v.lng, v.start_time, extract(epoch from (v.end_time - v.start_time)) / 3600.0 as h,
           round(v.lat::numeric, 3)::text || ',' || round(v.lng::numeric, 3)::text as key, null::text as nm
    from public.location_visits v where v.user_id = tgt.user_id and v.archived_at is null and v.lat is not null and v.lng is not null;
  -- stays that already belong to a saved place (a home 120 m, others 75 m) or to a merged cell are not part of it
  delete from v293_vis x where exists (
    select 1 from public.points_of_interest p where p.user_id = tgt.user_id and p.archived_at is null and p.lat is not null and p.lng is not null
      and pg_temp.v293_m(x.lat, x.lng, p.lat, p.lng) <= case when p.category = 'home' or p.name ~* '(\mhome\M|zuhause|\mflat\M|wohnung)' then 120 else 75 end);
  delete from v293_vis x where exists (select 1 from public.location_names n where n.user_id = tgt.user_id and n.key = x.key and n.merged_into is not null);
  -- the name of each stay: its own cell's cached name, else the nearest cached name within 250 m
  update v293_vis x set nm = coalesce(n.name, n.area, n.city) from public.location_names n
    where n.user_id = tgt.user_id and n.key = x.key and coalesce(n.name, n.area, n.city) is not null;
  update v293_vis x set nm = (select coalesce(n.name, n.area, n.city) from public.location_names n
      where n.user_id = tgt.user_id and coalesce(n.name, n.area, n.city) is not null
        and n.lat between x.lat - 0.003 and x.lat + 0.003 and n.lng between x.lng - 0.005 and x.lng + 0.005
        and pg_temp.v293_m(x.lat, x.lng, n.lat, n.lng) <= 250
      order by pg_temp.v293_m(x.lat, x.lng, n.lat, n.lng) limit 1)
    where x.nm is null;
  delete from v293_vis where nm is distinct from rd;
  -- group the cells into places 150 m apart
  drop table if exists v293_cells;
  create temp table v293_cells as select key, split_part(key, ',', 1)::float8 as la, split_part(key, ',', 2)::float8 as lo from v293_vis group by key;
  drop table if exists v293_groups;
  create temp table v293_groups as
    with recursive edges as (select a.key as k1, b.key as k2 from v293_cells a join v293_cells b on pg_temp.v293_m(a.la, a.lo, b.la, b.lo) <= 150),
    r(k, root) as (select key, key from v293_cells union select edges.k2, r.root from r join edges on edges.k1 = r.k),
    comp as (select k, min(root) as root from r group by k)
    select c.root, count(*)::int as n, sum(v.h) as h, avg(v.lat) as la, avg(v.lng) as lo, array_agg(distinct v.key) as keys,
           min((v.start_time at time zone 'Europe/Berlin')::date) as first_day, max((v.start_time at time zone 'Europe/Berlin')::date) as last_day
    from v293_vis v join comp c on c.k = v.key group by c.root;
  select string_agg(n || ' visits / ' || round(h) || ' h', '; ' order by n desc) into sizes from v293_groups;

  if prev is not null then
    select * into e from v293_groups order by n desc limit 1;
    e_m := case when e.root is null then null else pg_temp.v293_m(e.la, e.lo, tgt.lat, tgt.lng) end;
    insert into v293_flat_result values ('already merged', (prev->>'visits')::int, (prev->>'hours')::numeric, 0,
      case when e_m is null then 'no east group found' when e_m <= 220 then 'yes' else 'no' end, round(e_m)::int, 'nothing changed; merged at ' || coalesce(prev->>'at', '?'));
    return;
  end if;

  if (select count(*) from v293_groups where n >= 2) < 2 then
    raise exception 'V2.9.3 old flat merge: expected two "%" places (west and east), found: %. Nothing changed.', rd, coalesce(sizes, 'none');
  end if;
  select * into w from (select * from v293_groups where n >= 2 order by n desc limit 2) t order by lo asc limit 1;
  select * into e from (select * from v293_groups where n >= 2 order by n desc limit 2) t order by lo desc limit 1;
  if w.n < 25 or w.n > 70 then
    raise exception 'V2.9.3 old flat merge: the west group has % visits (about 41 expected); groups: %. Nothing changed.', w.n, sizes;
  end if;

  update public.points_of_interest set merged_from = coalesce(merged_from, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
      'kind', 'cluster', 'name', label, 'keys', to_jsonb(w.keys), 'visits', w.n, 'hours', round(w.h::numeric, 1),
      'first', w.first_day, 'last', w.last_day, 'at', now(), 'by', 'migration 20261225030320'))
    where id = tgt.id;
  update public.location_names set merged_into = tgt.id, merged_at = now()
    where user_id = tgt.user_id and key = any (w.keys) and merged_into is null;
  get diagnostics cells = row_count;
  e_m := pg_temp.v293_m(e.la, e.lo, tgt.lat, tgt.lng);
  insert into v293_flat_result values ('merged', w.n, round(w.h::numeric, 1), cells, case when e_m <= 220 then 'yes' else 'no' end, round(e_m)::int,
    'east (' || e.n || ' visits) checked, not merged; all groups: ' || sizes);
end $$;
select * from v293_flat_result;
