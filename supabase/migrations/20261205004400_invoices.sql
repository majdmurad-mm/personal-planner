-- 20261205004400_invoices.sql
-- Planner V2 step 4: invoices the owner writes for ArdForm Geo, so a project can show what is invoiced and
-- still open. Read-only bookkeeping: the planner never sends an invoice or moves money. Amounts stay in the
-- database (no amounts in code, logs or commits). An amount may be empty when it was not given.
--   status: open, paid, cancelled. paid_transaction_id: the bank transaction that paid it, once read.
--   due_precision: 'about' when only an approximate due date is known.
-- project_id links it to its project directly (an invoice always belongs to one project).
-- Safe to re-run.
-- Rollback: supabase/migrations/rollback/20261205004400_invoices.down.sql

create table if not exists public.fin_invoices (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null default auth.uid() references auth.users (id),
  project_id          uuid references public.projects (id) on delete set null,
  title               text not null,
  number              text,
  client              text,
  issued_on           date,
  due_on              date,
  due_precision       text not null default 'day' check (due_precision in ('day', 'about')),
  amount              numeric(12, 2),
  currency            text not null default 'EUR',
  status              text not null default 'open' check (status in ('open', 'paid', 'cancelled')),
  paid_on             date,
  paid_transaction_id uuid references public.fin_transactions (id) on delete set null,
  note                text,
  source              text not null default 'me' check (source in ('me', 'claude', 'voice')),
  archived_at         timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index if not exists fin_invoices_project on public.fin_invoices (user_id, project_id) where archived_at is null;
alter table public.fin_invoices enable row level security;
drop policy if exists "own rows only" on public.fin_invoices;
create policy "own rows only" on public.fin_invoices for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.fin_invoices from anon;
do $$ begin
  if to_regprocedure('public.log_activity()') is not null then
    drop trigger if exists log_activity on public.fin_invoices;
    create trigger log_activity after insert or update or delete on public.fin_invoices for each row execute function public.log_activity();
  end if;
end $$;

-- check (counts only)
select count(*) as invoices from public.fin_invoices;
