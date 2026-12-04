-- Rollback of 20261214013100_pillar_links_more.sql: the two new links go (the backfill only filled them).
drop index if exists public.habits_pillar;
drop index if exists public.day_summaries_pillar;
alter table public.habits drop column if exists pillar, drop column if exists second_pillars;
alter table public.day_summaries drop column if exists pillar, drop column if exists second_pillars;
select 'pillar_links_more rolled back' as note;
