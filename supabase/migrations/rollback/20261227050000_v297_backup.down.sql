-- Rollback of 20261227050000_v297_backup.sql: nothing to undo in public. The backup schema backup_20261227 is kept on
-- purpose (archive, never delete). To restore one table by hand, for example pillar_scores:
--   begin; delete from public.pillar_scores; insert into public.pillar_scores select * from backup_20261227.pillar_scores; commit;
select 'backup_20261227 kept' as note;
