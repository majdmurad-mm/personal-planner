-- 20261221020200_v27_people_links.sql
-- Planner V2.7 add-on: trips (and any milestone) are attached to the people on them, and a person's home can be a saved
-- place.
--   milestone_people   a milestone ↔ person link (many to many) with an optional role: with, visiting, stayed with.
--                      Archived, never deleted; one live link per milestone and person. Owner-only RLS like the other
--                      people tables; every change is logged (activity_log) so it can be undone.
--   people.home_place_id   a saved place (points_of_interest) that is this person's home: their home pin follows it
--   people.home_address    the address text their home pin was geocoded from (optional)
-- Experiences already link people (experiences.people, a uuid array); that stays as it is.
-- The owner's links (which trips, which people) are applied on production from data/private/v27/, not in this public
-- repo. Safe to re-run. Rollback: supabase/migrations/rollback/20261221020200_v27_people_links.down.sql
create table if not exists public.milestone_people (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id),
  milestone_id  uuid not null references public.milestones (id) on delete cascade,
  person_id     uuid not null references public.people (id) on delete cascade,
  role          text check (role is null or role in ('with', 'visiting', 'stayed with')),
  source        text not null default 'claude' check (source in ('me', 'claude', 'voice')),
  archived_at   timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create unique index if not exists milestone_people_live on public.milestone_people (milestone_id, person_id) where archived_at is null;
create index if not exists milestone_people_person on public.milestone_people (user_id, person_id) where archived_at is null;
alter table public.milestone_people enable row level security;
drop policy if exists "own rows only" on public.milestone_people;
create policy "own rows only" on public.milestone_people for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.milestone_people from anon;
grant select, insert, update on public.milestone_people to authenticated;
drop trigger if exists log_activity on public.milestone_people;
create trigger log_activity after insert or delete or update on public.milestone_people for each row execute function log_activity();

alter table public.people add column if not exists home_place_id uuid references public.points_of_interest (id) on delete set null;
alter table public.people add column if not exists home_address text;

select (select count(*) from public.milestone_people) as links, (select count(*) from public.people where home_place_id is not null) as homes_from_places;
