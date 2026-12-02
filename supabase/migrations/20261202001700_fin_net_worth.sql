-- 20261202001700_fin_net_worth.sql
-- Planner V2 step 2 (Money): net worth history as a view. For every date that has at least one balance reading,
-- each live account counts with its latest reading on or before that date, times my_share (the shared account
-- counts at my share). Debts are what is owed, whatever sign a reading arrived with: loans, the credit card, and
-- building savings in its loan phase. An account with no reading yet counts as unknown, not 0 (see
-- accounts_with_value). security_invoker: the view runs with the reader's own row level security.
-- Safe to re-run (create or replace).
-- Rollback: supabase/migrations/rollback/20261202001700_fin_net_worth.down.sql

create or replace view public.fin_net_worth with (security_invoker = true) as
with dates as (select distinct user_id, as_of from public.fin_balances),
per_account as (
  select d.user_id, d.as_of, a.id as account_id, a.my_share,
         (a.type in ('loan', 'credit_card') or (a.type = 'building_savings' and a.details->>'phase' = 'loan')) as is_debt,
         (select b.balance from public.fin_balances b where b.account_id = a.id and b.as_of <= d.as_of order by b.as_of desc limit 1) as balance
  from dates d join public.fin_accounts a on a.user_id = d.user_id and a.archived_at is null
)
select user_id, as_of,
       round(sum(case when not is_debt and balance is not null then balance * my_share else 0 end), 2) as assets,
       round(sum(case when is_debt and balance is not null then abs(balance) * my_share else 0 end), 2) as debts,
       round(sum(case when balance is null then 0 when is_debt then -abs(balance) * my_share else balance * my_share end), 2) as net_worth,
       count(balance)::int as accounts_with_value,
       count(*)::int as accounts
from per_account
group by user_id, as_of;

revoke all on public.fin_net_worth from anon;
grant select on public.fin_net_worth to authenticated;

-- check (counts only)
select count(*) as dates, min(as_of) as first_date, max(as_of) as last_date from public.fin_net_worth;
