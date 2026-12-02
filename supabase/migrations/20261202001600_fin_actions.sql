-- 20261202001600_fin_actions.sql
-- Planner V2 step 2 (Money): the standing actions from the finance reviews, with a status that can change
-- (open, waiting, done). Today they live only inside the finance snapshot; they are COPIED from the latest
-- snapshot once (when the owner has none yet). The snapshot keeps its own copy as history.
-- Safe to re-run.
-- Rollback: supabase/migrations/rollback/20261202001600_fin_actions.down.sql

create table if not exists public.fin_actions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id),
  title       text not null,
  status      text not null default 'open' check (status in ('open', 'waiting', 'done')),
  rank        int,
  note        text,
  due         date,
  done_at     timestamptz,
  source      text not null default 'review' check (source in ('review', 'snapshot', 'me', 'claude')),
  archived_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
alter table public.fin_actions enable row level security;
drop policy if exists "own rows only" on public.fin_actions;
create policy "own rows only" on public.fin_actions for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
do $$ begin
  if to_regprocedure('public.log_activity()') is not null then
    drop trigger if exists log_activity on public.fin_actions;
    create trigger log_activity after insert or update or delete on public.fin_actions for each row execute function public.log_activity();
  end if;
end $$;

with snap as (select distinct on (user_id) user_id, snapshot s from public.finance_snapshots order by user_id, as_of desc)
insert into public.fin_actions (user_id, title, status, rank, source)
select snap.user_id, trim(x->>'title'),
       case when x->>'status' ~* '(done|erledigt|complete|closed)' then 'done' when x->>'status' ~* '(wait|pending|warte)' then 'waiting' else 'open' end,
       nullif(x->>'rank', '')::int, 'snapshot'
from snap, jsonb_array_elements(coalesce(snap.s->'actions', '[]'::jsonb)) x
where coalesce(trim(x->>'title'), '') <> ''
  and not exists (select 1 from public.fin_actions f where f.user_id = snap.user_id);

-- check (counts only)
select status, count(*) from public.fin_actions where archived_at is null group by 1 order by 1;
