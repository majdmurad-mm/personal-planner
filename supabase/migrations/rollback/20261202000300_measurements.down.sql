-- Rollback of 20261202000300_measurements.sql. body_metrics and bp_readings were never changed.
-- Readings logged since the migration are kept: the table moves into rollback_20261202.
create schema if not exists rollback_20261202;
revoke all on schema rollback_20261202 from public, anon, authenticated;
do $$ begin
  if to_regclass('public.measurements') is not null and to_regclass('rollback_20261202.measurements') is null then
    alter table public.measurements set schema rollback_20261202;
  end if;
end $$;
