-- 20261216015300_done_date_backfill.sql
-- Last edits, step 3: one task was ticked two days after it was done, so it showed on the day it was ticked.
-- Its done date is set to the day it was really done (2026-12-02, noon Berlin). Only this row, only if it is done.
-- Safe to re-run. Rollback: supabase/migrations/rollback/20261216015300_done_date_backfill.down.sql (from backup_20261216)
update public.actions set done_at = '2026-12-02T11:00:00Z'
where id = '9bd13f1a-ef03-4abd-893a-893d76404029' and done = true;
select id, done, done_at, date from public.actions where id = '9bd13f1a-ef03-4abd-893a-893d76404029';
