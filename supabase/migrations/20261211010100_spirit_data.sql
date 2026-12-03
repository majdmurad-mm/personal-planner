-- 20261211010100_spirit_data.sql
-- Spirit pillar: mood, life force, day summaries as cards, journal suggestions, experiences.
--   day_summaries.cards   small topic cards: [{ id, title, summary, kind: practical|personal, pillar, project_id,
--                         source: conversation|voice|note, tone (-2..2, personal only), emotion, emotion2 }]
--                         One live summary per day (merged into, never overwritten).
--   health_checkins.emotion, emotion2   the owner's own emotion on a check-in (it always wins)
--   day_moods             a day's mood set or corrected by the owner (amplitude -2..2, emotion, status confirmed)
--   journal_suggestions   drafts Claude suggests; they only become a journal entry when the owner accepts
--   experiences           travel, concerts, events, nice things, inspiration; planned trips show ahead
--   spirit_settings       the life force half-life and the boost per type (tunable)
-- Every table: RLS, each row its owner's; archived, never deleted. Safe to re-run.
-- Rollback: supabase/migrations/rollback/20261211010100_spirit_data.down.sql
alter table public.day_summaries add column if not exists cards jsonb not null default '[]'::jsonb;
alter table public.day_summaries add column if not exists updated_at timestamptz not null default now();
create unique index if not exists day_summaries_one_per_day on public.day_summaries (user_id, date) where archived_at is null;

alter table public.health_checkins add column if not exists emotion text, add column if not exists emotion2 text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'health_checkins_emotion_check') then
    alter table public.health_checkins add constraint health_checkins_emotion_check check ((emotion is null or emotion in ('happy','calm','sad','angry','anxious','tired','overwhelmed')) and (emotion2 is null or emotion2 in ('happy','calm','sad','angry','anxious','tired','overwhelmed')));
  end if;
end $$;

create table if not exists public.day_moods (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  date date not null,
  amplitude smallint check (amplitude is null or amplitude between -2 and 2),
  emotion text check (emotion is null or emotion in ('happy','calm','sad','angry','anxious','tired','overwhelmed')),
  emotion2 text check (emotion2 is null or emotion2 in ('happy','calm','sad','angry','anxious','tired','overwhelmed')),
  status text not null default 'confirmed' check (status in ('confirmed','guessed')),
  source text not null default 'me' check (source in ('me','voice','claude')),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
create unique index if not exists day_moods_one_per_day on public.day_moods (user_id, date) where archived_at is null;

create table if not exists public.journal_suggestions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  date date not null,
  title text,
  text text not null,
  status text not null default 'pending' check (status in ('pending','accepted','dismissed')),
  journal_id uuid,
  source text not null default 'claude' check (source in ('claude','voice')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  archived_at timestamptz
);
create index if not exists journal_suggestions_user_idx on public.journal_suggestions (user_id, status, date desc);

create table if not exists public.experiences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  date date not null,
  end_date date,
  title text not null,
  type text not null check (type in ('travel','concert','event','nice','inspiration')),
  size text not null default 'medium' check (size in ('small','medium','big')),
  status text not null default 'done' check (status in ('done','planned')),
  place text,
  people uuid[] not null default '{}',
  note text,
  photos text[] not null default '{}',
  source text not null default 'me' check (source in ('me','claude','voice','moved')),
  moved_from_event uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  check (end_date is null or end_date >= date)
);
create index if not exists experiences_user_date_idx on public.experiences (user_id, date desc);

create table if not exists public.spirit_settings (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  half_life_days numeric not null default 21 check (half_life_days between 3 and 180),
  boosts jsonb not null default '{}'::jsonb,           -- overrides of the defaults in _shared/spirit.js
  updated_at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['day_moods', 'journal_suggestions', 'experiences', 'spirit_settings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "own rows" on public.%I', t);
    execute format('create policy "own rows" on public.%I for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
-- check (counts only)
select (select count(*) from public.day_moods) as moods, (select count(*) from public.journal_suggestions) as suggestions,
       (select count(*) from public.experiences) as experiences, (select count(*) from public.day_summaries where archived_at is null) as summaries;
