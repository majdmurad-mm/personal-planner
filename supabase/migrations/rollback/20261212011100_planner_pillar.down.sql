-- Rollback of 20261212011100_planner_pillar.sql: every row's pillar and second pillars go back to the backup taken by
-- 20261212011000 (rows created later keep theirs, but 'planner' is read back to 'time'), the area reading goes back,
-- skills is shown again and planner is archived (kept).
do $$
declare t text;
begin
  foreach t in array array['goals', 'projects', 'actions', 'events', 'journal'] loop
    execute format('update public.%I x set pillar = b.pillar, second_pillars = b.second_pillars from backup_20261212.%I b where b.id = x.id', t, t);
    execute format('update public.%I set pillar = ''time'' where pillar = ''planner''', t);
  end loop;
end $$;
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
update public.pillars set archived_at = null, position = 7 where key = 'skills';
update public.pillars set archived_at = coalesce(archived_at, now()), position = 98 where key = 'planner';
