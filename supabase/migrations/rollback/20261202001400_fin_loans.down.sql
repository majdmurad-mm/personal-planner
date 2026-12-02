-- Rollback of 20261202001400_fin_loans.sql. fin_loans moves into rollback_20261202 (kept); the aliases are copied
-- there before the column is removed. The terms are still in fin_accounts.details, which was never changed.
create schema if not exists rollback_20261202;
revoke all on schema rollback_20261202 from public, anon, authenticated;
do $$ begin
  if to_regclass('public.fin_loans') is not null and to_regclass('rollback_20261202.fin_loans') is null then
    alter table public.fin_loans set schema rollback_20261202;
  end if;
  if to_regclass('rollback_20261202.fin_accounts_aliases') is null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'fin_accounts' and column_name = 'aliases') then
    create table rollback_20261202.fin_accounts_aliases as select id, aliases from public.fin_accounts where cardinality(aliases) > 0;
    alter table rollback_20261202.fin_accounts_aliases enable row level security;
  end if;
end $$;
alter table public.fin_accounts drop column if exists aliases;
