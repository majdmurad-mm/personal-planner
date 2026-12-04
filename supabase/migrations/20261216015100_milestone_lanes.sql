-- 20261216015100_milestone_lanes.sql
-- Last edits, step 1: the Places lane shows only where the owner lived. Life events that sat on it (they were linked
-- to a place chapter) move by their kind:
--   * big life moments → kind spirit: hard ones below the Spirit baseline (direction low), high ones above (high),
--     the rest on the baseline. The move between places still shows as the switch between place chapters.
--   * study and work milestones stay education/work (Study and work lane); health ones stay health (Health lane).
-- Rows are picked by id only (no titles here: this repository is public). No event is added or deleted, no date
-- changes, chapter links stay. The list by title is kept privately, outside the repository.
-- Safe to re-run. Rollback: supabase/migrations/rollback/20261216015100_milestone_lanes.down.sql (from backup_20261216)
update public.milestones set kind = 'spirit', direction = null, strength = null
where archived_at is null and kind <> 'spirit'
  and (id::text like '52c30bcc%' or id::text like '4ea7387a%' or id::text like '5f675755%' or id::text like '87182697%' or id::text like '91558354%');
update public.milestones set kind = 'spirit', direction = 'low', strength = 2 where archived_at is null and id::text like '797e4e30%';
update public.milestones set kind = 'spirit', direction = 'low', strength = 3 where archived_at is null and id::text like '2345f70c%';
update public.milestones set kind = 'spirit', direction = 'high', strength = 2 where archived_at is null and id::text like '9bdbdc5a%';
select kind, direction, count(*) from public.milestones where archived_at is null and project_id is null group by kind, direction order by kind, direction;
