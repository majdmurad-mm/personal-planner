-- Rollback of 20261202000000_health_backup.sql
-- The backup changes nothing in public, so there is nothing to undo. The backup schema is KEPT on purpose
-- (archive, never delete). Remove it only after the owner approves, with:
--   drop schema backup_20261202 cascade;
select 'nothing to roll back; backup_20261202 kept' as result;
