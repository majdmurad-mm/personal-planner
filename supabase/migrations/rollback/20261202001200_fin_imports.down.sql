-- Rollback of 20261202001200_fin_imports.sql. Run AFTER rolling back 001300 and 001500 (they point here).
-- The balance readings' import links are copied into rollback_20261202 first, then the column is removed and the
-- table moves into rollback_20261202 (kept).
create schema if not exists rollback_20261202;
revoke all on schema rollback_20261202 from public, anon, authenticated;
do $$ begin
  if to_regclass('rollback_20261202.fin_balances_import_links') is null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'fin_balances' and column_name = 'import_id') then
    create table rollback_20261202.fin_balances_import_links as select id, import_id from public.fin_balances where import_id is not null;
    alter table rollback_20261202.fin_balances_import_links enable row level security;
  end if;
end $$;
alter table public.fin_balances drop column if exists import_id;
do $$ begin
  if to_regclass('public.fin_imports') is not null and to_regclass('rollback_20261202.fin_imports') is null then
    alter table public.fin_imports set schema rollback_20261202;
  end if;
end $$;
