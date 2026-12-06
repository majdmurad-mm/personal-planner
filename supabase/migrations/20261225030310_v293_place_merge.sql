-- 20261225030310_v293_place_merge.sql
-- Planner V2.9.3: places can be merged (place tool, action merge; _shared/places.js "MERGED PLACES").
--   points_of_interest.merged_from  jsonb list of what this saved place took in, so the stays there count as this place
--                                   from now on (also future stays): an auto place (its ~100 m cells) or a saved place
--   points_of_interest.merged_into  on an absorbed saved place (archived): the place it went into
--   location_names.merged_into      on the cells of a merged auto place: the saved place that took them in
--   location_names.merged_at        when (the cluster is archived this way; the cached name itself stays)
-- No visit is rewritten, nothing is deleted. Safe to re-run.
-- Rollback: supabase/migrations/rollback/20261225030310_v293_place_merge.down.sql
alter table public.points_of_interest add column if not exists merged_from jsonb;
alter table public.points_of_interest add column if not exists merged_into uuid;
alter table public.location_names add column if not exists merged_into uuid;
alter table public.location_names add column if not exists merged_at timestamptz;
alter table public.points_of_interest drop constraint if exists points_of_interest_merged_from_check;
alter table public.points_of_interest add constraint points_of_interest_merged_from_check check (merged_from is null or jsonb_typeof(merged_from) = 'array');
select (select count(*) from public.points_of_interest where merged_from is not null) as places_with_merges,
       (select count(*) from public.location_names where merged_into is not null) as merged_cells;
