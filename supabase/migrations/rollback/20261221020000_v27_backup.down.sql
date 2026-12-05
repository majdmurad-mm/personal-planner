-- Rollback of 20261221020000_v27_backup.sql: nothing to undo in public. The schema backup_20261221 is kept on purpose
-- (it is the restore point for 20261221020100). Drop it by hand once V2.7 has settled:
--   drop schema backup_20261221 cascade;
select 'backup_20261221 kept' as note;
