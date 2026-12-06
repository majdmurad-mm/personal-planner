-- 20261225030000_v293_backup.sql
-- Planner V2.9.3. Run FIRST. Copies the tables this round touches into the private schema backup_20261225.
-- Nothing in public is changed. Safe to re-run (a table already copied is left as it is).
-- Rollback: supabase/migrations/rollback/20261225030000_v293_backup.down.sql (keeps the backup).
create schema if not exists backup_20261225;
revoke all on schema backup_20261225 from public, anon, authenticated;
do $$
declare t text;
begin
  foreach t in array array['life_chapters', 'milestones', 'milestone_people', 'goals', 'projects', 'actions', 'people', 'person_links', 'person_moments', 'location_names', 'location_visits', 'location_settings', 'points_of_interest', 'day_summaries', 'planner_settings', 'pillars', 'spirit_settings', 'experiences'] loop
    if to_regclass('public.' || t) is not null and to_regclass('backup_20261225.' || t) is null then
      execute format('create table backup_20261225.%I as table public.%I', t, t);
      execute format('alter table backup_20261225.%I enable row level security', t);
    end if;
  end loop;
end $$;
select string_agg(t || ':' || (xpath('/row/n/text()', query_to_xml(format('select count(*) n from backup_20261225.%I', t), false, true, '')))[1]::text, ' ') as backup_rows
from unnest(array['life_chapters', 'milestones', 'milestone_people', 'goals', 'projects', 'actions', 'people', 'person_links', 'person_moments', 'location_names', 'location_visits', 'location_settings', 'points_of_interest', 'day_summaries', 'planner_settings', 'pillars', 'spirit_settings', 'experiences']) t where to_regclass('backup_20261225.' || t) is not null;

-- The schema itself (columns, constraints, indexes, policies, RLS flags, functions, triggers, views, buckets, cron jobs)
-- as text, so the backup holds schema and data together. First snapshot wins.
do $$ begin
  if to_regclass('backup_20261225.schema_snapshot') is null then
    create table backup_20261225.schema_snapshot (part text primary key, taken_at timestamptz not null default now(), body text);
    alter table backup_20261225.schema_snapshot enable row level security;
    insert into backup_20261225.schema_snapshot (part, body)
    select 'columns', string_agg(table_name||'.'||column_name||' '||data_type||coalesce(' default '||column_default,'')||' nullable='||is_nullable, E'
' order by table_name, ordinal_position) from information_schema.columns where table_schema='public'
    union all select 'constraints', string_agg(conrelid::regclass||' '||conname||' '||pg_get_constraintdef(oid), E'
' order by conrelid::regclass::text, conname) from pg_constraint where connamespace='public'::regnamespace
    union all select 'indexes', string_agg(indexdef, E'
' order by indexdef) from pg_indexes where schemaname='public'
    union all select 'policies', string_agg(schemaname||'.'||tablename||' '||policyname||' '||cmd||' roles='||roles::text||' using('||coalesce(qual,'')||') check('||coalesce(with_check,'')||')', E'
' order by tablename, policyname) from pg_policies where schemaname in ('public','storage')
    union all select 'rls', string_agg(relname||' rls='||relrowsecurity, E'
' order by relname) from pg_class where relnamespace='public'::regnamespace and relkind='r'
    union all select 'functions', string_agg(pg_get_functiondef(p.oid), E'

' order by proname) from pg_proc p where pronamespace='public'::regnamespace and prokind='f'
    union all select 'triggers', string_agg(pg_get_triggerdef(oid), E'
' order by tgname) from pg_trigger where not tgisinternal and tgrelid::regclass::text not like 'storage.%'
    union all select 'views', string_agg('create view '||viewname||' as '||definition, E'

' order by viewname) from pg_views where schemaname='public'
    union all select 'buckets', string_agg(id||' public='||public, E'
') from storage.buckets
    union all select 'cron', string_agg(jobname||' '||schedule, E'
') from cron.job;
  end if;
end $$;
select string_agg(part||':'||length(body), ' ' order by part) as schema_snapshot from backup_20261225.schema_snapshot;
