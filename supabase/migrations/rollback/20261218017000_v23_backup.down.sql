-- Rollback of 20261218017000_v23_backup.sql. The backup schema is kept on purpose (it is the way back for the
-- other V2.3 migrations). To remove it once V2.3 is settled:
--   drop schema backup_20261218 cascade;
select 'backup_20261218 kept' as note;
