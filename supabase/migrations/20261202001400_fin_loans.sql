-- 20261202001400_fin_loans.sql
-- Planner V2 step 2 (Money): loan terms in proper columns, and other names an account may appear under.
--   fin_loans     one row per loan account (loan, or building savings in its loan phase): lender, interest rate,
--                 monthly payment, start and end date, original amount. The balance stays in fin_balances; months
--                 left, payoff date and interest still to pay are worked out from it, never stored.
--   fin_accounts.aliases   other names the same account shows up under at a bank or in a read, so one loan or
--                 account is never listed twice. push_finance matches on them. Filled from the page or by Claude
--                 (no names in this file).
-- The terms are COPIED from fin_accounts.details (which keeps them as well, for anything that still reads there).
-- Safe to re-run.
-- Rollback: supabase/migrations/rollback/20261202001400_fin_loans.down.sql

alter table public.fin_accounts add column if not exists aliases text[] not null default '{}';

create table if not exists public.fin_loans (
  account_id      uuid primary key references public.fin_accounts (id),
  user_id         uuid not null default auth.uid() references auth.users (id),
  lender          text,
  rate_pct        numeric check (rate_pct is null or (rate_pct >= 0 and rate_pct <= 100)),
  monthly_payment numeric check (monthly_payment is null or monthly_payment >= 0),
  start_date      date,
  end_date        date,
  original_amount numeric check (original_amount is null or original_amount >= 0),
  notes           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint fin_loans_dates check (end_date is null or start_date is null or end_date >= start_date)
);
alter table public.fin_loans enable row level security;
drop policy if exists "own rows only" on public.fin_loans;
create policy "own rows only" on public.fin_loans for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

insert into public.fin_loans (account_id, user_id, rate_pct, monthly_payment, original_amount)
select a.id, a.user_id,
       nullif(a.details->>'rate', '')::numeric, nullif(a.details->>'monthlyPayment', '')::numeric, nullif(a.details->>'original', '')::numeric
from public.fin_accounts a
where a.archived_at is null and (a.type = 'loan' or (a.type = 'building_savings' and a.details->>'phase' = 'loan'))
on conflict (account_id) do nothing;

-- check (counts only)
select count(*) as loans, count(*) filter (where rate_pct is not null) as with_rate, count(*) filter (where monthly_payment is not null) as with_payment,
       count(*) filter (where start_date is not null) as with_start from public.fin_loans;
