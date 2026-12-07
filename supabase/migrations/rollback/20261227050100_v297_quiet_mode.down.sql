-- Rollback of 20261227050100_v297_quiet_mode.sql. The column is kept (the V2.9.6 code ignores it); Quiet mode is set off.
-- To put the daily scores back as they were before the backfill:
--   begin; delete from public.pillar_scores where date <= '2026-12-07';
--   insert into public.pillar_scores select * from backup_20261227.pillar_scores; commit;
update public.planner_settings set quiet_mode = false where quiet_mode;
select 'quiet mode off; column kept' as note;
