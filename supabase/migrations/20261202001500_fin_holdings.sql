-- 20261202001500_fin_holdings.sql
-- Planner V2 step 2 (Money): what an investment account holds, per reading date (name, ISIN, quantity, value).
-- push_finance already accepts holdings with a balance reading and keeps them inside fin_balances.details; they are
-- COPIED here (details keeps them too). Today no reading carries holdings, so this starts empty.
-- Safe to re-run (one row per account, date and holding).
-- Rollback: supabase/migrations/rollback/20261202001500_fin_holdings.down.sql

create table if not exists public.fin_holdings (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id),
  account_id  uuid not null references public.fin_accounts (id),
  as_of       date not null,
  name        text not null,
  isin        text check (isin is null or isin ~ '^[A-Z]{2}[A-Z0-9]{9}[0-9]$'),
  quantity    numeric,
  value       numeric,
  source      text not null default 'claude' check (source in ('claude', 'me', 'snapshot', 'file')),
  import_id   uuid references public.fin_imports (id),
  archived_at timestamptz,
  created_at  timestamptz not null default now()
);
create unique index if not exists fin_holdings_one on public.fin_holdings (account_id, as_of, coalesce(isin, lower(name)));
alter table public.fin_holdings enable row level security;
drop policy if exists "own rows only" on public.fin_holdings;
create policy "own rows only" on public.fin_holdings for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

insert into public.fin_holdings (user_id, account_id, as_of, name, isin, quantity, value, source)
select b.user_id, b.account_id, b.as_of, coalesce(h->>'name', h->>'isin'), nullif(upper(h->>'isin'), ''), nullif(h->>'quantity', '')::numeric, nullif(h->>'value', '')::numeric,
       case when b.source in ('claude', 'me', 'snapshot') then b.source else 'claude' end
from public.fin_balances b, jsonb_array_elements(case when jsonb_typeof(b.details->'holdings') = 'array' then b.details->'holdings' else '[]'::jsonb end) h
where coalesce(h->>'name', h->>'isin') is not null
on conflict do nothing;

-- check
select count(*) as holdings from public.fin_holdings;
