-- 20261219018100_v24_day.sql
-- Planner V2.4: editing day entries, planner changes kept apart from moments, places I like, one-call day load.
--   person_moments.kind              'moment' (contact and things that happened) or 'change' (planner changes: renames,
--                                    band pins, score overrides, merges), kept as the person's change history
--   day_summaries.archived_bullets   bullets taken out of a day ([{id, text, archived_at, reason}]), restorable
--   day_summaries.archived_cards     cards taken out of a day ([card + archived_at, reason]), restorable
--   points_of_interest.liked / status / category / rating / source   places I like or want to go to
--   get_day_bundle(from, to)         every row the Day page needs for a range, in one call (security invoker: RLS applies)
-- Safe to re-run. Rollback: supabase/migrations/rollback/20261219018100_v24_day.down.sql

alter table public.person_moments add column if not exists kind text not null default 'moment';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'person_moments_kind_check') then
    alter table public.person_moments add constraint person_moments_kind_check check (kind in ('moment', 'change'));
  end if;
end $$;

alter table public.day_summaries add column if not exists archived_bullets jsonb not null default '[]'::jsonb;
alter table public.day_summaries add column if not exists archived_cards jsonb not null default '[]'::jsonb;

alter table public.points_of_interest add column if not exists liked boolean not null default false;
alter table public.points_of_interest add column if not exists status text;
alter table public.points_of_interest add column if not exists category text;
alter table public.points_of_interest add column if not exists rating int;
alter table public.points_of_interest add column if not exists source text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'poi_status_check') then
    alter table public.points_of_interest add constraint poi_status_check check (status is null or status in ('liked', 'want_to_go'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'poi_rating_check') then
    alter table public.points_of_interest add constraint poi_rating_check check (rating is null or rating between 1 and 5);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'poi_category_check') then
    alter table public.points_of_interest add constraint poi_category_check check (category is null or category in ('cafe', 'restaurant', 'bar', 'club', 'cinema', 'park', 'shop', 'viewpoint', 'other'));
  end if;
end $$;

-- One call for the Day page: the same rows dayLoad read with ~25 separate queries. Location from noon the day before.
create or replace function public.get_day_bundle(p_from date, p_to date)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with w as (
    select p_from as f, p_to as t,
           ((p_from - 1)::timestamp + interval '10 hours') at time zone 'UTC' as lo,
           ((p_to + 1)::timestamp + interval '2 hours') at time zone 'UTC' as hi
  ),
  wk as (select id from public.workouts, w where archived_at is null and date between w.f and w.t)
  select jsonb_build_object(
    'health', coalesce((select jsonb_agg(to_jsonb(h)) from public.health_daily h, w where h.archived_at is null and h.date between w.f and w.t), '[]'),
    'workouts', coalesce((select jsonb_agg(to_jsonb(x)) from public.workouts x, w where x.archived_at is null and x.date between w.f and w.t), '[]'),
    'sets', coalesce((select jsonb_agg(to_jsonb(s) order by s.exercise_index, s.set_index) from public.workout_sets s where s.workout_id in (select id from wk)), '[]'),
    'activities', coalesce((select jsonb_agg(to_jsonb(x)) from public.activities x, w where x.archived_at is null and x.date between w.f and w.t), '[]'),
    'checkins', coalesce((select jsonb_agg(to_jsonb(x)) from public.health_checkins x, w where x.archived_at is null and x.date between w.f and w.t), '[]'),
    'tracker', coalesce((select jsonb_agg(jsonb_build_object('date', e.date, 'value', e.value, 'name', coalesce(v.name, 'Item'))) from public.tracker_entries e left join public.tracker_variables v on v.id = e.variable_id, w where e.date between w.f and w.t), '[]'),
    'transactions', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'date', x.date, 'amount', x.amount, 'counterparty', x.counterparty, 'purpose', x.purpose, 'category', x.category, 'kind', x.kind, 'internal', x.internal)) from public.fin_transactions x, w where x.archived_at is null and x.date between w.f and w.t), '[]'),
    'log', coalesce((select jsonb_agg(jsonb_build_object('table_name', l.table_name, 'row_id', l.row_id, 'op', l.op, 'before', l.before, 'after', l.after, 'created_at', l.created_at, 'undone_at', l.undone_at) order by l.created_at desc)
      from public.activity_log l, w where l.table_name in ('actions', 'people', 'projects') and l.op in ('update', 'insert')
        and (l.created_at between w.lo - interval '1 day' and w.hi + interval '2 days'
             or (l.table_name = 'people' and left(l.after ->> 'last_contact_at', 10) between w.f::text and w.t::text))), '[]'),
    'summaries', coalesce((select jsonb_agg(to_jsonb(x)) from public.day_summaries x, w where x.archived_at is null and x.date between w.f and w.t), '[]'),
    'moods', coalesce((select jsonb_agg(to_jsonb(x)) from public.day_moods x, w where x.archived_at is null and x.date between w.f and w.t), '[]'),
    'moments', coalesce((select jsonb_agg(to_jsonb(x)) from public.person_moments x, w where x.archived_at is null and x.date between w.f and w.t), '[]'),
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'aliases', p.aliases)) from public.people p where p.archived_at is null), '[]'),
    'experiences', coalesce((select jsonb_agg(to_jsonb(x)) from public.experiences x, w where x.archived_at is null and x.date <= w.t), '[]'),
    'suggestions', coalesce((select jsonb_agg(to_jsonb(x)) from public.journal_suggestions x, w where x.archived_at is null and x.status = 'pending' and x.date between w.f and w.t), '[]'),
    'meals', coalesce((select jsonb_agg(to_jsonb(x)) from public.meals x, w where x.archived_at is null and x.date between w.f and w.t), '[]'),
    'status', coalesce((select jsonb_agg(jsonb_build_object('status', x.status, 'start_date', x.start_date, 'end_date', x.end_date)) from public.health_status x, w where x.archived_at is null and x.start_date <= w.t), '[]'),
    'bodyNotes', coalesce((select jsonb_agg(jsonb_build_object('created_at', x.created_at)) from public.body_notes x, w where x.archived_at is null and x.created_at >= w.f::timestamptz and x.created_at <= (w.t + 1)::timestamp + interval '6 hours'), '[]'),
    'doneToday', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'title', a.title, 'done_at', a.done_at, 'pillar', a.pillar, 'area', a.category)) from public.actions a, w where a.archived_at is null and a.done_at >= w.lo + interval '2 hours' and a.done_at < w.hi), '[]'),
    'loc', jsonb_build_object(
      'visits', coalesce((select jsonb_agg(to_jsonb(v) order by v.start_time) from public.location_visits v, w where v.archived_at is null and v.start_time < w.hi and v.end_time >= w.lo), '[]'),
      'trips', coalesce((select jsonb_agg(to_jsonb(v) order by v.start_time) from public.location_trips v, w where v.archived_at is null and v.start_time < w.hi and v.end_time >= w.lo), '[]'),
      'pings', coalesce((select jsonb_agg(jsonb_build_object('recorded_at', g.recorded_at, 'lat', g.lat, 'lng', g.lng, 'source', g.source) order by g.recorded_at) from public.gps_pings g, w where g.recorded_at >= w.lo and g.recorded_at < w.hi), '[]'),
      'places', coalesce((select jsonb_agg(to_jsonb(p)) from public.points_of_interest p where p.archived_at is null), '[]'),
      'names', coalesce((select jsonb_agg(to_jsonb(n)) from public.location_names n), '[]'))
  );
$$;
revoke all on function public.get_day_bundle(date, date) from public, anon;
grant execute on function public.get_day_bundle(date, date) to authenticated;

select (select count(*) from public.person_moments where kind = 'change') as change_rows,
       (select count(*) from public.points_of_interest where liked) as liked_places;
