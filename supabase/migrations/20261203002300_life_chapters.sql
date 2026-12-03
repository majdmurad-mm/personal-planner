-- 20261203002300_life_chapters.sql
-- Planner V2 step 3 (Time): the chapters of a life, drawn as bands on the timeline.
--   * end_date is empty while a chapter is ongoing.
--   * Chapters may overlap (where I lived, where I worked); the page draws overlapping ones in separate lanes.
--   * start_precision / end_precision say how exact a date is (day, month or year), so "around autumn 2014"
--     is stored honestly and not shown as an exact day.
--   * source 'proposed' marks a chapter suggested from existing data that the owner has not confirmed yet.
--   * links: notes and Knowledge documents attached to the chapter, as [{ "kind": "note" | "doc", "id": … }].
--     This is the interim home until the shared links table exists.
-- No rows are inserted here: chapters are personal and live only in the database.
-- Safe to re-run.
-- Rollback: supabase/migrations/rollback/20261203002300_life_chapters.down.sql

create table if not exists public.life_chapters (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references auth.users (id),
  title           text not null,
  kind            text not null default 'other' check (kind in ('place', 'education', 'work', 'relationship', 'other')),
  place           text,
  start_date      date not null,
  end_date        date,
  start_precision text not null default 'day' check (start_precision in ('day', 'month', 'year')),
  end_precision   text not null default 'day' check (end_precision in ('day', 'month', 'year')),
  area            text,
  colour          text,
  summary         text,
  links           jsonb not null default '[]'::jsonb,
  source          text not null default 'me' check (source in ('me', 'claude', 'voice', 'proposed')),
  archived_at     timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint life_chapters_dates check (end_date is null or end_date >= start_date)
);
create index if not exists life_chapters_user_start on public.life_chapters (user_id, start_date);
alter table public.life_chapters enable row level security;
drop policy if exists "own rows only" on public.life_chapters;
create policy "own rows only" on public.life_chapters for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.life_chapters from anon;
do $$ begin
  if to_regprocedure('public.log_activity()') is not null then
    drop trigger if exists log_activity on public.life_chapters;
    create trigger log_activity after insert or update or delete on public.life_chapters for each row execute function public.log_activity();
  end if;
end $$;

-- check (counts only)
select count(*) as chapters from public.life_chapters;
