-- Rollback of 20261215014300_habits_purge.sql: every habit, its tick list and its ticks come back from backup_20261215,
-- ids kept. The backup was taken before the Admin rename, so a habit's old pillar value "planner" is restored as
-- "admin" (and in second_pillars too). Rows that exist again (for example a habit re-added with the same id) are skipped.
-- (The dated file export backups/habits-backup-2026-12-04.sql restores the same rows, already with "admin".)
insert into public.tracker_variables select * from backup_20261215.tracker_variables b where b.id in (select tracker_variable_id from backup_20261215.habits) on conflict (id) do nothing;
drop table if exists pg_temp.habits_back;
create temp table habits_back as select * from backup_20261215.habits;
update habits_back set pillar = 'admin' where pillar = 'planner';
update habits_back set second_pillars = array_replace(second_pillars, 'planner', 'admin') where 'planner' = any(second_pillars);
insert into public.habits select * from habits_back on conflict (id) do nothing;
insert into public.tracker_entries select * from backup_20261215.tracker_entries b where b.variable_id in (select tracker_variable_id from backup_20261215.habits) on conflict (id) do nothing;
select (select count(*) from public.habits) habits, (select count(*) from public.tracker_entries where variable_id in (select tracker_variable_id from backup_20261215.habits)) ticks;
