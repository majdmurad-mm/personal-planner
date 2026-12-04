-- 20261215014200_pillar_backfill.sql
-- Follow-up step 2: every goal, project, task, event, note and habit with no pillar but an old area gets one:
--   Maintenance → admin · Career → work · Finance → money · Health → health · Relationships → people · Sol → spirit
--   Growth → skills when the title is about learning (learn, course, study, lesson, class, language, exam, read a book,
--   and the German words), otherwise spirit. pillar_from_area() covers the rest (Home, Admin, Life …).
-- Only empty links are filled; the old area columns stay as the fallback. Rows with no area stay empty ("No pillar").
-- Safe to re-run. Run after 20261215014100_pillar_admin.sql.
-- Rollback: supabase/migrations/rollback/20261215014200_pillar_backfill.down.sql (empties exactly the links filled here)
create or replace function public.pillar_for_item(area text, title text) returns text language sql immutable set search_path = '' as $$
  select case when lower(btrim(coalesce(area, ''))) = 'growth'
    then case when coalesce(title, '') ~* '(learn|course|study|studies|lesson|class|language|exam|tutorial|lecture|read(ing)? a book|lernen|kurs|sprache|prüfung|unterricht|fahrschule|driving)' then 'skills' else 'spirit' end
    else public.pillar_from_area(area) end
$$;
drop table if exists pg_temp.backfill_log; create temp table backfill_log (t text, id uuid, pillar text);
with u as (update public.goals set pillar = public.pillar_for_item(category, title) where pillar is null and coalesce(btrim(category), '') <> '' and public.pillar_for_item(category, title) is not null returning 'goals'::text t, id, pillar) insert into backfill_log select * from u;
with u as (update public.projects set pillar = public.pillar_for_item(categories->>0, title) where pillar is null and jsonb_typeof(categories) = 'array' and coalesce(categories->>0, '') <> '' and public.pillar_for_item(categories->>0, title) is not null returning 'projects'::text, id, pillar) insert into backfill_log select * from u;
with u as (update public.actions set pillar = public.pillar_for_item(category, title) where pillar is null and coalesce(btrim(category), '') <> '' and public.pillar_for_item(category, title) is not null returning 'actions'::text, id, pillar) insert into backfill_log select * from u;
with u as (update public.events set pillar = public.pillar_for_item(category, title) where pillar is null and coalesce(btrim(category), '') <> '' and public.pillar_for_item(category, title) is not null returning 'events'::text, id, pillar) insert into backfill_log select * from u;
with u as (update public.journal set pillar = public.pillar_for_item(categories->>0, coalesce(title, left(text, 120))) where pillar is null and jsonb_typeof(categories) = 'array' and coalesce(categories->>0, '') <> '' and public.pillar_for_item(categories->>0, coalesce(title, left(text, 120))) is not null returning 'journal'::text, id, pillar) insert into backfill_log select * from u;
-- habits have no area of their own: one without a pillar takes its goal's
with u as (update public.habits h set pillar = g.pillar from public.goals g where h.pillar is null and g.id = h.goal_id and g.pillar is not null returning 'habits'::text, h.id, h.pillar) insert into backfill_log select * from u;
-- counts: moved per pillar, then what is still "No pillar"
select 'moved' as what, pillar, count(*) n from backfill_log group by pillar
union all select 'still no pillar', t, n from (
  select 'goals' t, count(*) n from public.goals where pillar is null and archived_at is null union all
  select 'projects', count(*) from public.projects where pillar is null and archived_at is null union all
  select 'actions', count(*) from public.actions where pillar is null and archived_at is null union all
  select 'events', count(*) from public.events where pillar is null and archived_at is null union all
  select 'journal', count(*) from public.journal where pillar is null and archived_at is null union all
  select 'habits', count(*) from public.habits where pillar is null) x;
