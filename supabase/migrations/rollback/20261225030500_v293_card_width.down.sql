-- Rollback of 20261225030500_v293_card_width.sql: drops goals.card_width and projects.card_width. The widths set since
-- go-live are kept first in backup_20261225 (archive, never delete); the cards go back to the normal width.
create schema if not exists backup_20261225;
create table if not exists backup_20261225.v293_goal_card_width_undo as select id, card_width from public.goals where card_width is not null;
create table if not exists backup_20261225.v293_project_card_width_undo as select id, card_width from public.projects where card_width is not null;
alter table backup_20261225.v293_goal_card_width_undo enable row level security;
alter table backup_20261225.v293_project_card_width_undo enable row level security;
alter table public.goals drop constraint if exists goals_card_width_check;
alter table public.goals drop column if exists card_width;
alter table public.projects drop constraint if exists projects_card_width_check;
alter table public.projects drop column if exists card_width;
