-- 20261217016100_fin_account_share.sql
-- Planner V2.1, step 2: my share of a shared account, set as a percentage or as a fixed amount.
--   share_mode null      = never confirmed: the planner assumes my_share (0.5 for a shared account) and says "assumed".
--   share_mode 'percent' = my_share (0–1) is the owner's number.
--   share_mode 'amount'  = my_share_amount (euros) is mine, capped at the balance; it stays a fixed amount until changed.
-- my_share is kept up to date as the effective fraction when an amount is set, so older readers still work.
-- The net worth view counts a fixed amount as least(amount, balance). No data is changed here: the owner's own value
-- is set afterwards through the app or the connector.
-- Rollback: supabase/migrations/rollback/20261217016100_fin_account_share.down.sql
alter table public.fin_accounts add column if not exists share_mode text;
alter table public.fin_accounts add column if not exists my_share_amount numeric(14, 2);
alter table public.fin_accounts add column if not exists share_set_at timestamptz;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'fin_accounts_share_mode_check') then
    alter table public.fin_accounts add constraint fin_accounts_share_mode_check check (share_mode is null or share_mode in ('percent', 'amount'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'fin_accounts_share_amount_check') then
    alter table public.fin_accounts add constraint fin_accounts_share_amount_check check (my_share_amount is null or my_share_amount >= 0);
  end if;
end $$;

create or replace view public.fin_net_worth with (security_invoker = true) as
with dates as (select distinct user_id, as_of from public.fin_balances),
per_account as (
  select d.user_id, d.as_of, a.id as account_id, a.my_share, a.share_mode, a.my_share_amount,
         (a.type in ('loan', 'credit_card') or (a.type = 'building_savings' and a.details->>'phase' = 'loan')) as is_debt,
         (select b.balance from public.fin_balances b where b.account_id = a.id and b.as_of <= d.as_of order by b.as_of desc limit 1) as balance
  from dates d join public.fin_accounts a on a.user_id = d.user_id and a.archived_at is null
),
mine as (
  select *, case when balance is null then null
                 when share_mode = 'amount' and not is_debt and my_share_amount is not null then least(my_share_amount, balance)
                 when is_debt then abs(balance) * my_share
                 else balance * my_share end as mine
  from per_account
)
select user_id, as_of,
       round(sum(case when not is_debt and mine is not null then mine else 0 end), 2) as assets,
       round(sum(case when is_debt and mine is not null then mine else 0 end), 2) as debts,
       round(sum(case when mine is null then 0 when is_debt then -mine else mine end), 2) as net_worth,
       count(balance)::int as accounts_with_value,
       count(*)::int as accounts
from mine
group by user_id, as_of;

revoke all on public.fin_net_worth from anon;
grant select on public.fin_net_worth to authenticated;

-- check (counts only)
select count(*) filter (where type = 'shared') as shared_accounts, count(*) filter (where share_mode is not null) as shares_set from public.fin_accounts where archived_at is null;
