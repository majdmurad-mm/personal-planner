-- 20261203002100_actions_done_at.sql
-- Planner V2 step 3 (Time): when a task was done.
--   * actions.done_at: the moment done turned true.
--   * Backfill from activity_log only: the latest logged change from not-done to done that was not undone
--     (or the insert, when the task was created already done). Tasks the log cannot date stay empty.
--     The task's own date is never used as a guess.
--   * A trigger keeps it true from now on for every writer (page, connector, voice): ticking sets done_at
--     to now unless the writer gave a time, unticking clears it.
-- Safe to re-run: the backfill only fills empty values.
-- Rollback: supabase/migrations/rollback/20261203002100_actions_done_at.down.sql

alter table public.actions add column if not exists done_at timestamptz;

do $$ begin
  if to_regclass('public.activity_log') is not null then
    update public.actions a set done_at = t.at
    from (
      select row_id, max(created_at) as at from public.activity_log
      where table_name = 'actions' and undone_at is null
        and ((op = 'update' and coalesce((before->>'done')::boolean, false) = false and (after->>'done')::boolean = true)
          or (op = 'insert' and (after->>'done')::boolean = true))
      group by row_id
    ) t
    where a.id = t.row_id and a.done and a.done_at is null;
  end if;
end $$;

create or replace function public.time_actions_done_at() returns trigger language plpgsql set search_path = '' as $$
begin
  if not coalesce(new.done, false) then
    new.done_at := null;
  elsif tg_op = 'INSERT' or not coalesce(old.done, false) then
    new.done_at := coalesce(new.done_at, now());
  else
    new.done_at := coalesce(new.done_at, old.done_at);
  end if;
  return new;
end $$;
drop trigger if exists time_actions_done_at on public.actions;
create trigger time_actions_done_at before insert or update on public.actions for each row execute function public.time_actions_done_at();

create index if not exists actions_user_done_at on public.actions (user_id, done_at) where done_at is not null;

-- check (counts only)
select count(*) filter (where done) as done_tasks, count(*) filter (where done and done_at is not null) as dated, count(*) filter (where done and done_at is null) as not_dated from public.actions;
