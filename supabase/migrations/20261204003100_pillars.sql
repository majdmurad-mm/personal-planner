-- 20261204003100_pillars.sql
-- Planner V2 phase 1: the six pillars as a table. A pillar is a stat on the character: Health, Money, Time,
-- People, Spirit, Skills. The table is a shared reference list (no personal rows): key, name, colour token
-- (shared/areas.js), icon, order, and the name of the function that gives its stat (get_<pillar>_stat).
-- Home reads the list and calls each stat function, so a new pillar plugs in without touching Home.
-- Readable by signed-in users; only the owner role writes it.
-- Safe to re-run: existing rows keep any later edits to name, colour, icon and order.
-- Rollback: supabase/migrations/rollback/20261204003100_pillars.down.sql

create table if not exists public.pillars (
  key           text primary key check (key ~ '^[a-z][a-z_]*$'),
  name          text not null,
  colour_token  text not null,
  icon          text,
  position      int not null default 0,
  stat_function text not null,
  holds         text,
  created_at    timestamptz not null default now()
);
alter table public.pillars enable row level security;
drop policy if exists "read pillars" on public.pillars;
create policy "read pillars" on public.pillars for select to authenticated using (true);
revoke all on public.pillars from anon;
revoke insert, update, delete, truncate on public.pillars from authenticated;
grant select on public.pillars to authenticated;

insert into public.pillars (key, name, colour_token, icon, position, stat_function, holds) values
  ('health', 'Health', 'health', 'heart',   1, 'get_health_stat', 'body, training, rest, food, medical'),
  ('money',  'Money',  'task',   'coins',   2, 'get_money_stat',  'accounts, spending, loans, savings and investments'),
  ('time',   'Time',   'work',   'line',    3, 'get_time_stat',   'past, present, future, plus work and admin projects'),
  ('people', 'People', 'people', 'people',  4, 'get_people_stat', 'relationships'),
  ('spirit', 'Spirit', 'spirit', 'spark',   5, 'get_spirit_stat', 'mood, reflection, music, travel, experiences'),
  ('skills', 'Skills', 'growth', 'book',    6, 'get_skills_stat', 'learning and growth: courses, books, languages, tools, learning projects')
on conflict (key) do nothing;

-- The one reading of the old free-text area as a pillar. Career is Time (work), Maintenance is Time (admin).
-- Growth reads as Skills by default; the backfill files single Growth rows under Spirit where that is what they are.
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
-- A row's pillar: its own link when it has one, otherwise read from the old area text.
create or replace function public.pillar_of(pillar text, area text) returns text language sql immutable set search_path = '' as $$
  select coalesce(nullif(btrim(pillar), ''), public.pillar_from_area(area))
$$;

-- check (counts only)
select count(*) as pillars from public.pillars;
