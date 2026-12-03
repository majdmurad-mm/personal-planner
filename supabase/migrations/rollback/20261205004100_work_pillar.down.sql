-- Rollback of 20261205004100_work_pillar.sql. Rows linked to 'work' go back to 'time' (their area text is
-- unchanged), the old area reading comes back, and the Work pillar row is copied into rollback_20261205 before
-- it leaves the list (it is a reference row, not personal data).
create schema if not exists rollback_20261205;
revoke all on schema rollback_20261205 from public, anon, authenticated;
do $$ declare t text; begin
  foreach t in array array['goals', 'projects', 'actions', 'events', 'journal'] loop
    if to_regclass('rollback_20261205.' || t || '_work') is null then
      execute format('create table rollback_20261205.%I as select id, pillar, second_pillars from public.%I where pillar = ''work'' or ''work'' = any(second_pillars)', t || '_work', t);
      execute format('alter table rollback_20261205.%I enable row level security', t || '_work');
    end if;
    execute format('update public.%I set second_pillars = array_replace(second_pillars, ''work'', ''time'') where ''work'' = any(second_pillars)', t);
    execute format('update public.%I set pillar = ''time'' where pillar = ''work''', t);
  end loop;
end $$;
create or replace function public.pillar_from_area(area text) returns text language sql immutable set search_path = '' as $$
  select case lower(btrim(coalesce(area, '')))
    when 'health' then 'health'
    when 'finance' then 'money' when 'money' then 'money'
    when 'career' then 'time' when 'work' then 'time' when 'maintenance' then 'time' when 'home' then 'time' when 'admin' then 'time'
    when 'relationships' then 'people' when 'people' then 'people'
    when 'sol' then 'spirit' when 'life' then 'spirit' when 'spirit' then 'spirit'
    when 'growth' then 'skills' when 'learning' then 'skills' when 'self' then 'skills' when 'skills' then 'skills'
    when 'time' then 'time'
    else null end
$$;
do $$ begin
  if to_regclass('rollback_20261205.pillars_work') is null and exists (select 1 from public.pillars where key = 'work') then
    create table rollback_20261205.pillars_work as select * from public.pillars where key = 'work';
    alter table rollback_20261205.pillars_work enable row level security;
  end if;
end $$;
delete from public.pillars where key = 'work';   -- nothing points at it any more (see above); its copy is kept
update public.pillars set position = 4 where key = 'people' and position = 5;
update public.pillars set position = 5 where key = 'spirit' and position = 6;
update public.pillars set position = 6 where key = 'skills' and position = 7;
update public.pillars set holds = 'past, present, future, plus work and admin projects' where key = 'time' and holds like 'past, present, future: hours%';
