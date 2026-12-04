-- Rollback of 20261217016100_fin_account_share.sql. Saves the share settings into backup_20261217, puts the
-- net worth view back as it was (20261202001700), then drops the three columns. my_share is restored from
-- backup_20261217.fin_accounts so the shared account counts as before.
create schema if not exists backup_20261217;
drop table if exists backup_20261217.fin_share_rolled_back;
create table backup_20261217.fin_share_rolled_back as select id, share_mode, my_share_amount, share_set_at, my_share from public.fin_accounts;
alter table backup_20261217.fin_share_rolled_back enable row level security;
update public.fin_accounts a set my_share = b.my_share from backup_20261217.fin_accounts b where b.id = a.id;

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

alter table public.fin_accounts drop constraint if exists fin_accounts_share_mode_check;
alter table public.fin_accounts drop constraint if exists fin_accounts_share_amount_check;
alter table public.fin_accounts drop column if exists share_set_at;
alter table public.fin_accounts drop column if exists my_share_amount;
alter table public.fin_accounts drop column if exists share_mode;
