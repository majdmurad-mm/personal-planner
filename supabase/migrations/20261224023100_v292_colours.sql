-- 20261224023100_v292_colours.sql
-- Planner V2.9.2: one colour system on the Life timeline. Run after 20261224022900_v292_backup.sql (the backup of
-- life_chapters, milestones and planner_settings). Safe to re-run. Changes no existing values.
--   * life_chapters.colour already exists (text, since 20261203002300); from now on it holds a "#rrggbb" the connector
--     resolved from a colour name or hex. It is now also drawn and returned.
--   * life_chapters.subtype: school, university or course, for education chapters (default colours: school light
--     orange #F2B05E, university purple #8B6FD6, course teal #3A9E95, used when the chapter has no colour of its own).
--   * milestones.colour: a milestone's own colour ("#rrggbb"), null = its line's colour.
--   * planner_settings.life_row_tints (jsonb): per Life timeline row an override { input, hex } for the light band
--     behind it; empty = the pillar tints. life_lane_colours (since 20261216015200) now also takes sub-line keys
--     (places.trips, people.friends, work.personal …).
--   * No data remap: the line keys stay (people.main is now labelled Relationships, people.friends Friends,
--     people.family Family; work.personal is a new key, Personal projects, for projects outside the Work pillar).
-- Rollback: supabase/migrations/rollback/20261224023100_v292_colours.down.sql
alter table public.life_chapters add column if not exists subtype text;
alter table public.life_chapters drop constraint if exists life_chapters_subtype_check;
alter table public.life_chapters add constraint life_chapters_subtype_check check (subtype is null or subtype in ('school', 'university', 'course'));
alter table public.life_chapters drop constraint if exists life_chapters_colour_check;
alter table public.life_chapters add constraint life_chapters_colour_check check (colour is null or colour ~ '^#[0-9A-Fa-f]{6}$') not valid;
alter table public.milestones add column if not exists colour text;
alter table public.milestones drop constraint if exists milestones_colour_check;
alter table public.milestones add constraint milestones_colour_check check (colour is null or colour ~ '^#[0-9A-Fa-f]{6}$');
alter table public.planner_settings add column if not exists life_row_tints jsonb not null default '{}'::jsonb;
select (select count(*) from public.life_chapters where colour is not null) chapters_with_colour,
       (select count(*) from public.life_chapters where kind = 'education') education_chapters;
