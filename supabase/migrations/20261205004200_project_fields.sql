-- 20261205004200_project_fields.sql
-- Planner V2 step 4: what the standard project template needs. Every project in the planner can use it;
-- work projects use it first.
--   * side: which side of Work a project is on (google, ardform); empty for projects outside Work. Goals get it
--     too, so tasks filed directly under a work goal show on the right side.
--   * status: active, waiting, paused, done. The old done flag stays and follows it (both ways), so older pages
--     keep working. Existing rows: done → done, the rest → active.
--   * start_date, end_date (the old due stays: it is the project's own deadline).
--   * client (client or partner), aim, summary, key_links ([{ "label": …, "url": … }]).
--   * info_fields: which small fields the project's info bar shows, in order. Allowed names:
--     status, deadline, client, hours, money, progress. Empty = the default set.
-- Safe to re-run.
-- Rollback: supabase/migrations/rollback/20261205004200_project_fields.down.sql

alter table public.projects add column if not exists side text;
alter table public.projects add column if not exists status text;
alter table public.projects add column if not exists start_date date;
alter table public.projects add column if not exists end_date date;
alter table public.projects add column if not exists client text;
alter table public.projects add column if not exists aim text;
alter table public.projects add column if not exists summary text;
alter table public.projects add column if not exists key_links jsonb not null default '[]'::jsonb;
alter table public.projects add column if not exists info_fields jsonb not null default '[]'::jsonb;
alter table public.goals add column if not exists side text;

update public.projects set status = case when done then 'done' else 'active' end where status is null;
alter table public.projects alter column status set default 'active';
alter table public.projects alter column status set not null;

alter table public.projects drop constraint if exists projects_side_check;
alter table public.projects add constraint projects_side_check check (side is null or side in ('google', 'ardform'));
alter table public.goals drop constraint if exists goals_side_check;
alter table public.goals add constraint goals_side_check check (side is null or side in ('google', 'ardform'));
alter table public.projects drop constraint if exists projects_status_check;
alter table public.projects add constraint projects_status_check check (status in ('active', 'waiting', 'paused', 'done'));
alter table public.projects drop constraint if exists projects_dates_check;
alter table public.projects add constraint projects_dates_check check (end_date is null or start_date is null or end_date >= start_date);
alter table public.projects drop constraint if exists projects_info_fields_check;
alter table public.projects add constraint projects_info_fields_check check (jsonb_typeof(info_fields) = 'array');
alter table public.projects drop constraint if exists projects_key_links_check;
alter table public.projects add constraint projects_key_links_check check (jsonb_typeof(key_links) = 'array');

-- status and done stay in step, whoever writes
create or replace function public.project_status_sync() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.status is null then new.status := case when coalesce(new.done, false) then 'done' else 'active' end; end if;
    new.done := new.status = 'done';
  elsif new.status is distinct from old.status then
    new.done := new.status = 'done';
  elsif new.done is distinct from old.done then
    new.status := case when new.done then 'done' when old.status = 'done' then 'active' else old.status end;
  end if;
  return new;
end $$;
drop trigger if exists project_status_sync on public.projects;
create trigger project_status_sync before insert or update on public.projects for each row execute function public.project_status_sync();

-- check (counts only)
select status, count(*) from public.projects group by 1 order by 1;
