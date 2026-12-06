-- Rollback of 20261224022900_v292_backup.sql: nothing to undo in public. The backup schema backup_20261224 is kept on
-- purpose (archive, never delete). To restore one table by hand, for example location_visits:
--   begin; delete from public.location_visits; insert into public.location_visits select * from backup_20261224.location_visits; commit;
select 'backup_20261224 kept' as note;
