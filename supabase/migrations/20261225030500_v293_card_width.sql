-- 20261225030500_v293_card_width.sql
-- Planner V2.9.3, Work and Admin trees. Run after 20261225030000_v293_backup.sql. Safe to re-run.
--   * goals.card_width and projects.card_width: the width (px) the owner gave a goal or project card in the trees
--     (Work, Admin › Projects, Admin › Everything; shared/tree.js) by dragging its edge, or by voice (wider, narrower,
--     normal). Empty means the normal width. Stored on the row, so it is the same on every device.
--   * No data is changed.
-- Rollback: supabase/migrations/rollback/20261225030500_v293_card_width.down.sql
alter table public.goals add column if not exists card_width integer;
alter table public.projects add column if not exists card_width integer;
alter table public.goals drop constraint if exists goals_card_width_check;
alter table public.goals add constraint goals_card_width_check check (card_width is null or card_width between 160 and 1200);
alter table public.projects drop constraint if exists projects_card_width_check;
alter table public.projects add constraint projects_card_width_check check (card_width is null or card_width between 160 and 1200);
comment on column public.goals.card_width is 'V2.9.3: the goal card''s width in px in the trees (160-1200); null = the normal width';
comment on column public.projects.card_width is 'V2.9.3: the project card''s width in px in the trees (160-1200); null = the normal width';
select (select count(*) from public.goals where card_width is not null) as goals_with_width,
       (select count(*) from public.projects where card_width is not null) as projects_with_width;
