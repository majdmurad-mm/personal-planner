-- Rollback of 20261215014100_pillar_admin.sql: Admin goes back to being called Planner (key planner); linked rows follow
-- through ON UPDATE CASCADE; second_pillars lists and pillar_from_area() go back too.
update public.pillars set key = 'planner', name = 'Planner', colour_token = 'planner',
  holds = 'personal-life tasks and admin projects: errands, paperwork, the home, licences'
where key = 'admin';
do $$ declare t text; begin
  foreach t in array array['goals', 'projects', 'actions', 'events', 'journal', 'habits', 'day_summaries'] loop
    execute format('update public.%I set second_pillars = array_replace(second_pillars, ''admin'', ''planner'') where ''admin'' = any(second_pillars)', t);
  end loop;
end $$;
create or replace function public.pillar_from_area(area text) returns text language sql immutable set search_path = '' as $$
  select case lower(btrim(coalesce(area, '')))
    when 'health' then 'health'
    when 'finance' then 'money' when 'money' then 'money'
    when 'career' then 'work' when 'work' then 'work'
    when 'maintenance' then 'planner' when 'home' then 'planner' when 'admin' then 'planner' when 'planner' then 'planner'
    when 'time' then 'time'
    when 'relationships' then 'people' when 'people' then 'people'
    when 'sol' then 'spirit' when 'life' then 'spirit' when 'spirit' then 'spirit'
    when 'growth' then 'work' when 'learning' then 'work' when 'self' then 'work' when 'skills' then 'work'
    else null end
$$;
select 'pillar_admin rolled back' as note;
