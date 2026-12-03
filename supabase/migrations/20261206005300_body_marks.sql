-- 20261206005300_body_marks.sql
-- 3D body step 4: medical highlights. A medical item marks a part of the 3D body, so the part lights up and
-- clicking it shows the item. One row per (item, part); an item can mark several parts.
--   item_kind / item_id: appointment = health_appointments, document = knowledge_items (a letter, a lab result,
--   a scan), period = health_status (a sick or injured period).
-- Body notes (pain, condition, check-up …) carry their own part (20261206005200), so they are not listed here.
-- Archive, never delete: removing a mark sets archived_at. Safe to re-run.
-- Needs: 20261202000600_medical.sql.
-- Rollback: supabase/migrations/rollback/20261206005300_body_marks.down.sql

create table if not exists public.body_marks (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id),
  part        text not null check (length(part) between 1 and 160),
  part_name   text not null check (length(part_name) between 1 and 200),
  layer       text not null check (layer in ('muscle', 'skeleton', 'organ', 'outer')),
  item_kind   text not null check (item_kind in ('appointment', 'document', 'period')),
  item_id     uuid not null,
  point       real[] check (point is null or (array_length(point, 1) = 3 and array_ndims(point) = 1)),
  added_by    text not null default 'me' check (added_by in ('me', 'claude', 'voice')),
  archived_at timestamptz,
  created_at  timestamptz not null default now()
);
create unique index if not exists body_marks_live_unique on public.body_marks (user_id, item_kind, item_id, part) where archived_at is null;
create index if not exists body_marks_user_part on public.body_marks (user_id, part) where archived_at is null;
alter table public.body_marks enable row level security;
drop policy if exists "own rows only" on public.body_marks;
create policy "own rows only" on public.body_marks for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.body_marks from anon;
do $$ begin
  if to_regprocedure('public.log_activity()') is not null then
    drop trigger if exists log_activity on public.body_marks;
    create trigger log_activity after insert or update or delete on public.body_marks for each row execute function public.log_activity();
  end if;
end $$;

-- check (counts only)
select count(*) as marks from public.body_marks;
