-- 20261202001100_fin_categories.sql
-- Planner V2 step 2 (Money): categories as data, so "fixed against flexible" is not code.
-- category_group: fixed (rent, insurance, contracts), flexible (food, shopping, going out), income, internal
-- (between own accounts), investment (money put into savings or investments), loan (loan payments).
-- fully_mine: on the shared account, count the whole amount of this category, not just my share.
-- fin_transactions.category and fin_rules.category keep holding the category's name (as today); this table
-- gives each name its group. Seeded from the latest finance snapshot already in the database (no names in this
-- file); a general keyword rule picks fixed or flexible, and the owner corrects it on the Spending page.
-- Safe to re-run (one live category per name).
-- Rollback: supabase/migrations/rollback/20261202001100_fin_categories.down.sql

create table if not exists public.fin_categories (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users (id),
  name           text not null,
  category_group text not null default 'flexible' check (category_group in ('fixed', 'flexible', 'income', 'internal', 'investment', 'loan')),
  fully_mine     boolean not null default false,
  position       int not null default 0,
  archived_at    timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create unique index if not exists fin_categories_name on public.fin_categories (user_id, lower(name)) where archived_at is null;
alter table public.fin_categories enable row level security;
drop policy if exists "own rows only" on public.fin_categories;
create policy "own rows only" on public.fin_categories for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- seed: spending categories from the latest snapshot
with snap as (select distinct on (user_id) user_id, snapshot s from public.finance_snapshots order by user_id, as_of desc),
names as (
  select user_id, trim(c->>'category') as name from snap, jsonb_array_elements(coalesce(s->'categories', '[]'::jsonb)) c
  union
  select user_id, trim(c->>'category') from snap, jsonb_array_elements(coalesce(s->'monthly_categories', '[]'::jsonb)) c
)
insert into public.fin_categories (user_id, name, category_group, position)
select user_id, name,
       case when name ~* '\m(rent|miete|internet|mobile|phone|telefon|electric|strom|heating|heizung|insurance|versicherung|subscription|streaming|subs|abo|transit|ticket|fitness|gym|membership|mitglied|fee|gebühr|tax|steuer|deposit|kaution)' then 'fixed' else 'flexible' end,
       row_number() over (partition by user_id order by name)
from names where name is not null and name <> ''
on conflict do nothing;

-- seed: income sources from the latest snapshot
with snap as (select distinct on (user_id) user_id, snapshot s from public.finance_snapshots order by user_id, as_of desc)
insert into public.fin_categories (user_id, name, category_group, position)
select user_id, trim(c->>'source'), 'income', 100 + row_number() over (partition by user_id order by c->>'source')
from snap, jsonb_array_elements(coalesce(s->'income_sources', '[]'::jsonb)) c
where coalesce(trim(c->>'source'), '') <> ''
on conflict do nothing;

-- the general groups every ledger needs
insert into public.fin_categories (user_id, name, category_group, position)
select u.user_id, g.name, g.grp, g.pos
from (select distinct user_id from public.fin_accounts) u
cross join (values ('Transfer between my accounts', 'internal', 200), ('Savings and investing', 'investment', 201), ('Loan payment', 'loan', 202)) g(name, grp, pos)
on conflict do nothing;

-- check (counts only)
select category_group, count(*) from public.fin_categories where archived_at is null group by 1 order by 1;
