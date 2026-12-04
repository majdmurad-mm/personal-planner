-- Rollback of 20261217016200_people_score_calculated.sql. Rows cleared to 'calculated' are listed in
-- backup_20261217.people_calculated_rolled_back, set back to source null (closeness stays null: "not placed yet"),
-- and the check goes back to its three values.
create schema if not exists backup_20261217;
drop table if exists backup_20261217.people_calculated_rolled_back;
create table backup_20261217.people_calculated_rolled_back as select id, closeness, closeness_source, closeness_set_at from public.people where closeness_source = 'calculated';
alter table backup_20261217.people_calculated_rolled_back enable row level security;
update public.people set closeness_source = null where closeness_source = 'calculated';
alter table public.people drop constraint if exists people_closeness_source_check;
alter table public.people add constraint people_closeness_source_check check (closeness_source is null or closeness_source in ('owner', 'from_circle', 'claude'));
