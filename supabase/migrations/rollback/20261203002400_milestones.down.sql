-- Rollback of 20261203002400_milestones.sql. The table moves into rollback_20261203 (kept, rows included).
-- health_milestones was never changed.
create schema if not exists rollback_20261203;
revoke all on schema rollback_20261203 from public, anon, authenticated;
do $$ begin
  if to_regclass('public.milestones') is not null and to_regclass('rollback_20261203.milestones') is null then
    drop trigger if exists log_activity on public.milestones;
    alter table public.milestones set schema rollback_20261203;
  end if;
end $$;
