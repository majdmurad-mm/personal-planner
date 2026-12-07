-- 20261226040100_v296_location_hevy.sql
-- Planner V2.9.6 (DECISIONS.md "V2.9.6"). Run after 20261226040000_v296_backup.sql.
--   1. gps_pings: one row per OwnTracks fix. received_at (first arrival) and last_seen_at (the latest resend of that fix:
--      "still here at"). The extra copies of a fix (same owner, time and position to 5 decimals) are MOVED to
--      backup_20261226.gps_pings_duplicates, not destroyed; the kept row takes the first and last arrival times of its
--      copies (created_at), so 6 and 7 Dec get their stays back. A unique index stops new copies.
--   2. location_visits kept from live points: source 'owntracks-kept' becomes 'live' (a Google import archives them for
--      the time it covers).
--   3. location_settings: post_day / post_count (posts received today, for get_sync_status.owntracks).
--   4. sync_status: service 'hevy' allowed.
--   5. get_day_bundle: pings carry last_seen_at, plus the last live fix before the window (the stay that opens the day).
--   6. pg_cron: hevy-sync every hour at :17 (x-cron-key, like music-sync).
-- No location values are written here. Safe to re-run.
-- Go-live order (7 Dec 2026): on production the index (step 1) was created only after the new owntracks function was
--   deployed (the old one inserted copies and would have failed on it), and the dedupe was run once more then.
--   get_day_bundle (step 5) was applied by a string replace on the live function body; the end state equals this file.
-- Rollback: supabase/migrations/rollback/20261226040100_v296_location_hevy.down.sql
alter table public.gps_pings add column if not exists received_at timestamptz;
alter table public.gps_pings add column if not exists last_seen_at timestamptz;
alter table public.gps_pings alter column received_at set default now();
create table if not exists backup_20261226.gps_pings_duplicates as table public.gps_pings with no data;
alter table backup_20261226.gps_pings_duplicates enable row level security;
do $$
declare
  has_created boolean := exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'gps_pings' and column_name = 'created_at');
  arr text := case when has_created then 'created_at' else 'recorded_at' end;
  ord text := case when has_created then 'created_at, id' else 'id' end;
  n_moved int;
begin
  execute format($q$
    with grp as (
      select id, row_number() over w0 as rn, min(%1$s) over (partition by user_id, recorded_at, round(lat::numeric, 5), round(lng::numeric, 5)) as first_at,
             max(%1$s) over (partition by user_id, recorded_at, round(lat::numeric, 5), round(lng::numeric, 5)) as last_at
      from public.gps_pings where source = 'owntracks'
      window w0 as (partition by user_id, recorded_at, round(lat::numeric, 5), round(lng::numeric, 5) order by %2$s))
    update public.gps_pings g set received_at = coalesce(g.received_at, grp.first_at), last_seen_at = greatest(coalesce(g.last_seen_at, grp.last_at), grp.last_at)
    from grp where grp.id = g.id and grp.rn = 1 $q$, arr, ord);
  execute format($q$
    with ranked as (
      select id, row_number() over (partition by user_id, recorded_at, round(lat::numeric, 5), round(lng::numeric, 5) order by %1$s) as rn
      from public.gps_pings where source = 'owntracks'),
    moved as (insert into backup_20261226.gps_pings_duplicates select g.* from public.gps_pings g join ranked r on r.id = g.id where r.rn > 1 returning id)
    delete from public.gps_pings g using moved m where g.id = m.id $q$, ord);
  get diagnostics n_moved = row_count;
  raise notice 'gps_pings duplicates moved: %', n_moved;
end $$;
create unique index if not exists gps_pings_owntracks_once on public.gps_pings (user_id, recorded_at, round(lat::numeric, 5), round(lng::numeric, 5)) where source = 'owntracks';

update public.location_visits set source = 'live' where source = 'owntracks-kept';

alter table public.location_settings add column if not exists post_day date;
alter table public.location_settings add column if not exists post_count int not null default 0;

alter table public.sync_status drop constraint if exists sync_status_service_check;
alter table public.sync_status add constraint sync_status_service_check check (service in ('garmin', 'spotify', 'timeline', 'hevy'));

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
      'pings', coalesce((select jsonb_agg(jsonb_build_object('recorded_at', g.recorded_at, 'lat', g.lat, 'lng', g.lng, 'source', g.source, 'last_seen_at', g.last_seen_at) order by g.recorded_at) from (
          (select g0.recorded_at, g0.lat, g0.lng, g0.source, g0.last_seen_at from public.gps_pings g0, w where g0.recorded_at >= w.lo and g0.recorded_at < w.hi)
          union all
          (select g1.recorded_at, g1.lat, g1.lng, g1.source, g1.last_seen_at from public.gps_pings g1, w where g1.recorded_at < w.lo and g1.source <> 'import' order by g1.recorded_at desc limit 1)
        ) g), '[]'),
      'places', coalesce((select jsonb_agg(to_jsonb(p)) from public.points_of_interest p where p.archived_at is null), '[]'),
      'names', coalesce((select jsonb_agg(to_jsonb(n)) from public.location_names n), '[]'))
  );
$$;
revoke all on function public.get_day_bundle(date, date) from public, anon;
grant execute on function public.get_day_bundle(date, date) to authenticated;

do $$ begin
  if exists (select 1 from cron.job where jobname = 'hevy-sync') then perform cron.unschedule('hevy-sync'); end if;
end $$;
select cron.schedule('hevy-sync', '17 * * * *', $c$select net.http_post(url := 'https://eqguvoaysqspogtdmpun.supabase.co/functions/v1/hevy-sync/cron', body := '{}'::jsonb, headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-key', (select key from public.knowledge_cron_key where id = 1)), timeout_milliseconds := 120000)$c$);

select (select count(*) from backup_20261226.gps_pings_duplicates) as duplicates_moved,
       (select count(*) from public.gps_pings where source = 'owntracks') as owntracks_fixes_kept,
       (select count(*) from public.location_visits where source = 'live') as live_visits,
       (select count(*) from cron.job where jobname = 'hevy-sync') as hevy_cron;
