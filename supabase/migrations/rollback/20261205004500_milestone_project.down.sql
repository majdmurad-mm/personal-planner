-- Rollback of 20261205004500_milestone_project.sql. Run the 004600 rollback first (the view reads this column).
-- The links are copied into rollback_20261205 first.
create schema if not exists rollback_20261205;
revoke all on schema rollback_20261205 from public, anon, authenticated;
do $$ begin
  if to_regclass('rollback_20261205.milestones_project') is null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'milestones' and column_name = 'project_id') then
    create table rollback_20261205.milestones_project as select id, project_id from public.milestones where project_id is not null;
    alter table rollback_20261205.milestones_project enable row level security;
  end if;
end $$;
drop index if exists public.milestones_project;
alter table public.milestones drop column if exists project_id;
