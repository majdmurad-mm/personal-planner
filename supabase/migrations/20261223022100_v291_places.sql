-- 20261223022100_v291_places.sql
-- Planner V2.9.1, place names round two. Adds to the reverse-geocoding cache (location_names) the geocoder's class
-- (osm_class, e.g. "highway:residential", "railway:rail", "amenity:cafe") and a transit flag: a motorway, trunk road,
-- rail line or tunnel is a passing point, not a place (left out of "most visited"). Nothing is removed or rewritten.
-- Rollback: supabase/migrations/rollback/20261223022100_v291_places.down.sql
alter table public.location_names add column if not exists osm_class text;
alter table public.location_names add column if not exists transit boolean not null default false;
select count(*) as names, count(*) filter (where transit) as transit from public.location_names;
