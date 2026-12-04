-- 20261214013200_person_moments.sql
-- Data pass 1.2: a person moment per mention (from a day summary, a note, a contact, by voice or by Claude):
--   person (null while the name is unmatched), date, source + source_id, a one-line summary, tone
--   (positive, neutral, strained, conflict), is_contact (a real contact: it also moves people.last_contact_at).
--   An unclear name is never guessed: status 'unmatched', name_said and candidates (person ids) are kept, and the
--   People page lists it under "Who's this?" until the owner picks one (or dismisses it).
-- people.aliases: other names a person is called by, used for matching.
-- Private like notes: owner-only RLS, no anon access. No rows are written here.
-- Safe to re-run. Rollback: supabase/migrations/rollback/20261214013200_person_moments.down.sql
create table if not exists public.person_moments (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id),
  person_id   uuid references public.people (id) on delete set null,
  date        date not null,
  source      text not null default 'claude' check (source in ('day_summary', 'note', 'contact', 'voice', 'claude', 'me')),
  source_id   uuid,
  summary     text not null check (length(summary) between 1 and 300),
  tone        text not null default 'neutral' check (tone in ('positive', 'neutral', 'strained', 'conflict')),
  is_contact  boolean not null default false,
  status      text not null default 'matched' check (status in ('matched', 'unmatched', 'dismissed')),
  name_said   text,
  candidates  uuid[] not null default '{}',
  archived_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint person_moments_who check (person_id is not null or status <> 'matched')
);
create index if not exists person_moments_person on public.person_moments (user_id, person_id, date desc);
create index if not exists person_moments_open on public.person_moments (user_id, status) where status = 'unmatched';
alter table public.person_moments enable row level security;
drop policy if exists "own rows only" on public.person_moments;
create policy "own rows only" on public.person_moments for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.person_moments from anon;
do $$ begin
  if to_regprocedure('public.log_activity()') is not null then
    drop trigger if exists log_activity on public.person_moments;
    create trigger log_activity after insert or update or delete on public.person_moments for each row execute function public.log_activity();
  end if;
end $$;
alter table public.people add column if not exists aliases text[] not null default '{}';
select (select count(*) from public.person_moments) moments, (select count(*) from public.people where aliases <> '{}') with_aliases;
