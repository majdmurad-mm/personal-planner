-- 20261205004600_project_stats.sql
-- Planner V2 step 4: the numbers a project's info bar shows, as a view.
--   tasks_open / tasks_done / tasks_waiting: tasks whose parent is the project, plus tasks linked to it.
--     A task counts as waiting when its title or notes start with "Waiting".
--   progress_pct: done out of all (empty when the project has no tasks).
--   hours: done tasks (their duration) and past linked events, in hours; default_hours: the part that comes
--     from default durations.
--   next_deadline: the earliest of the project's own due date, open deadline tasks and future milestones.
--   earned / invoiced / open_amount / open_invoices: from linked transactions and the project's invoices.
--     Always empty for a Google project: that work is paid by salary, which already sits in Money.
-- security_invoker: the view runs with the reader's own row level security.
-- Safe to re-run (create or replace).
-- Rollback: supabase/migrations/rollback/20261205004600_project_stats.down.sql

create or replace view public.project_stats with (security_invoker = true) as
with p as (select id, user_id, side, due from public.projects),
t as (
  select p.id as project_id, a.done, a.title, a.notes_md, a.kind, a.date, a.duration_minutes, a.duration_source, a.all_day
  from p join public.actions a on a.archived_at is null and ((a.parent_type = 'project' and a.parent_id = p.id)
     or exists (select 1 from public.links l where l.archived_at is null and l.from_kind = 'project' and l.from_id = p.id and l.to_kind = 'task' and l.to_id = a.id))
),
ev as (
  select p.id as project_id, e.date, e.duration_minutes, e.all_day from p
  join public.links l on l.archived_at is null and l.from_kind = 'project' and l.from_id = p.id and l.to_kind = 'event'
  join public.events e on e.id = l.to_id and e.archived_at is null
),
money as (
  select l.from_id as project_id, sum(case when x.amount > 0 then x.amount end) as earned
  from public.links l join public.fin_transactions x on x.id = l.to_id and x.archived_at is null
  where l.archived_at is null and l.from_kind = 'project' and l.to_kind = 'transaction'
  group by 1
),
inv as (
  select i.project_id,
         sum(i.amount) filter (where i.status <> 'cancelled') as invoiced,
         sum(i.amount) filter (where i.status = 'open') as open_amount,
         count(*) filter (where i.status = 'open') as open_invoices,
         min(i.due_on) filter (where i.status = 'open') as next_payment_due
  from public.fin_invoices i where i.archived_at is null and i.project_id is not null
  group by 1
),
today as (select (now() at time zone 'Europe/Berlin')::date as d)
select p.id as project_id, p.user_id, p.side,
  (select count(*) from t where t.project_id = p.id and not t.done)::int as tasks_open,
  (select count(*) from t where t.project_id = p.id and t.done)::int as tasks_done,
  (select count(*) from t where t.project_id = p.id and not t.done and (t.title ~* '^\s*waiting' or coalesce(t.notes_md, '') ~* '^\s*waiting'))::int as tasks_waiting,
  case when (select count(*) from t where t.project_id = p.id) = 0 then null
       else round(100.0 * (select count(*) from t where t.project_id = p.id and t.done) / (select count(*) from t where t.project_id = p.id)) end::int as progress_pct,
  round(((select coalesce(sum(t.duration_minutes), 0) from t where t.project_id = p.id and t.done and not coalesce(t.all_day, false))
       + (select coalesce(sum(ev.duration_minutes), 0) from ev, today where ev.project_id = p.id and ev.date <= today.d and not coalesce(ev.all_day, false))) / 60.0, 1) as hours,
  round((select coalesce(sum(t.duration_minutes), 0) from t where t.project_id = p.id and t.done and t.duration_source = 'default' and not coalesce(t.all_day, false)) / 60.0, 1) as default_hours,
  (select min(x.d) from today, lateral (
     select p.due as d where p.due >= today.d
     union all select t.date from t where t.project_id = p.id and not t.done and t.kind = 'deadline' and t.date >= today.d
     union all select m.sort_date from public.milestones m where m.project_id = p.id and m.archived_at is null and m.sort_date >= today.d) x) as next_deadline,
  case when p.side = 'google' then null else money.earned end as earned,
  case when p.side = 'google' then null else inv.invoiced end as invoiced,
  case when p.side = 'google' then null else inv.open_amount end as open_amount,
  case when p.side = 'google' then null else inv.open_invoices end::int as open_invoices,
  case when p.side = 'google' then null else inv.next_payment_due end as next_payment_due
from p left join money on money.project_id = p.id left join inv on inv.project_id = p.id;

revoke all on public.project_stats from anon;
grant select on public.project_stats to authenticated;

-- check (counts only)
select count(*) as projects, count(progress_pct) as with_tasks from public.project_stats;
