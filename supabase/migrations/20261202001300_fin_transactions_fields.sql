-- 20261202001300_fin_transactions_fields.sql
-- Planner V2 step 2 (Money): what a transaction is, where it came from, and an optional project link.
--   kind        income, spending, internal (between own accounts or to and from the shared account), investment
--               (money put into savings or investments), loan_payment. Empty until worked out.
--   import_id   the fin_imports row that brought it in.
--   project_id  optional, for later V2 steps (income or costs per project). Not used by any page yet.
--   note        the owner's own words about it.
-- The existing columns stay: category (a fin_categories name, empty = "To check"), internal (kept in step with
-- kind = internal), fingerprint (no duplicates: date, amount, counterparty, purpose, occurrence).
-- Safe to re-run.
-- Rollback: supabase/migrations/rollback/20261202001300_fin_transactions_fields.down.sql

alter table public.fin_transactions add column if not exists kind text;
alter table public.fin_transactions add column if not exists import_id uuid references public.fin_imports (id);
alter table public.fin_transactions add column if not exists project_id uuid references public.projects (id);
alter table public.fin_transactions add column if not exists note text;
alter table public.fin_transactions add column if not exists updated_at timestamptz not null default now();
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'fin_transactions_kind_check') then
    alter table public.fin_transactions add constraint fin_transactions_kind_check check (kind is null or kind in ('income', 'spending', 'internal', 'investment', 'loan_payment'));
  end if;
end $$;
update public.fin_transactions set kind = 'internal' where internal and kind is null;
create index if not exists fin_transactions_user_date on public.fin_transactions (user_id, date) where archived_at is null;
create index if not exists fin_transactions_to_check on public.fin_transactions (user_id) where archived_at is null and category is null;

do $$ begin
  if to_regprocedure('public.log_activity()') is not null then
    drop trigger if exists log_activity on public.fin_transactions;
    create trigger log_activity after insert or update or delete on public.fin_transactions for each row execute function public.log_activity();
  end if;
end $$;

-- check
select count(*) as transactions, count(*) filter (where kind is not null) as with_kind from public.fin_transactions;
