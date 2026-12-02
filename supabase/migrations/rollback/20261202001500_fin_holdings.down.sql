-- Rollback of 20261202001500_fin_holdings.sql. The table moves into rollback_20261202 (kept). The holdings are
-- also still inside fin_balances.details where push_finance put them.
create schema if not exists rollback_20261202;
revoke all on schema rollback_20261202 from public, anon, authenticated;
do $$ begin
  if to_regclass('public.fin_holdings') is not null and to_regclass('rollback_20261202.fin_holdings') is null then
    alter table public.fin_holdings set schema rollback_20261202;
  end if;
end $$;
