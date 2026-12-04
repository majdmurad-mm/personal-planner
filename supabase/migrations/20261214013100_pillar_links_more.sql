-- 20261214013100_pillar_links_more.sql
-- Data pass 1.1: habits and day summaries get the same pillar link as goals, projects, tasks, events and notes
-- (pillar → pillars.key, plus second_pillars). Backfill:
--   habits: the pillar of the habit's goal (every habit has one); second pillars stay empty.
--   day_summaries: the first card's pillar; the other cards' pillars become second pillars (there are no rows yet).
-- Only empty links are filled. Rows with nothing to go on stay empty = "No pillar". The old text columns stay.
-- Safe to re-run. Rollback: supabase/migrations/rollback/20261214013100_pillar_links_more.down.sql
do $$ declare t text; begin
  foreach t in array array['habits', 'day_summaries'] loop
    execute format('alter table public.%I add column if not exists pillar text references public.pillars (key) on update cascade', t);
    execute format('alter table public.%I add column if not exists second_pillars text[] not null default ''{}''', t);
    execute format('create index if not exists %I on public.%I (pillar)', t || '_pillar', t);
  end loop;
end $$;
update public.habits h set pillar = g.pillar from public.goals g where h.pillar is null and g.id = h.goal_id and g.pillar is not null;
update public.day_summaries d set
  pillar = nullif(d.cards->0->>'pillar', ''),
  second_pillars = coalesce((select array_agg(distinct c->>'pillar') from jsonb_array_elements(d.cards) c where coalesce(c->>'pillar', '') <> '' and c->>'pillar' is distinct from d.cards->0->>'pillar'), '{}')
where d.pillar is null and jsonb_typeof(d.cards) = 'array' and jsonb_array_length(d.cards) > 0 and (d.cards->0->>'pillar') in (select key from public.pillars);
select (select count(*) from public.habits) habits, (select count(pillar) from public.habits) habits_with_pillar,
       (select count(*) from public.day_summaries) summaries, (select count(pillar) from public.day_summaries) summaries_with_pillar;
