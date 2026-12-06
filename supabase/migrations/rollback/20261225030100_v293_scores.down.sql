-- Rollback of 20261225030100_v293_scores.sql. Nothing is lost: the score history, the owner's overrides and weights
-- and the status dates are copied into backup_20261225 first (kept), then the table, columns and trigger go.
-- Safe to re-run. Revert the code that reads them first (scores.js, the connector's score tool), or it reports them missing.
create schema if not exists backup_20261225;
revoke all on schema backup_20261225 from public, anon, authenticated;
do $$ begin
  if to_regclass('public.pillar_scores') is not null then
    if to_regclass('backup_20261225.pillar_scores_v293') is null then
      execute 'create table backup_20261225.pillar_scores_v293 as table public.pillar_scores';
      execute 'alter table backup_20261225.pillar_scores_v293 enable row level security';
    end if;
    execute 'drop table public.pillar_scores';
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'planner_settings' and column_name = 'score_overrides')
     and to_regclass('backup_20261225.planner_settings_scores_v293') is null then
    execute 'create table backup_20261225.planner_settings_scores_v293 as select user_id, score_overrides, score_weights from public.planner_settings';
    execute 'alter table backup_20261225.planner_settings_scores_v293 enable row level security';
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'actions' and column_name = 'status_changed_at')
     and to_regclass('backup_20261225.actions_status_changed_v293') is null then
    execute 'create table backup_20261225.actions_status_changed_v293 as select id, status_changed_at from public.actions where status_changed_at is not null';
    execute 'alter table backup_20261225.actions_status_changed_v293 enable row level security';
  end if;
end $$;
alter table public.planner_settings drop column if exists score_overrides;
alter table public.planner_settings drop column if exists score_weights;
drop trigger if exists actions_status_changed on public.actions;
drop function if exists public.actions_status_changed();
alter table public.actions drop column if exists status_changed_at;
select 'scores rolled back; copies kept in backup_20261225' as note;
