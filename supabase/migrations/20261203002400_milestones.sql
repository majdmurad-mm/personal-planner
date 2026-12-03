-- 20261203002400_milestones.sql
-- Planner V2 step 3 (Time): milestones, drawn as pins on the timeline.
--   * A milestone has an exact date, or only a year (and month) when that is all that is known.
--     sort_date is where it sits on the timeline either way.
--   * kind: education, work, move, travel, personal, health, other.
--   * chapter_id links it to a life chapter; note_id to the note that tells its story.
--   * health_milestones is LINKED, not folded in: that table holds one running counter per kind for the
--     Health page ("since" dates), which is a different job. Its rows are copied here once as kind 'health'
--     (legacy_table / legacy_id point back), and the connector keeps the copy in step. The old table stays.
-- No personal rows are written here.
-- Safe to re-run.
-- Rollback: supabase/migrations/rollback/20261203002400_milestones.down.sql

create table if not exists public.milestones (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users (id),
  title        text not null,
  date         date,
  year         int check (year is null or year between 1900 and 2200),
  month        int check (month is null or month between 1 and 12),
  sort_date    date generated always as (coalesce(date, make_date(year, coalesce(month, 1), 1))) stored,
  kind         text not null default 'other' check (kind in ('education', 'work', 'move', 'travel', 'personal', 'health', 'other')),
  chapter_id   uuid references public.life_chapters (id) on delete set null,
  note         text,
  note_id      uuid,
  links        jsonb not null default '[]'::jsonb,
  source       text not null default 'me' check (source in ('me', 'claude', 'voice', 'proposed', 'health')),
  legacy_table text,
  legacy_id    uuid,
  archived_at  timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint milestones_when check (date is not null or year is not null)
);
create index if not exists milestones_user_sort on public.milestones (user_id, sort_date);
create unique index if not exists milestones_legacy on public.milestones (legacy_table, legacy_id) where legacy_id is not null;
alter table public.milestones enable row level security;
drop policy if exists "own rows only" on public.milestones;
create policy "own rows only" on public.milestones for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.milestones from anon;
do $$ begin
  if to_regprocedure('public.log_activity()') is not null then
    drop trigger if exists log_activity on public.milestones;
    create trigger log_activity after insert or update or delete on public.milestones for each row execute function public.log_activity();
  end if;
end $$;

-- the Health page's counters, copied once (their text is taken as it is)
do $$ begin
  if to_regclass('public.health_milestones') is not null then
    insert into public.milestones (user_id, title, date, kind, note, source, legacy_table, legacy_id, archived_at)
    select h.user_id, initcap(replace(h.kind, '_', ' ')), h.since_date, 'health', h.note, 'health', 'health_milestones', h.id, h.archived_at
    from public.health_milestones h
    where h.since_date is not null
    on conflict do nothing;
  end if;
end $$;

-- check (counts only)
select count(*) as milestones, count(*) filter (where legacy_id is not null) as from_health from public.milestones;
