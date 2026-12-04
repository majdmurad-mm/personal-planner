-- Rollback of 20261216015300_done_date_backfill.sql: the done date goes back to what backup_20261216 holds.
update public.actions a set done_at = b.done_at from backup_20261216.actions b
where a.id = b.id and a.id = '9bd13f1a-ef03-4abd-893a-893d76404029';
select 'done_date_backfill rolled back' as note;
