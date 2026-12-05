-- 20261220019100_v25_lines.sql
-- Planner V2.5: every chapter and milestone sits on a line of its Life timeline row; saved places have a category that
-- decides how a stay is labelled; trips from the location history are confirmed automatically (source 'location').
--   life_chapters.line, milestones.line   the sub-line key within the row, e.g. places.residence, places.trips,
--                                          work.main, work.courses, work.projects, people.main, people.friends,
--                                          people.family, health.main, spirit.main, spirit.experiences, money.main,
--                                          money.loans
--   milestones.source                      also 'location' (a trip found in the location history, confirmed)
--   points_of_interest.category            also home, work, sport, friends, shopping (with the liked-place categories)
--   location_visits.category               the category of the saved place the stay falls in (150 m), else null
-- Backfill (owner-approved in the brief): lines by kind; the move between two neighbourhoods sits on the residence
-- line; saved places get their categories; visits are re-labelled from the saved places.
-- Ids only, no coordinates. Safe to re-run. Rollback: supabase/migrations/rollback/20261220019100_v25_lines.down.sql
alter table public.life_chapters add column if not exists line text;
alter table public.milestones add column if not exists line text;
alter table public.location_visits add column if not exists category text;

alter table public.milestones drop constraint if exists milestones_source_check;
alter table public.milestones add constraint milestones_source_check check (source = any (array['me', 'claude', 'voice', 'proposed', 'health', 'location']));
alter table public.points_of_interest drop constraint if exists poi_category_check;
alter table public.points_of_interest add constraint poi_category_check check (category is null or category = any (array['home', 'work', 'sport', 'friends', 'shopping', 'cafe', 'restaurant', 'bar', 'club', 'cinema', 'park', 'shop', 'viewpoint', 'other']));

-- lines for chapters, by kind
update public.life_chapters set line = case kind when 'place' then 'places.residence' when 'education' then 'work.main' when 'work' then 'work.main'
  when 'relationship' then 'people.main' when 'money' then 'money.main' else 'spirit.main' end where line is null;
-- lines for milestones: trips, moves, then by kind
update public.milestones set line = case
    when legacy_table = 'location' then 'places.trips'
    when id = '4ea7387a-1739-4793-aa6b-8b4419d34c92' or kind = 'move' then 'places.residence'
    when kind = 'travel' then 'places.trips'
    when kind in ('education', 'work') then 'work.main'
    when kind = 'health' then 'health.main'
    when kind = 'money' then 'money.main'
    when kind = 'personal' then 'people.main'
    else 'spirit.main' end
  where line is null;
-- trips from the location history are confirmed
update public.milestones set source = 'location', updated_at = now() where legacy_table = 'location' and source = 'proposed';

-- Owner-specific data steps, applied on production from data/private/v25/ (not in this public repo, it names places
-- and dates): one city chapter split into its two neighbourhoods ("City · Part" titles, the existing chapter keeps its
-- id and becomes the first, one new chapter for the second, line places.residence), and two saved places given their
-- categories (home, and the gym as sport). The generic part:
update public.points_of_interest set category = 'home' where name = 'Home' and category is null and archived_at is null;

-- visits take the category of the saved place they fall in (within 150 m), else none (Google's guess is not a label)
update public.location_visits v set category = (
  select p.category from public.points_of_interest p
  where p.user_id = v.user_id and p.archived_at is null and p.category is not null
    and sqrt(power((v.lat - p.lat) * 111320, 2) + power((v.lng - p.lng) * 111320 * cos(radians(p.lat)), 2)) <= 150
  order by sqrt(power((v.lat - p.lat) * 111320, 2) + power((v.lng - p.lng) * 111320 * cos(radians(p.lat)), 2)) limit 1);

select (select count(*) from public.life_chapters where line is not null and archived_at is null) as chapters_on_lines,
       (select count(*) from public.milestones where line is not null and archived_at is null) as milestones_on_lines,
       (select count(*) from public.location_visits where category = 'sport') as gym_visits,
       (select count(*) from public.location_visits where semantic_type in ('WORK', 'INFERRED_WORK') and category is distinct from 'work') as google_work_not_work;
