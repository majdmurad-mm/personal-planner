-- 20261203002200_durations.sql
-- Planner V2 step 3 (Time): every task, event and habit has a duration, and it says where the duration came from.
--   * duration_source: 'set' (a person or Claude gave it), 'default' (filled in from the defaults below),
--     'logged' (measured, reserved for tracked time).
--   * Existing durations are never changed; they are marked 'set'.
--   * Missing durations get the default for their kind and are marked 'default':
--       task 30 min · deadline 30 min · block 60 min · event 60 min · habit 15 min
--     (the same lengths the Command Center already draws for an item without a duration).
--   * All-day items keep no duration: they are not counted as hours.
--   * A trigger does the same for new rows, and flips 'default' to 'set' when someone changes the minutes.
-- Safe to re-run.
-- Rollback: supabase/migrations/rollback/20261203002200_durations.down.sql

create or replace function public.time_default_minutes(kind text) returns int language sql immutable set search_path = '' as $$
  select case lower(coalesce(kind, 'task')) when 'event' then 60 when 'block' then 60 when 'habit' then 15 else 30 end
$$;

alter table public.actions add column if not exists duration_source text;
alter table public.events  add column if not exists duration_source text;
alter table public.habits  add column if not exists duration_source text;
do $$ declare t text; begin
  foreach t in array array['actions', 'events', 'habits'] loop
    execute format('alter table public.%I drop constraint if exists %I', t, t || '_duration_source_check');
    execute format('alter table public.%I add constraint %I check (duration_source is null or duration_source in (''set'', ''default'', ''logged''))', t, t || '_duration_source_check');
  end loop;
end $$;

update public.actions set duration_source = 'set' where duration_minutes is not null and duration_source is null;
update public.events  set duration_source = 'set' where duration_minutes is not null and duration_source is null;
update public.habits  set duration_source = 'set' where duration_minutes is not null and duration_source is null;

update public.actions set duration_minutes = public.time_default_minutes(coalesce(kind, 'task')), duration_source = 'default' where duration_minutes is null and not coalesce(all_day, false);
update public.events  set duration_minutes = public.time_default_minutes('event'), duration_source = 'default' where duration_minutes is null and not coalesce(all_day, false);
update public.habits  set duration_minutes = public.time_default_minutes('habit'), duration_source = 'default' where duration_minutes is null;

-- One trigger function for the three tables; the kind comes from the row (actions.kind) or the table.
create or replace function public.time_duration_fill() returns trigger language plpgsql set search_path = '' as $$
declare
  j jsonb := to_jsonb(new);
  k text := case tg_table_name when 'events' then 'event' when 'habits' then 'habit' else coalesce(j->>'kind', 'task') end;
  all_day boolean := coalesce((j->>'all_day')::boolean, false);
begin
  if new.duration_minutes is null then
    if all_day then new.duration_source := null;
    else new.duration_minutes := public.time_default_minutes(k); new.duration_source := 'default';
    end if;
  elsif tg_op = 'INSERT' then
    new.duration_source := coalesce(new.duration_source, 'set');
  elsif new.duration_minutes is distinct from old.duration_minutes and new.duration_source is not distinct from old.duration_source then
    new.duration_source := 'set';
  elsif new.duration_source is null then
    new.duration_source := 'set';
  end if;
  return new;
end $$;
do $$ declare t text; begin
  foreach t in array array['actions', 'events', 'habits'] loop
    execute format('drop trigger if exists time_duration_fill on public.%I', t);
    execute format('create trigger time_duration_fill before insert or update on public.%I for each row execute function public.time_duration_fill()', t);
  end loop;
end $$;

-- check (counts only)
select 'actions' as table_name, duration_source, count(*) from public.actions group by 2
union all select 'events', duration_source, count(*) from public.events group by 2
union all select 'habits', duration_source, count(*) from public.habits group by 2
order by 1, 2;
