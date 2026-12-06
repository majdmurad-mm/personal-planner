-- 20261225030300_v293_spirit_shape.sql
-- Planner V2.9.3: a Spirit stretch can fade or build instead of holding one height from start to end.
--   shape           flat (or null, the default: as before), fading (deepest or highest at its peak, easing back to the
--                   baseline by its end) or building (rising towards its peak, or its end)
--   peak            optional day between start and end (a month or a year is stored as its first day)
--   peak_precision  day, month or year, like the other dates
-- On milestones (stretches: until or ongoing) and on life_chapters (Spirit chapters are stretches too). The curve is
-- PPSpirit.momentAt (supabase/functions/_shared/spirit.js). Existing rows are not changed: null means flat.
-- Safe to re-run. Rollback: supabase/migrations/rollback/20261225030300_v293_spirit_shape.down.sql
do $$
declare t text;
begin
  foreach t in array array['milestones', 'life_chapters'] loop
    execute format('alter table public.%I add column if not exists shape text', t);
    execute format('alter table public.%I add column if not exists peak date', t);
    execute format('alter table public.%I add column if not exists peak_precision text', t);
    execute format('alter table public.%I drop constraint if exists %I', t, t || '_shape_check');
    execute format('alter table public.%I add constraint %I check (shape is null or shape in (''flat'', ''fading'', ''building''))', t, t || '_shape_check');
    execute format('alter table public.%I drop constraint if exists %I', t, t || '_peak_precision_check');
    execute format('alter table public.%I add constraint %I check (peak_precision is null or peak_precision in (''day'', ''month'', ''year''))', t, t || '_peak_precision_check');
  end loop;
end $$;
-- the peak lies between start and end: checked by the connector at its precision (a month peak in the start month is fine)

select (select count(*) from public.milestones where shape is not null or peak is not null) as milestones_shaped,
       (select count(*) from public.life_chapters where shape is not null or peak is not null) as chapters_shaped;
