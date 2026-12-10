-- Rollback of 20261230080000_v2910_backup.sql: nothing to undo in public. The backup schema backup_20261230 is kept on
-- purpose (archive, never delete). To restore one table by hand, for example fin_transactions:
--   begin; delete from public.fin_transactions; insert into public.fin_transactions select * from backup_20261230.fin_transactions; commit;
select 'backup_20261230 kept' as note;
