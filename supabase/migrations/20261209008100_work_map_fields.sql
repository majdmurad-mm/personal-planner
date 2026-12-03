-- 20261209008100_work_map_fields.sql
-- Work redesign (mind map):
--   * goals.colour: the goal's identity colour on the Work map (#RRGGBB). Its projects, lines and task cards share it.
--   * goals.map_icon, projects.map_icon: the icon on the Work map: a key from the Work icon set (work/icons.js), or an
--     uploaded image "upload:<path in the work-icons bucket>". Empty = an automatic monogram (goals) or a default icon.
--     (The older `icon` column stays as it is: older views use it for their own pictures.)
--   * goals.map_pos, projects.map_pos: where the owner dragged a node on the map ({"x":…, "y":…}); empty = automatic.
--   * actions.status: 'open' or 'waiting' (done stays the done flag). Waiting becomes a real status: tasks whose title
--     starts with "Waiting" move to it; their titles stay as they are.
-- Safe to re-run.
-- Rollback: supabase/migrations/rollback/20261209008100_work_map_fields.down.sql
alter table public.goals add column if not exists colour text;
alter table public.goals add column if not exists map_icon text;
alter table public.goals add column if not exists map_pos jsonb;
alter table public.projects add column if not exists map_icon text;
alter table public.projects add column if not exists map_pos jsonb;
alter table public.actions add column if not exists status text;
alter table public.goals drop constraint if exists goals_colour_check;
alter table public.goals add constraint goals_colour_check check (colour is null or colour ~ '^#[0-9A-Fa-f]{6}$');
alter table public.goals drop constraint if exists goals_map_icon_check;
alter table public.goals add constraint goals_map_icon_check check (map_icon is null or length(map_icon) <= 300);
alter table public.projects drop constraint if exists projects_map_icon_check;
alter table public.projects add constraint projects_map_icon_check check (map_icon is null or length(map_icon) <= 300);
alter table public.actions drop constraint if exists actions_status_check;
alter table public.actions add constraint actions_status_check check (status is null or status in ('open', 'waiting'));
-- "Waiting…" titles → the waiting status (the title is kept)
update public.actions set status = 'waiting' where status is null and title ~* '^\s*waiting';
-- check (counts only)
select (select count(*) from public.actions where status = 'waiting') as waiting_tasks,
       (select count(*) from public.goals where colour is not null) as goals_with_colour;
