-- 20261202001200_fin_imports.sql
-- Planner V2 step 2 (Money): one row per time data came in (a push_finance read of a bank, a snapshot import, a
-- balance the owner typed), with what it added, skipped and sent to "To check", which accounts and dates it
-- covered and what was missing. Balances and transactions point back to it (import_id).
-- Backfill: one row per existing finance snapshot, and its balance readings linked to it.
-- Safe to re-run.
-- Rollback: supabase/migrations/rollback/20261202001200_fin_imports.down.sql

create table if not exists public.fin_imports (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users (id),
  source           text not null check (source in ('push_finance', 'snapshot', 'manual', 'file')),
  kind             text check (kind in ('balances', 'transactions', 'balance', 'snapshot')),
  bank             text,
  account_id       uuid references public.fin_accounts (id),
  as_of            date,
  period_from      date,
  period_to        date,
  balances         int not null default 0,
  rows_added       int not null default 0,
  rows_skipped     int not null default 0,
  rows_to_check    int not null default 0,
  accounts_covered text[] not null default '{}',
  missing          text[] not null default '{}',
  note             text,
  created_by       text not null default 'claude' check (created_by in ('me', 'claude', 'voice')),
  snapshot_id      uuid references public.finance_snapshots (id),
  created_at       timestamptz not null default now()
);
create unique index if not exists fin_imports_snapshot on public.fin_imports (snapshot_id) where snapshot_id is not null;
create index if not exists fin_imports_user_date on public.fin_imports (user_id, created_at desc);
alter table public.fin_imports enable row level security;
drop policy if exists "own rows only" on public.fin_imports;
create policy "own rows only" on public.fin_imports for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

alter table public.fin_balances add column if not exists import_id uuid references public.fin_imports (id);

-- backfill: the snapshots
insert into public.fin_imports (user_id, source, kind, as_of, period_from, period_to, note, snapshot_id, created_at)
select s.user_id, 'snapshot', 'snapshot', s.as_of, nullif(s.snapshot->'period'->>'from', '')::date, nullif(s.snapshot->'period'->>'to', '')::date,
       'Monthly snapshot (history up to this date)', s.id, s.imported_at
from public.finance_snapshots s
on conflict do nothing;
update public.fin_balances b set import_id = i.id
from public.fin_imports i
where b.import_id is null and b.source = 'snapshot' and i.source = 'snapshot' and i.user_id = b.user_id
  and i.as_of = (select max(i2.as_of) from public.fin_imports i2 where i2.user_id = b.user_id and i2.source = 'snapshot');
update public.fin_imports i set balances = (select count(*) from public.fin_balances b where b.import_id = i.id),
       accounts_covered = coalesce((select array_agg(distinct a.bank || '/' || a.key) from public.fin_balances b join public.fin_accounts a on a.id = b.account_id where b.import_id = i.id), '{}')
where i.source = 'snapshot';

-- check (counts only)
select source, count(*) as imports, sum(balances) as balances_linked from public.fin_imports group by 1;
