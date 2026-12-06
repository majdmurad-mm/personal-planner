-- 20261222021200_v28_music.sql
-- Planner V2.8: Music from Spotify (a Spirit sub-page).
--   music_plays    one row per play: when it ended (whole seconds), the track, its artists and album, how long it ran.
--                  Unique on (user_id, played_at, track_key), so fetching again never doubles a play. source: api
--                  (recently played, every two hours) or history (the extended streaming history upload).
--   music_artists  one row per artist (key = the name in lower case): Spotify id, genres, when first heard.
--   music_top      weekly snapshots of Spotify's own top artists and tracks (short, medium and long term).
--   experiences.artists  artist names an experience (a concert, a festival) links to.
--   cron job music-sync  every two hours, through the same x-cron-key as the other scheduled functions.
-- Every table is owner-only ("own rows only"). Safe to re-run.
-- Rollback: supabase/migrations/rollback/20261222021200_v28_music.down.sql
create table if not exists public.music_plays (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  played_at timestamptz not null,
  track_key text not null,              -- Spotify track id, or 'name|artist' in lower case when there is none
  track_id text,
  track_name text not null,
  artist_names text[] not null default '{}',
  artist_ids text[] not null default '{}',
  album_name text,
  album_id text,
  duration_ms int,
  ms_played int,
  skipped boolean,
  source text not null default 'api' check (source in ('api', 'history')),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  constraint music_plays_once unique (user_id, played_at, track_key)
);
create index if not exists music_plays_user_time on public.music_plays (user_id, played_at desc);
alter table public.music_plays enable row level security;
drop policy if exists "own rows only" on public.music_plays;
create policy "own rows only" on public.music_plays for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create table if not exists public.music_artists (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  artist_key text not null,
  artist_id text,
  name text not null,
  genres text[] not null default '{}',
  image_url text,
  first_played_at timestamptz,
  fetched_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, artist_key)
);
alter table public.music_artists enable row level security;
drop policy if exists "own rows only" on public.music_artists;
create policy "own rows only" on public.music_artists for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create table if not exists public.music_top (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  taken_on date not null,
  kind text not null check (kind in ('artists', 'tracks')),
  term text not null check (term in ('short_term', 'medium_term', 'long_term')),
  items jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  constraint music_top_once unique (user_id, taken_on, kind, term)
);
alter table public.music_top enable row level security;
drop policy if exists "own rows only" on public.music_top;
create policy "own rows only" on public.music_top for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- music_stats(from, to): every reading of the Music page for one period in ONE call (security invoker: row-level
-- security applies; the connector passes p_user with the service role). A play counts when it ran 30 s or more (or the
-- length is unknown). Days, hours and weekdays are Berlin time. Genre = the artist's first genre.
create or replace function public.music_stats(p_from date default null, p_to date default null, p_limit int default 10, p_user uuid default null)
returns jsonb language plpgsql stable security invoker set search_path = public as $f$
declare uid uuid := coalesce(case when coalesce(auth.jwt() ->> 'role', '') = 'service_role' then p_user end, auth.uid());
  f date := coalesce(p_from, '1900-01-01'); t date := coalesce(p_to, '2999-12-31'); lim int := least(greatest(coalesce(p_limit, 10), 1), 100);
  out jsonb;
begin
  if uid is null then return null; end if;
  with p as (
    select mp.*, (mp.played_at at time zone 'Europe/Berlin') as lt, coalesce(mp.ms_played, mp.duration_ms, 0) as ms,
           regexp_replace(lower(trim(coalesce(mp.artist_names[1], ''))), '\s+', ' ', 'g') as akey
    from music_plays mp
    where mp.user_id = uid and mp.archived_at is null and (mp.ms_played is null or mp.ms_played >= 30000)
      and (mp.played_at at time zone 'Europe/Berlin')::date between f and t
  ), firsts as (
    select regexp_replace(lower(trim(coalesce(artist_names[1], ''))), '\s+', ' ', 'g') as akey, min(played_at) as first_at
    from music_plays where user_id = uid and archived_at is null and (ms_played is null or ms_played >= 30000) group by 1
  )
  select jsonb_build_object(
    'from', f, 'to', t,
    'summary', (select jsonb_build_object('plays', count(*), 'hours', round(coalesce(sum(ms), 0) / 3600000.0, 1), 'days', count(distinct lt::date), 'first', min(played_at), 'last', max(played_at)) from p),
    'artists', coalesce((select jsonb_agg(x order by x.plays desc, x.ms desc) from (select max(artist_names[1]) as name, count(*) as plays, sum(ms) as ms, round(sum(ms) / 3600000.0, 1) as hours from p where akey <> '' group by akey order by 2 desc, 3 desc limit lim) x), '[]'::jsonb),
    'tracks', coalesce((select jsonb_agg(x order by x.plays desc, x.ms desc) from (select max(track_name) as name, max(artist_names[1]) as artist, count(*) as plays, sum(ms) as ms, round(sum(ms) / 3600000.0, 1) as hours from p group by track_key order by 3 desc, 4 desc limit lim) x), '[]'::jsonb),
    'albums', coalesce((select jsonb_agg(x order by x.plays desc) from (select album_name as name, max(artist_names[1]) as artist, count(*) as plays from p where album_name is not null group by album_name order by 3 desc limit lim) x), '[]'::jsonb),
    'hours', (select jsonb_agg(coalesce(c, 0) order by h) from generate_series(0, 23) h left join (select extract(hour from lt)::int as hh, count(*) c from p group by 1) q on q.hh = h),
    'weekdays', (select jsonb_agg(coalesce(c, 0) order by d) from generate_series(1, 7) d left join (select extract(isodow from lt)::int as dd, count(*) c from p group by 1) q on q.dd = d),
    'genres', coalesce((select jsonb_agg(jsonb_build_object('month', mo, 'genre', g, 'plays', c) order by mo, c desc) from (
        select to_char(p.lt, 'YYYY-MM') as mo, coalesce(ma.genres[1], 'unknown') as g, count(*) as c
        from p left join music_artists ma on ma.user_id = uid and ma.artist_key = p.akey group by 1, 2) q), '[]'::jsonb),
    'genre_top', coalesce((select jsonb_agg(jsonb_build_object('name', g, 'plays', c) order by c desc) from (
        select gg as g, count(*) as c from p join music_artists ma on ma.user_id = uid and ma.artist_key = p.akey, unnest(ma.genres[1:2]) gg group by 1 order by 2 desc limit 12) q), '[]'::jsonb),
    'discoveries', coalesce((select jsonb_agg(x order by x.plays desc, x.first_at) from (
        select max(p.artist_names[1]) as name, min(fi.first_at) as first_at, count(*) as plays from p join firsts fi on fi.akey = p.akey
        where (fi.first_at at time zone 'Europe/Berlin')::date between f and t and p.akey <> '' group by p.akey order by 3 desc limit lim) x), '[]'::jsonb),
    'sources', (select jsonb_object_agg(source, c) from (select source, count(*) c from music_plays where user_id = uid and archived_at is null group by source) s)
  ) into out;
  return out;
end $f$;
revoke all on function public.music_stats(date, date, int, uuid) from public, anon;
grant execute on function public.music_stats(date, date, int, uuid) to authenticated, service_role;

alter table public.experiences add column if not exists artists text[] not null default '{}';

grant select, insert, update, delete on public.music_plays, public.music_artists, public.music_top to authenticated;
revoke all on public.music_plays, public.music_artists, public.music_top from anon;

do $$ begin
  if exists (select 1 from cron.job where jobname = 'music-sync') then perform cron.unschedule('music-sync'); end if;
end $$;
select cron.schedule('music-sync', '41 */2 * * *', $c$select net.http_post(url := 'https://eqguvoaysqspogtdmpun.supabase.co/functions/v1/music-sync/cron', body := '{}'::jsonb, headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-key', (select key from public.knowledge_cron_key where id = 1)), timeout_milliseconds := 60000)$c$);

select (select count(*) from public.music_plays) as plays, (select count(*) from cron.job where jobname = 'music-sync') as cron_job;
