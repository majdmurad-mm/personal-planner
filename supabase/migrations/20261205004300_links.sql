-- 20261205004300_links.sql
-- Planner V2 step 4: one table for links between things, instead of a new column on every table.
-- The first use: a project linked to emails, documents, notes, events, transactions and invoices.
--   from_kind / from_id: the thing that holds the link (project now; goal, chapter and person later).
--   to_kind / to_id: what is linked (email = comm_messages, document = knowledge_items, note = journal,
--   event = events, transaction = fin_transactions, invoice = fin_invoices, task = actions).
-- Tasks keep their own parent link (actions.parent_type / parent_id), which the Command Center uses; a task is
-- only linked here when it belongs to a second project. fin_transactions.project_id (never used) is superseded
-- by this table. Archive, never delete: an unlinked row gets archived_at.
-- Safe to re-run.
-- Rollback: supabase/migrations/rollback/20261205004300_links.down.sql

create table if not exists public.links (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id),
  from_kind   text not null check (from_kind in ('project', 'goal', 'chapter', 'person')),
  from_id     uuid not null,
  to_kind     text not null check (to_kind in ('email', 'document', 'note', 'event', 'transaction', 'invoice', 'task')),
  to_id       uuid not null,
  added_by    text not null default 'me' check (added_by in ('me', 'claude', 'voice')),
  note        text,
  archived_at timestamptz,
  created_at  timestamptz not null default now()
);
create unique index if not exists links_live_unique on public.links (from_kind, from_id, to_kind, to_id) where archived_at is null;
create index if not exists links_from on public.links (user_id, from_kind, from_id) where archived_at is null;
create index if not exists links_to on public.links (user_id, to_kind, to_id) where archived_at is null;
alter table public.links enable row level security;
drop policy if exists "own rows only" on public.links;
create policy "own rows only" on public.links for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.links from anon;
do $$ begin
  if to_regprocedure('public.log_activity()') is not null then
    drop trigger if exists log_activity on public.links;
    create trigger log_activity after insert or update or delete on public.links for each row execute function public.log_activity();
  end if;
end $$;
comment on column public.fin_transactions.project_id is 'Superseded by public.links (to_kind transaction). Kept, never used.';

-- check (counts only)
select count(*) as links from public.links;
