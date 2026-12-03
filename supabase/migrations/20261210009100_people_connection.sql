-- 20261210009100_people_connection.sql
-- People redesign: the live constellation. Each person gets
--   photo_path         their photo in the private bucket people-photos ("<user id>/<person id>.jpg"), or null
--   connection_score   0–100, from tone, contact and tie type (the formula is supabase/functions/_shared/people.js)
--   connection_parts   the three parts and what fed them (numbers only, no text)
--   score_on           the day the score was worked out
--   band               1 inner, 2 close, 3 good, 4 wider: where the person sits on the map
--   band_since         the day they moved into that band (the arrow shows for 30 days)
--   band_pin           a band the owner pinned by voice; it always wins over the score. null = not pinned
--   band_pinned_at     when it was pinned
-- and person_band_history keeps every band move (from, to, why, when). Safe to re-run.
-- Starting bands come from the circle each person already had (Outer joins Wider), so nobody jumps on day one.
-- Rollback: supabase/migrations/rollback/20261210009100_people_connection.down.sql
alter table public.people
  add column if not exists photo_path text,
  add column if not exists connection_score smallint,
  add column if not exists connection_parts jsonb,
  add column if not exists score_on date,
  add column if not exists band smallint,
  add column if not exists band_since date,
  add column if not exists band_pin smallint,
  add column if not exists band_pinned_at timestamptz;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'people_band_check') then
    alter table public.people add constraint people_band_check check (band is null or band between 1 and 4);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'people_band_pin_check') then
    alter table public.people add constraint people_band_pin_check check (band_pin is null or band_pin between 1 and 4);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'people_connection_score_check') then
    alter table public.people add constraint people_connection_score_check check (connection_score is null or connection_score between 0 and 100);
  end if;
end $$;
-- starting band: the circle the person already had (1 inner, 2 close, 3 good, 4 and 5 wider); nobody without one is placed yet
update public.people set band = least(greatest(circle, 1), 4) where band is null and circle is not null;

create table if not exists public.person_band_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  person_id uuid not null references public.people(id) on delete cascade,
  from_band smallint check (from_band is null or from_band between 1 and 4),
  to_band smallint not null check (to_band between 1 and 4),
  reason text not null default 'score' check (reason in ('score', 'pin', 'unpin', 'first')),
  changed_on date not null default current_date,
  score smallint,
  created_at timestamptz not null default now(),
  archived_at timestamptz
);
create index if not exists person_band_history_person_idx on public.person_band_history (person_id, changed_on desc);
create index if not exists person_band_history_user_idx on public.person_band_history (user_id, changed_on desc);
alter table public.person_band_history enable row level security;
drop policy if exists "own band history" on public.person_band_history;
create policy "own band history" on public.person_band_history for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
grant select, insert, update on public.person_band_history to authenticated;
grant all on public.person_band_history to service_role;
-- check (counts only)
select count(*) filter (where band is not null) as people_with_band, count(*) filter (where band is null) as people_without_band,
       (select count(*) from public.person_band_history) as history_rows
from public.people where archived_at is null;
