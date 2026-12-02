-- Rollback of 20261202001100_fin_categories.sql. The table moves into rollback_20261202 (kept, with any edits).
create schema if not exists rollback_20261202;
revoke all on schema rollback_20261202 from public, anon, authenticated;
do $$ begin
  if to_regclass('public.fin_categories') is not null and to_regclass('rollback_20261202.fin_categories') is null then
    alter table public.fin_categories set schema rollback_20261202;
  end if;
end $$;
