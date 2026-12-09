-- 20261229070000_v299_backup.sql
-- Planner V2.9.9. Run FIRST. Copies the tables this round touches into the private schema backup_20261229.
-- Nothing in public is changed. Safe to re-run (a table already copied is left as it is).
-- Rollback: supabase/migrations/rollback/20261229070000_v299_backup.down.sql (keeps the backup).
create schema if not exists backup_20261229;
revoke all on schema backup_20261229 from public, anon, authenticated;
do $$
declare t text;
begin
  foreach t in array array['day_summaries', 'pillar_scores', 'planner_settings', 'actions', 'projects', 'goals', 'gps_pings', 'location_visits', 'location_settings', 'location_names', 'sync_status', 'fin_transactions', 'fin_rules', 'fin_imports'] loop
    if to_regclass('public.' || t) is not null and to_regclass('backup_20261229.' || t) is null then
      execute format('create table backup_20261229.%I as table public.%I', t, t);
      execute format('alter table backup_20261229.%I enable row level security', t);
    end if;
  end loop;
end $$;
select string_agg(t || ':' || (xpath('/row/n/text()', query_to_xml(format('select count(*) n from backup_20261229.%I', t), false, true, '')))[1]::text, ' ') as backup_rows
from unnest(array['day_summaries', 'pillar_scores', 'planner_settings', 'actions', 'projects', 'goals', 'gps_pings', 'location_visits', 'location_settings', 'location_names', 'sync_status', 'fin_transactions', 'fin_rules', 'fin_imports']) t where to_regclass('backup_20261229.' || t) is not null;

-- The schema itself (columns, constraints, indexes, policies, RLS flags, functions, triggers, views, buckets, cron jobs)
-- as text, so the backup holds schema and data together. First snapshot wins.
do $$ begin
  if to_regclass('backup_20261229.schema_snapshot') is null then
    create table backup_20261229.schema_snapshot (part text primary key, taken_at timestamptz not null default now(), body text);
    alter table backup_20261229.schema_snapshot enable row level security;
    insert into backup_20261229.schema_snapshot (part, body)
    select 'columns', string_agg(table_name||'.'||column_name||' '||data_type||coalesce(' default '||column_default,'')||' nullable='||is_nullable, chr(10) order by table_name, ordinal_position) from information_schema.columns where table_schema='public'
    union all select 'constraints', string_agg(conrelid::regclass||' '||conname||' '||pg_get_constraintdef(oid), chr(10) order by conrelid::regclass::text, conname) from pg_constraint where connamespace='public'::regnamespace
    union all select 'indexes', string_agg(indexdef, chr(10) order by indexdef) from pg_indexes where schemaname='public'
    union all select 'policies', string_agg(schemaname||'.'||tablename||' '||policyname||' '||cmd||' roles='||roles::text||' using('||coalesce(qual,'')||') check('||coalesce(with_check,'')||')', chr(10) order by tablename, policyname) from pg_policies where schemaname in ('public','storage')
    union all select 'rls', string_agg(relname||' rls='||relrowsecurity, chr(10) order by relname) from pg_class where relnamespace='public'::regnamespace and relkind='r'
    union all select 'functions', string_agg(pg_get_functiondef(p.oid), chr(10)||chr(10) order by proname) from pg_proc p where pronamespace='public'::regnamespace and prokind='f'
    union all select 'triggers', string_agg(pg_get_triggerdef(oid), chr(10) order by tgname) from pg_trigger where not tgisinternal and tgrelid::regclass::text not like 'storage.%'
    union all select 'views', string_agg('create view '||viewname||' as '||definition, chr(10)||chr(10) order by viewname) from pg_views where schemaname='public'
    union all select 'buckets', string_agg(id||' public='||public, chr(10)) from storage.buckets
    union all select 'cron', string_agg(jobname||' '||schedule, chr(10)) from cron.job;
  end if;
end $$;
select string_agg(part||':'||length(body), ' ' order by part) as schema_snapshot from backup_20261229.schema_snapshot;

-- V2.9.9: the scheduled jobs as they were
do $$ begin
  if to_regclass('backup_20261229.cron_job') is null then
    create table backup_20261229.cron_job as select jobid, jobname, schedule, command, active from cron.job;
    alter table backup_20261229.cron_job enable row level security;
  end if;
end $$;
select count(*) as cron_jobs_kept from backup_20261229.cron_job;
