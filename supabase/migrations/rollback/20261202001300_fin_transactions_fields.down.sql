-- Rollback of 20261202001300_fin_transactions_fields.sql. The added columns' values are copied into
-- rollback_20261202 first, then the columns, constraint, indexes and trigger are removed.
create schema if not exists rollback_20261202;
revoke all on schema rollback_20261202 from public, anon, authenticated;
do $$ begin
  if to_regclass('rollback_20261202.fin_transactions_v2_columns') is null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'fin_transactions' and column_name = 'kind') then
    create table rollback_20261202.fin_transactions_v2_columns as select id, kind, import_id, project_id, note, updated_at from public.fin_transactions;
    alter table rollback_20261202.fin_transactions_v2_columns enable row level security;
  end if;
end $$;
drop trigger if exists log_activity on public.fin_transactions;
drop index if exists public.fin_transactions_user_date;
drop index if exists public.fin_transactions_to_check;
alter table public.fin_transactions drop constraint if exists fin_transactions_kind_check;
alter table public.fin_transactions drop column if exists kind, drop column if exists import_id, drop column if exists project_id, drop column if exists note, drop column if exists updated_at;
