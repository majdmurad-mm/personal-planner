-- 20261224023200_v292_work_admin.sql
-- Planner V2.9.2, Work and Admin. Run after 20261224022900_v292_backup.sql. Safe to re-run.
--   * projects.colour: a project's own colour in the trees (Work, Admin › Projects, Admin › Everything) and on the Work
--     timeline (#RRGGBB). Empty means its automatic shade, close to its goal's colour (computed in
--     supabase/functions/_shared/work.js, PPWork.colours). goals.colour already exists (20261209008100).
--   * Second pillars: projects.second_pillars and goals.second_pillars already exist (20261204003200); nothing to add.
--   * No data is changed. The old area → pillar reading, and "a project with no pillar goes to Admin", are computed in
--     code (PPWork.projectPillar), so no row is rewritten.
-- Rollback: supabase/migrations/rollback/20261224023200_v292_work_admin.down.sql
alter table public.projects add column if not exists colour text;
alter table public.projects drop constraint if exists projects_colour_check;
alter table public.projects add constraint projects_colour_check check (colour is null or colour ~ '^#[0-9A-Fa-f]{6}$');
comment on column public.projects.colour is 'V2.9.2: the project''s own colour (#RRGGBB) in the trees and the Work timeline; null = its automatic shade of the goal''s colour';
select (select count(*) from public.projects where colour is not null) as projects_with_colour,
       (select count(*) from public.goals where colour is not null) as goals_with_colour;
