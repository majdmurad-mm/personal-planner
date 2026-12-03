-- Rollback of 20261205004300_links.sql. Run the 004600 rollback first (the view reads this table).
-- The table moves into rollback_20261205 (kept, rows included).
create schema if not exists rollback_20261205;
revoke all on schema rollback_20261205 from public, anon, authenticated;
do $$ begin
  if to_regclass('public.links') is not null and to_regclass('rollback_20261205.links') is null then
    drop trigger if exists log_activity on public.links;
    alter table public.links set schema rollback_20261205;
  end if;
end $$;
comment on column public.fin_transactions.project_id is null;
