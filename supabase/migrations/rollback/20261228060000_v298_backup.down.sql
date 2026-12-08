-- Rollback of 20261228060000_v298_backup.sql: nothing to undo in public. The backup schema backup_20261228 is kept on
-- purpose (archive, never delete). To restore one table by hand, for example comm_accounts:
--   begin; delete from public.comm_accounts; insert into public.comm_accounts select * from backup_20261228.comm_accounts; commit;
-- (comm_accounts gained columns in the next file: name the old columns when restoring after that file ran.)
select 'backup_20261228 kept' as note;
