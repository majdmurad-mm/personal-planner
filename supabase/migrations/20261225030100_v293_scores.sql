-- 20261225030100_v293_scores.sql
-- Planner V2.9.3: the seven pillar scores (supabase/functions/_shared/scores.js, PPScores).
--   pillar_scores                  one row per pillar per day: the shown score, the calculated score, whether the
--                                  shown one was set by the owner, the parts (key -> 0-100) and the grief flag.
--                                  Written by PPScores.saveDaily (an upsert, at most one row per pillar per day).
--   planner_settings.score_overrides  { pillar: { value, until, set_at } }  a score the owner set by hand
--   planner_settings.score_weights    { pillar: { w: { part: pct }, set: [part, ...], at } }  weights the owner changed
--   actions.status_changed_at      when a task's status last changed (set by a trigger), so Admin can tell a task
--                                  that has been "waiting" for weeks. Empty for older rows (created_at stands in).
-- Owner-only ("own rows only"), like every other table. Safe to re-run. Run after 20261225030000_v293_backup.sql.
-- Rollback: supabase/migrations/rollback/20261225030100_v293_scores.down.sql
create table if not exists public.pillar_scores (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  pillar text not null check (pillar in ('health', 'money', 'time', 'work', 'people', 'spirit', 'admin')),
  date date not null,
  score int check (score between 0 and 100),
  calculated int check (calculated between 0 and 100),
  manual boolean not null default false,
  parts jsonb not null default '{}'::jsonb,
  grief boolean not null default false,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pillar_scores_once unique (user_id, pillar, date)
);
create index if not exists pillar_scores_user_pillar_date on public.pillar_scores (user_id, pillar, date desc);
alter table public.pillar_scores enable row level security;
drop policy if exists "own rows only" on public.pillar_scores;
create policy "own rows only" on public.pillar_scores for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

alter table public.planner_settings add column if not exists score_overrides jsonb not null default '{}'::jsonb;
alter table public.planner_settings add column if not exists score_weights jsonb not null default '{}'::jsonb;

alter table public.actions add column if not exists status_changed_at timestamptz;
create or replace function public.actions_status_changed() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.status is not null and new.status_changed_at is null then new.status_changed_at := now(); end if;
  elsif new.status is distinct from old.status then
    new.status_changed_at := now();
  end if;
  return new;
end $$;
drop trigger if exists actions_status_changed on public.actions;
create trigger actions_status_changed before insert or update of status on public.actions
  for each row execute function public.actions_status_changed();

select (select count(*) from public.pillar_scores) as pillar_scores_rows,
  (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'planner_settings' and column_name in ('score_overrides', 'score_weights')) as settings_columns,
  (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'actions' and column_name = 'status_changed_at') as actions_column;
