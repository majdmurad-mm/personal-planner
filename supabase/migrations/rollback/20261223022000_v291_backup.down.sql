-- Rollback of 20261223022000_v291_backup.sql: nothing to undo in public. The backup schema backup_20261223 is kept on
-- purpose (archive, never delete). To restore one table by hand, for example location_visits:
--   begin; delete from public.location_visits; insert into public.location_visits select * from backup_20261223.location_visits; commit;
select 'backup_20261223 kept' as note;
