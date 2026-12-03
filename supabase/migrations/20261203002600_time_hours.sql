-- 20261203002600_time_hours.sql
-- Planner V2 step 3 (Time): hours per day, per area and per kind, as a view.
--   kinds: task (done tasks), event (events that have happened), habit (ticked habits), workout (synced workouts).
--   * time_area(): the one reading of the free-text area. Stored names stay as they are; the aliases the pages
--     accept (Money, Work, People, Home, Admin, Learning, Self, Life) give the same answer; empty is 'No area'.
--     A task without its own area takes its goal's (directly, or through its project); a habit takes its goal's.
--     The pillars table will replace this later.
--   * A done task counts on the day it was done (done_at, Europe/Berlin). When the log could not date it, it
--     counts on its planned date and day_source says so ('task_date'); with neither, it is left out.
--   * A habit counts on each day it was ticked by hand in the daily log. Entries filled in automatically are
--     not counted. The part of a habit that lies inside the sleep window is not counted as time in an area.
--   * default_minutes: how many of the minutes come from a default duration, so totals can mark them.
--   * Repeating events are counted on their first date only here; the pages expand repeats themselves.
-- security_invoker: the view runs with the reader's own row level security.
-- Safe to re-run (create or replace).
-- Rollback: supabase/migrations/rollback/20261203002600_time_hours.down.sql

create or replace function public.time_area(area text) returns text language sql immutable set search_path = '' as $$
  select case lower(btrim(coalesce(area, '')))
    when 'finance' then 'Finance' when 'money' then 'Finance'
    when 'maintenance' then 'Maintenance' when 'home' then 'Maintenance' when 'admin' then 'Maintenance'
    when 'career' then 'Career' when 'work' then 'Career'
    when 'health' then 'Health'
    when 'growth' then 'Growth' when 'learning' then 'Growth' when 'self' then 'Growth'
    when 'relationships' then 'Relationships' when 'people' then 'Relationships'
    when 'sol' then 'Sol' when 'life' then 'Sol'
    else 'No area' end
$$;

-- Minutes of [start, start + minutes) that fall inside a daily window, which may cross midnight.
create or replace function public.time_overlap_minutes(start_at time, minutes int, win_start time, win_end time) returns int language sql immutable set search_path = '' as $$
  with v as (select extract(hour from start_at)::int * 60 + extract(minute from start_at)::int as s,
                    extract(hour from win_start)::int * 60 + extract(minute from win_start)::int as a,
                    extract(hour from win_end)::int * 60 + extract(minute from win_end)::int as b),
  w as (select s, s + greatest(coalesce(minutes, 0), 0) as e, a, case when b <= a then b + 1440 else b end as b from v)
  select case when start_at is null or win_start is null or win_end is null then 0 else (
    select coalesce(sum(greatest(0, least(e, b + k) - greatest(s, a + k))), 0)::int from w, unnest(array[-1440, 0, 1440]) k) end
$$;

create or replace view public.time_hours with (security_invoker = true) as
with task_rows as (
  select a.user_id,
         coalesce((a.done_at at time zone 'Europe/Berlin')::date, a.date) as day,
         public.time_area(coalesce(a.category, g.category, pg.category)) as area,
         'task'::text as kind, a.duration_minutes as minutes,
         case when a.duration_source = 'default' then a.duration_minutes else 0 end as default_minutes,
         case when a.done_at is not null then 'done_at' else 'task_date' end as day_source
  from public.actions a
  left join public.goals g on a.parent_type = 'goal' and g.id = a.parent_id
  left join public.projects p on a.parent_type = 'project' and p.id = a.parent_id
  left join public.goals pg on pg.id = p.goal_id
  where a.done and not coalesce(a.all_day, false) and coalesce(a.done_at::date, a.date) is not null
),
event_rows as (
  select e.user_id, e.date as day, public.time_area(e.category) as area, 'event'::text as kind, e.duration_minutes as minutes,
         case when e.duration_source = 'default' then e.duration_minutes else 0 end as default_minutes, 'event_date'::text as day_source
  from public.events e
  where e.archived_at is null and not coalesce(e.all_day, false) and e.date is not null and e.date <= (now() at time zone 'Europe/Berlin')::date
),
habit_rows as (
  select h.user_id, t.date as day, public.time_area(g.category) as area, 'habit'::text as kind,
         greatest(0, x.len - public.time_overlap_minutes(x.at, x.len, s.sleep_start, s.sleep_end)) as minutes,
         case when h.duration_source = 'default' and x.len = h.duration_minutes then greatest(0, x.len - public.time_overlap_minutes(x.at, x.len, s.sleep_start, s.sleep_end)) else 0 end as default_minutes,
         'tick'::text as day_source
  from public.habits h
  join public.tracker_entries t on t.variable_id = h.tracker_variable_id and t.user_id = h.user_id
  left join public.goals g on g.id = h.goal_id
  left join public.planner_settings s on s.user_id = h.user_id
  cross join lateral (select
      coalesce(nullif(h.instance_overrides -> (t.date::text) ->> 'durationMinutes', '')::int, h.duration_minutes) as len,
      coalesce(nullif(h.instance_overrides -> (t.date::text) ->> 'timeOfDay', '')::time, h.time_of_day) as at) x
  where btrim(t.value, '"') in ('true', '1', 'yes')
),
workout_rows as (
  select w.user_id, w.date as day, 'Health'::text as area, 'workout'::text as kind, w.duration_minutes::int as minutes, 0 as default_minutes, 'workout'::text as day_source
  from public.workouts w
  where w.archived_at is null and w.date is not null and w.duration_minutes is not null
)
select user_id, day, area, kind, day_source, sum(minutes)::int as minutes, sum(default_minutes)::int as default_minutes, count(*)::int as items
from (select * from task_rows union all select * from event_rows union all select * from habit_rows union all select * from workout_rows) r
where minutes is not null
group by user_id, day, area, kind, day_source;

revoke all on public.time_hours from anon;
grant select on public.time_hours to authenticated;

-- check (counts only)
select kind, count(*) as day_area_rows, count(distinct day) as days from public.time_hours group by 1 order by 1;
