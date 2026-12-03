-- 20261205004500_milestone_project.sql
-- Planner V2 step 4: a milestone can belong to a project (shown on the project's small timeline).
-- Safe to re-run.
-- Rollback: supabase/migrations/rollback/20261205004500_milestone_project.down.sql

alter table public.milestones add column if not exists project_id uuid references public.projects (id) on delete set null;
create index if not exists milestones_project on public.milestones (project_id) where project_id is not null;

-- check (counts only)
select count(*) filter (where project_id is not null) as with_project from public.milestones;
