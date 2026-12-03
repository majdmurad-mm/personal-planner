-- 20261204003200_pillar_links.sql
-- Planner V2 phase 1: goals, projects, tasks, events and notes get a pillar link and second pillars,
-- next to the old area text, which stays exactly as it is. Then the existing rows are mapped:
--   Health → health · Finance → money · Career and Maintenance → time · Relationships → people · Sol → spirit
--   Growth is split by what a row is:
--     events (concerts, culture) → spirit
--     notes: reflections and decisions → spirit; ideas and references → skills; "Milestone:" notes get no
--            pillar (they live on the life timeline)
--     goals, projects and tasks → skills (single rows that are something else are corrected as data)
--   A task without its own area takes its goal's or project's pillar. Rows with no area anywhere stay empty.
--   Second pillars come from the secondary areas (goals, tasks) and from the 2nd, 3rd… area of a list
--   (projects, notes).
-- Only empty links are filled, so re-running never overwrites a link someone set.
-- Rollback: supabase/migrations/rollback/20261204003200_pillar_links.down.sql

do $$ declare t text; begin
  foreach t in array array['goals', 'projects', 'actions', 'events', 'journal'] loop
    execute format('alter table public.%I add column if not exists pillar text references public.pillars (key) on update cascade', t);
    execute format('alter table public.%I add column if not exists second_pillars text[] not null default ''{}''', t);
    execute format('create index if not exists %I on public.%I (pillar)', t || '_pillar', t);
  end loop;
end $$;

-- areas in a jsonb list → distinct pillars, without the main one
create or replace function public.pillars_from_areas(areas jsonb, skip_first boolean, main text) returns text[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(distinct p order by p), '{}')
  from (select public.pillar_from_area(a.value) as p, a.ordinality as n
        from jsonb_array_elements_text(case when jsonb_typeof(areas) = 'array' then areas else '[]'::jsonb end) with ordinality a) x
  where p is not null and p is distinct from main and (not skip_first or n > 1)
$$;

update public.goals set pillar = public.pillar_from_area(category) where pillar is null and category is not null;
update public.goals set second_pillars = public.pillars_from_areas(secondary_categories, false, pillar) where second_pillars = '{}' and secondary_categories is not null;

update public.projects p set pillar = coalesce(public.pillar_from_area(p.categories->>0), (select g.pillar from public.goals g where g.id = p.goal_id))
  where p.pillar is null;
update public.projects set second_pillars = public.pillars_from_areas(categories, true, pillar) where second_pillars = '{}' and categories is not null;

update public.actions a set pillar = case when a.category is not null then public.pillar_from_area(a.category)
    when a.parent_type = 'goal' then (select g.pillar from public.goals g where g.id = a.parent_id)
    when a.parent_type = 'project' then (select p.pillar from public.projects p where p.id = a.parent_id) end
  where a.pillar is null;
update public.actions set second_pillars = public.pillars_from_areas(secondary_categories, false, pillar) where second_pillars = '{}' and secondary_categories is not null;

update public.events set pillar = case when lower(btrim(category)) = 'growth' then 'spirit' else public.pillar_from_area(category) end
  where pillar is null and category is not null;
update public.events set second_pillars = public.pillars_from_areas(secondary_categories, false, pillar) where second_pillars = '{}' and secondary_categories is not null;

update public.journal set pillar = case
    when lower(btrim(categories->>0)) = 'growth' and title like 'Milestone:%' then null
    when lower(btrim(categories->>0)) = 'growth' and coalesce(note_type, 'reflection') in ('reflection', 'decision') then 'spirit'
    else public.pillar_from_area(categories->>0) end
  where pillar is null and jsonb_typeof(categories) = 'array';
update public.journal set second_pillars = public.pillars_from_areas(categories, true, pillar) where second_pillars = '{}' and jsonb_typeof(categories) = 'array';

-- check (counts only): rows per pillar and table
select t.table_name, coalesce(t.pillar, '(none)') as pillar, t.n from (
  select 'goals' as table_name, pillar, count(*) n from public.goals group by 2
  union all select 'projects', pillar, count(*) from public.projects group by 2
  union all select 'actions', pillar, count(*) from public.actions group by 2
  union all select 'events', pillar, count(*) from public.events group by 2
  union all select 'journal', pillar, count(*) from public.journal group by 2) t
order by 1, 2;
