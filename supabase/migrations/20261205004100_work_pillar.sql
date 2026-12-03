-- 20261205004100_work_pillar.sql
-- Planner V2 step 4: Work becomes its own pillar (orange, order 4). Time goes back to hours.
--   * pillars: add work; People, Spirit and Skills move to 5, 6 and 7 (only if still where phase 1 put them).
--   * The area reading changes: Career and Work now give 'work' (Maintenance, Home and Admin stay 'time').
--   * Rows phase 1 linked to 'time' because their area is Career move to 'work'. Admin rows stay in Time.
--     Second pillars that came from a Career area are read again with the new mapping.
-- Only rows whose area says Career are touched, so a link someone set by hand is kept.
-- Safe to re-run.
-- Rollback: supabase/migrations/rollback/20261205004100_work_pillar.down.sql

insert into public.pillars (key, name, colour_token, icon, position, stat_function, holds)
values ('work', 'Work', 'work', 'briefcase', 4, 'get_work_stat', 'Google and ArdForm Geo: work projects, deadlines and hours')
on conflict (key) do nothing;
update public.pillars set position = 5 where key = 'people' and position = 4;
update public.pillars set position = 6 where key = 'spirit' and position = 5;
update public.pillars set position = 7 where key = 'skills' and position = 6;
update public.pillars set holds = 'past, present, future: hours, free hours and what fills them' where key = 'time' and holds like '%work and admin projects%';

create or replace function public.pillar_from_area(area text) returns text language sql immutable set search_path = '' as $$
  select case lower(btrim(coalesce(area, '')))
    when 'health' then 'health'
    when 'finance' then 'money' when 'money' then 'money'
    when 'career' then 'work' when 'work' then 'work'
    when 'maintenance' then 'time' when 'home' then 'time' when 'admin' then 'time' when 'time' then 'time'
    when 'relationships' then 'people' when 'people' then 'people'
    when 'sol' then 'spirit' when 'life' then 'spirit' when 'spirit' then 'spirit'
    when 'growth' then 'skills' when 'learning' then 'skills' when 'self' then 'skills' when 'skills' then 'skills'
    else null end
$$;

-- main pillar: Career rows that phase 1 put in Time
update public.goals set pillar = 'work' where pillar = 'time' and lower(btrim(category)) = 'career';
update public.projects p set pillar = 'work' where p.pillar = 'time'
  and lower(btrim(coalesce(p.categories->>0, (select g.category from public.goals g where g.id = p.goal_id), ''))) = 'career';
update public.actions a set pillar = 'work' where a.pillar = 'time' and lower(btrim(coalesce(a.category,
    case when a.parent_type = 'goal' then (select g.category from public.goals g where g.id = a.parent_id)
         when a.parent_type = 'project' then (select coalesce(p.categories->>0, g.category) from public.projects p left join public.goals g on g.id = p.goal_id where p.id = a.parent_id) end, ''))) = 'career';
update public.journal set pillar = 'work' where pillar = 'time' and lower(btrim(categories->>0)) = 'career';
update public.events set pillar = 'work' where pillar = 'time' and lower(btrim(category)) = 'career';

-- second pillars that came from a Career area
update public.goals set second_pillars = public.pillars_from_areas(secondary_categories, false, pillar)
  where 'time' = any(second_pillars) and secondary_categories::text ilike '%career%';
update public.actions set second_pillars = public.pillars_from_areas(secondary_categories, false, pillar)
  where 'time' = any(second_pillars) and secondary_categories::text ilike '%career%';
update public.events set second_pillars = public.pillars_from_areas(secondary_categories, false, pillar)
  where 'time' = any(second_pillars) and secondary_categories::text ilike '%career%';
update public.projects set second_pillars = public.pillars_from_areas(categories, true, pillar)
  where 'time' = any(second_pillars) and categories::text ilike '%career%';
update public.journal set second_pillars = public.pillars_from_areas(categories, true, pillar)
  where 'time' = any(second_pillars) and categories::text ilike '%career%';

-- check (counts only)
select 'work' as pillar, (select count(*) from public.goals where pillar = 'work') goals, (select count(*) from public.projects where pillar = 'work') projects,
       (select count(*) from public.actions where pillar = 'work') tasks, (select count(*) from public.journal where pillar = 'work') notes;
