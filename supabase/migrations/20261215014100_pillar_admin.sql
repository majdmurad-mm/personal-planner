-- 20261215014100_pillar_admin.sql
-- Follow-up step 1: the Planner pillar is renamed "Admin". Key planner → admin (every row that links to it follows
-- through the foreign keys' ON UPDATE CASCADE), name, colour token and description. second_pillars lists (plain text
-- arrays) are updated the same way. Purple, position and the stat function (get_planner_stat) stay.
-- pillar_from_area() reads Maintenance, Home, Admin and the old "planner" as admin; Growth now reads as Spirit
-- (Learning and Skills as Skills), as the follow-up asks.
-- Safe to re-run. Run after 20261215014000_followup_backup.sql.
-- Rollback: supabase/migrations/rollback/20261215014100_pillar_admin.down.sql
update public.pillars set key = 'admin', name = 'Admin', colour_token = 'admin',
  holds = 'personal-life tasks and admin projects: errands, paperwork, the home, licences'
where key = 'planner';
do $$ declare t text; begin
  foreach t in array array['goals', 'projects', 'actions', 'events', 'journal', 'habits', 'day_summaries'] loop
    execute format('update public.%I set second_pillars = array_replace(second_pillars, ''planner'', ''admin'') where ''planner'' = any(second_pillars)', t);
  end loop;
end $$;
create or replace function public.pillar_from_area(area text) returns text language sql immutable set search_path = '' as $$
  select case lower(btrim(coalesce(area, '')))
    when 'health' then 'health'
    when 'finance' then 'money' when 'money' then 'money'
    when 'career' then 'work' when 'work' then 'work'
    when 'maintenance' then 'admin' when 'home' then 'admin' when 'admin' then 'admin' when 'planner' then 'admin'
    when 'time' then 'time'
    when 'relationships' then 'people' when 'people' then 'people'
    when 'sol' then 'spirit' when 'life' then 'spirit' when 'spirit' then 'spirit' when 'growth' then 'spirit' when 'self' then 'spirit'
    when 'learning' then 'skills' when 'skills' then 'skills'
    else null end
$$;
select key, name, colour_token, position from public.pillars where key in ('admin', 'planner');
