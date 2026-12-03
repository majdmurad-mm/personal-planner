-- Rollback of 20261203002100_actions_done_at.sql. The done_at values are copied into rollback_20261203 first,
-- then the trigger, index and column are removed.
create schema if not exists rollback_20261203;
revoke all on schema rollback_20261203 from public, anon, authenticated;
do $$ begin
  if to_regclass('rollback_20261203.actions_done_at') is null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'actions' and column_name = 'done_at') then
    create table rollback_20261203.actions_done_at as select id, done_at from public.actions where done_at is not null;
    alter table rollback_20261203.actions_done_at enable row level security;
  end if;
end $$;
drop trigger if exists time_actions_done_at on public.actions;
drop function if exists public.time_actions_done_at();
drop index if exists public.actions_user_done_at;
alter table public.actions drop column if exists done_at;
