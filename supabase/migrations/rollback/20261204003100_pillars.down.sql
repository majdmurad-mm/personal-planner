-- Rollback of 20261204003100_pillars.sql. Run the 003200 rollback first (the links point at this table).
-- The table moves into rollback_20261204 (kept); the two reading functions are removed.
create schema if not exists rollback_20261204;
revoke all on schema rollback_20261204 from public, anon, authenticated;
do $$ begin
  if to_regclass('public.pillars') is not null and to_regclass('rollback_20261204.pillars') is null then
    alter table public.pillars set schema rollback_20261204;
  end if;
end $$;
drop function if exists public.pillar_of(text, text);
drop function if exists public.pillar_from_area(text);
