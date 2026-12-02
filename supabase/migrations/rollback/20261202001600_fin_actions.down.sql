-- Rollback of 20261202001600_fin_actions.sql. The table moves into rollback_20261202 (kept, statuses included).
create schema if not exists rollback_20261202;
revoke all on schema rollback_20261202 from public, anon, authenticated;
do $$ begin
  if to_regclass('public.fin_actions') is not null and to_regclass('rollback_20261202.fin_actions') is null then
    alter table public.fin_actions set schema rollback_20261202;
  end if;
end $$;
