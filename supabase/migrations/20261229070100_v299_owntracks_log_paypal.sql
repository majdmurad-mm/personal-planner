-- Planner V2.9.9: what arrives at the OwnTracks endpoint per day (counts only, never coordinates), and the bank's own
-- words for a transaction whose counterparty was filled from a PayPal receipt.
--
-- owntracks_log: one row per user and Berlin day. counts = { posts, messages, by_type: { location, status, transition,
-- waypoint, lwt, ... }, by_trigger: { p, c, u, t, v, ... } (OwnTracks' "t" field of location messages), new, resent,
-- stale (a location whose fix time is more than 2 hours before it arrived), rejected: { bad_coords, too_old, future } }.
-- Written by the owntracks edge function (service role); the owner can read it. Rollback:
-- supabase/migrations/rollback/20261229070100_v299_owntracks_log_paypal.down.sql

create table if not exists public.owntracks_log (
  user_id    uuid not null references auth.users(id) on delete cascade,
  day        date not null,
  counts     jsonb not null default '{}'::jsonb,
  first_at   timestamptz,
  last_at    timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);
alter table public.owntracks_log enable row level security;
drop policy if exists "own owntracks log" on public.owntracks_log;
create policy "own owntracks log" on public.owntracks_log for select to authenticated using ((select auth.uid()) = user_id);
revoke all on public.owntracks_log from anon;
grant select on public.owntracks_log to authenticated;

-- the original counterparty of a bank line, kept when a PayPal receipt names the shop (purpose is never touched)
alter table public.fin_transactions add column if not exists bank_text text;
