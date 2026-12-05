-- 20261221020100_v27_durations.sql
-- Planner V2.7: a milestone can last. Any point on the Life timeline (a Spirit high or low, a trip, a health or work
-- moment) becomes a stretch with an end date, or stays open while it is still going.
--   milestones.until            the last day of the stretch (null = a point), stored like a date
--   milestones.until_precision  day, month or year (the same rules as the start date)
--   milestones.ongoing          true = still going: the stretch runs to today (until stays null)
-- Edits are kept in activity_log by the existing log_activity trigger on milestones, so each change can be undone.
-- Backfill (owner-approved in the brief), applied on production from data/private/v27/ (not in this public repo: it
-- names dates and people): every trip from the location history gets until = its last day; two Spirit lows of one
-- hard time become one continuous stretch, the second one ongoing; one milestone moves to the People row.
-- Ids only, no coordinates. Safe to re-run. Rollback: supabase/migrations/rollback/20261221020100_v27_durations.down.sql
alter table public.milestones add column if not exists until date;
alter table public.milestones add column if not exists until_precision text;
alter table public.milestones add column if not exists ongoing boolean not null default false;
alter table public.milestones drop constraint if exists milestones_until_precision_check;
alter table public.milestones add constraint milestones_until_precision_check check (until_precision is null or until_precision = any (array['day', 'month', 'year']));
-- an ongoing stretch has no end; a stretch never ends before it starts
alter table public.milestones drop constraint if exists milestones_until_check;
alter table public.milestones add constraint milestones_until_check check (
  (not ongoing or until is null) and (until is null or until >= coalesce(date, make_date(coalesce(year, 1900), coalesce(month, 1), 1))));

select (select count(*) from public.milestones where until is not null and archived_at is null) as stretches,
       (select count(*) from public.milestones where ongoing and archived_at is null) as ongoing;
