-- 20261212011100_planner_pillar.sql
-- The Planner pillar (decided 3 December, evening). Skills is parked; Planner takes its place (purple), so there are
-- still six visible pillars: Health, Money, Time, Work, People, Spirit, Planner.
--   * pillars: an archived_at column; add planner (position 7, colour token "planner", icon "calendar-check");
--     skills is archived (hidden from the sidebar and Home; its data is kept).
--   * The area reading: Maintenance, Home and Admin now give 'planner' (they gave 'time'); Growth, Learning, Self and
--     Skills give 'work' (learning happens through Work projects).
--   * Rows: what phase 1 linked to 'time' from an admin area moves to 'planner'. What was linked to 'skills' moves:
--     goals, projects and tasks to 'planner' (they are errands and admin), notes to 'work'. Second pillars follow the
--     same rule. Rows someone filed elsewhere by hand are not touched.
-- Safe to re-run.
-- Rollback: supabase/migrations/rollback/20261212011100_planner_pillar.down.sql
alter table public.pillars add column if not exists archived_at timestamptz;
insert into public.pillars (key, name, colour_token, icon, position, stat_function, holds)
values ('planner', 'Planner', 'planner', 'calendar-check', 7, 'get_planner_stat', 'personal-life tasks and admin projects: errands, paperwork, the home, licences')
on conflict (key) do update set archived_at = null;
update public.pillars set archived_at = coalesce(archived_at, now()), position = 99 where key = 'skills';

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

-- what phase 1 put in Time (admin): the area says Maintenance, Home or Admin (own, or from the goal or project above)
update public.goals set pillar = 'planner' where pillar = 'time' and lower(btrim(coalesce(category, ''))) in ('maintenance', 'home', 'admin');
update public.projects p set pillar = 'planner' where p.pillar = 'time'
  and lower(btrim(coalesce(p.categories->>0, (select g.category from public.goals g where g.id = p.goal_id), ''))) in ('maintenance', 'home', 'admin');
update public.actions a set pillar = 'planner' where a.pillar = 'time' and lower(btrim(coalesce(a.category,
    case when a.parent_type = 'goal' then (select g.category from public.goals g where g.id = a.parent_id)
         when a.parent_type = 'project' then (select coalesce(p.categories->>0, g.category) from public.projects p left join public.goals g on g.id = p.goal_id where p.id = a.parent_id) end, ''))) in ('maintenance', 'home', 'admin');
update public.journal set pillar = 'planner' where pillar = 'time' and lower(btrim(coalesce(categories->>0, ''))) in ('maintenance', 'home', 'admin');
update public.events set pillar = 'planner' where pillar = 'time' and lower(btrim(coalesce(category, ''))) in ('maintenance', 'home', 'admin');
-- what was filed under Skills
update public.goals set pillar = 'planner' where pillar = 'skills';
update public.projects set pillar = 'planner' where pillar = 'skills';
update public.actions set pillar = 'planner' where pillar = 'skills';
update public.events set pillar = 'planner' where pillar = 'skills';
update public.journal set pillar = 'work' where pillar = 'skills';
-- second pillars: skills becomes work
do $$
declare t text;
begin
  foreach t in array array['goals', 'projects', 'actions', 'events', 'journal'] loop
    execute format('update public.%I set second_pillars = array(select distinct case when x = ''skills'' then ''work'' else x end from unnest(second_pillars) x where x is distinct from pillar) where ''skills'' = any(second_pillars)', t);
  end loop;
end $$;
-- check (counts only): rows per pillar and table
select t as table_name, p as pillar, n from (
  select 'goals' t, pillar p, count(*) n from public.goals where archived_at is null group by pillar
  union all select 'projects', pillar, count(*) from public.projects where archived_at is null group by pillar
  union all select 'actions', pillar, count(*) from public.actions where archived_at is null group by pillar
  union all select 'events', pillar, count(*) from public.events where archived_at is null group by pillar
  union all select 'journal', pillar, count(*) from public.journal where archived_at is null group by pillar) x
order by 1, 2;
