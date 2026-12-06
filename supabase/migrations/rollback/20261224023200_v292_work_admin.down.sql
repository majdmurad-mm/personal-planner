-- Rollback of 20261224023200_v292_work_admin.sql: drops projects.colour (any colour set by voice is lost; the backup
-- schema backup_20261224 does not hold it, because the column did not exist then). goals.colour is left as it is.
-- keep project colours set since go-live before the column goes (archive, never delete)
create schema if not exists backup_20261224;
create table if not exists backup_20261224.v292_project_colours_undo as select id, colour from public.projects where colour is not null;
alter table backup_20261224.v292_project_colours_undo enable row level security;
alter table public.projects drop constraint if exists projects_colour_check;
alter table public.projects drop column if exists colour;
