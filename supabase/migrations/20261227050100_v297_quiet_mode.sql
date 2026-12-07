-- 20261227050100_v297_quiet_mode.sql
-- Planner V2.9.7 (DECISIONS.md "V2.9.7"). Run after 20261227050000_v297_backup.sql.
--   planner_settings.quiet_mode: the owner's Quiet mode switch (Settings). Off by default. Only this hides the numbers
--   of the pillar scores; a loss no longer does (PPScores, supabase/functions/_shared/scores.js).
--   The daily rows in pillar_scores that the old grief rule saved without numbers are recomputed by the app
--   (PPScores.backfill, run once by the owner's session after go-live); the old rows are in backup_20261227.pillar_scores.
-- Safe to re-run. Rollback: supabase/migrations/rollback/20261227050100_v297_quiet_mode.down.sql
alter table public.planner_settings add column if not exists quiet_mode boolean not null default false;
select count(*) as settings_rows, count(*) filter (where quiet_mode) as quiet_on from public.planner_settings;
