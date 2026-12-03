-- Rollback of 20261211010100_spirit_data.sql. The new tables move into rollback_20261211 (kept, never deleted) and the
-- new columns' values are copied there before the columns are removed.
create schema if not exists rollback_20261211;
revoke all on schema rollback_20261211 from public, anon, authenticated;
do $$
declare t text;
begin
  if to_regclass('rollback_20261211.day_summary_cards') is null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'day_summaries' and column_name = 'cards') then
    create table rollback_20261211.day_summary_cards as select id, cards, updated_at from public.day_summaries;
    create table rollback_20261211.checkin_emotions as select id, emotion, emotion2 from public.health_checkins;
    alter table rollback_20261211.day_summary_cards enable row level security;
    alter table rollback_20261211.checkin_emotions enable row level security;
  end if;
  foreach t in array array['day_moods', 'journal_suggestions', 'experiences', 'spirit_settings'] loop
    if to_regclass('public.' || t) is not null and to_regclass('rollback_20261211.' || t) is null then
      execute format('drop policy if exists "own rows" on public.%I', t);
      execute format('alter table public.%I set schema rollback_20261211', t);
    end if;
  end loop;
end $$;
drop index if exists public.day_summaries_one_per_day;
alter table public.day_summaries drop column if exists cards, drop column if exists updated_at;
alter table public.health_checkins drop constraint if exists health_checkins_emotion_check;
alter table public.health_checkins drop column if exists emotion, drop column if exists emotion2;
