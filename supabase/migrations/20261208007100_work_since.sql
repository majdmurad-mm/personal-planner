-- 20261208007100_work_since.sql
-- Time redesign step 1 ("My week"): from which day the work block counts as work hours in the past.
--   * work_since: optional. Empty = the block counts from the start of the ongoing work chapter on the timeline,
--     or from the day the work hours were set when there is no such chapter. Nothing before it is counted.
-- The work block itself counts only when work_source = 'set' (the owner gave the hours); 'default' is not drawn.
-- No row is written here. Safe to re-run.
-- Rollback: supabase/migrations/rollback/20261208007100_work_since.down.sql
alter table public.planner_settings add column if not exists work_since date;
-- check (counts only)
select count(*) as settings_rows, count(work_since) as with_work_since from public.planner_settings;
