-- Rollback of 20261204003200_pillar_links.sql. The links are copied into rollback_20261204 first, then the
-- indexes and columns are removed. The old area text was never changed.
create schema if not exists rollback_20261204;
revoke all on schema rollback_20261204 from public, anon, authenticated;
do $$ declare t text; begin
  foreach t in array array['goals', 'projects', 'actions', 'events', 'journal'] loop
    if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = t and column_name = 'pillar') then
      if to_regclass('rollback_20261204.' || t || '_pillars') is null then
        execute format('create table rollback_20261204.%I as select id, pillar, second_pillars from public.%I where pillar is not null or second_pillars <> ''{}''', t || '_pillars', t);
        execute format('alter table rollback_20261204.%I enable row level security', t || '_pillars');
      end if;
      execute format('drop index if exists public.%I', t || '_pillar');
      execute format('alter table public.%I drop column if exists pillar, drop column if exists second_pillars', t);
    end if;
  end loop;
end $$;
drop function if exists public.pillars_from_areas(jsonb, boolean, text);
