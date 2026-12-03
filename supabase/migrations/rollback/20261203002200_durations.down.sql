-- Rollback of 20261203002200_durations.sql. The duration_source values are copied into rollback_20261203 first.
-- Durations that were filled in from a default are emptied again (they were empty before); durations that
-- were set by someone are left alone. Then the triggers, the constraint and the column are removed.
create schema if not exists rollback_20261203;
revoke all on schema rollback_20261203 from public, anon, authenticated;
do $$ declare t text; begin
  foreach t in array array['actions', 'events', 'habits'] loop
    if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = t and column_name = 'duration_source') then
      if to_regclass('rollback_20261203.' || t || '_duration_source') is null then
        execute format('create table rollback_20261203.%I as select id, duration_minutes, duration_source from public.%I', t || '_duration_source', t);
        execute format('alter table rollback_20261203.%I enable row level security', t || '_duration_source');
      end if;
      execute format('drop trigger if exists time_duration_fill on public.%I', t);
      execute format('update public.%I set duration_minutes = null where duration_source = ''default''', t);
      execute format('alter table public.%I drop constraint if exists %I', t, t || '_duration_source_check');
      execute format('alter table public.%I drop column if exists duration_source', t);
    end if;
  end loop;
end $$;
drop function if exists public.time_duration_fill();
-- time_default_minutes() is dropped by the 002600 rollback's dependants first; drop it here if nothing uses it.
drop function if exists public.time_default_minutes(text);
