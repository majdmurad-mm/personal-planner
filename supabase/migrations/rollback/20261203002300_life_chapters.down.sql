-- Rollback of 20261203002300_life_chapters.sql. The table moves into rollback_20261203 (kept, rows included).
-- Run the 002400 rollback first: milestones reference chapters.
create schema if not exists rollback_20261203;
revoke all on schema rollback_20261203 from public, anon, authenticated;
do $$ begin
  if to_regclass('public.life_chapters') is not null and to_regclass('rollback_20261203.life_chapters') is null then
    drop trigger if exists log_activity on public.life_chapters;
    alter table public.life_chapters set schema rollback_20261203;
  end if;
end $$;
