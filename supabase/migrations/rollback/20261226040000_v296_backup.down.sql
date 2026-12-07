-- Rollback of 20261226040000_v296_backup.sql: nothing to undo in public. The backup schema backup_20261226 is kept on
-- purpose (archive, never delete). To restore one table by hand, for example gps_pings:
--   begin; delete from public.gps_pings; insert into public.gps_pings select * from backup_20261226.gps_pings; commit;
select 'backup_20261226 kept' as note;
