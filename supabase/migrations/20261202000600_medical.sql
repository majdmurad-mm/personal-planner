-- 20261202000600_medical.sql
-- Planner V2 step 1 (Health): doctor appointments and medical documents.
--   health_appointments  appointments, check-ups and tests, optionally tied to a body note (a condition).
--   health_doc_links     a Knowledge item (a letter, a lab result) tied to a body note, an appointment or a sick
--                        period. Interim: when the shared links table arrives in a later V2 step, these rows move
--                        there and this table is retired (archived, not dropped).
-- Sick and injured periods stay in health_status (no change here; the closing bug is a connector fix, step 7).
-- Safe to re-run.
-- Rollback: supabase/migrations/rollback/20261202000600_medical.down.sql

create table if not exists public.health_appointments (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users (id),
  date         date not null,
  time_of_day  time,
  kind         text not null default 'appointment' check (kind in ('appointment', 'checkup', 'test', 'vaccination')),
  title        text not null,
  practice     text,                                 -- doctor or practice, in the owner's words
  status       text not null default 'planned' check (status in ('planned', 'done', 'cancelled', 'missed')),
  body_note_id uuid references public.body_notes (id),
  note         text,
  added_by     text not null default 'me' check (added_by in ('me', 'claude', 'voice')),
  archived_at  timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists health_appointments_user_date on public.health_appointments (user_id, date) where archived_at is null;

create table if not exists public.health_doc_links (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null default auth.uid() references auth.users (id),
  knowledge_item_id uuid not null references public.knowledge_items (id),
  body_note_id      uuid references public.body_notes (id),
  appointment_id    uuid references public.health_appointments (id),
  status_id         uuid references public.health_status (id),
  added_by          text not null default 'me' check (added_by in ('me', 'claude', 'voice')),
  archived_at       timestamptz,
  created_at        timestamptz not null default now(),
  constraint health_doc_links_one_target check (num_nonnulls(body_note_id, appointment_id, status_id) = 1)
);
create unique index if not exists health_doc_links_unique on public.health_doc_links
  (knowledge_item_id, coalesce(body_note_id, appointment_id, status_id)) where archived_at is null;

do $$
declare t text;
begin
  foreach t in array array['health_appointments', 'health_doc_links'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "own rows only" on public.%I', t);
    execute format('create policy "own rows only" on public.%I for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    if to_regprocedure('public.log_activity()') is not null then
      execute format('drop trigger if exists log_activity on public.%I', t);
      execute format('create trigger log_activity after insert or update or delete on public.%I for each row execute function public.log_activity()', t);
    end if;
  end loop;
end $$;

-- check
select (select count(*) from public.health_appointments) as appointments, (select count(*) from public.health_doc_links) as doc_links;
