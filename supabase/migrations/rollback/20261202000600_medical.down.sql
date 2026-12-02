-- Rollback of 20261202000600_medical.sql. Both tables move into rollback_20261202 (kept), links first.
create schema if not exists rollback_20261202;
revoke all on schema rollback_20261202 from public, anon, authenticated;
do $$ begin
  if to_regclass('public.health_doc_links') is not null and to_regclass('rollback_20261202.health_doc_links') is null then
    alter table public.health_doc_links set schema rollback_20261202;
  end if;
  if to_regclass('public.health_appointments') is not null and to_regclass('rollback_20261202.health_appointments') is null then
    alter table public.health_appointments set schema rollback_20261202;
  end if;
end $$;
