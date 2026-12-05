-- Rollback of 20261219018000_v24_backup.sql. The backup schema is kept on purpose (it is the way back for the other
-- V2.4 migrations). To remove it once V2.4 is settled:
--   drop schema backup_20261219 cascade;
select 'backup_20261219 kept' as note;
