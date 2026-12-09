-- Rollback of 20261229070000_v299_backup.sql: nothing to undo in public. The backup schema backup_20261229 is kept on
-- purpose (archive, never delete). To restore one table by hand, for example fin_transactions:
--   begin; delete from public.fin_transactions; insert into public.fin_transactions select * from backup_20261229.fin_transactions; commit;
select 'backup_20261229 kept' as note;
