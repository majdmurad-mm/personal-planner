-- 20261214013300_closeness.sql
-- Data pass 1.3: closeness as a number. people.closeness (0–100) decides the band:
--   inner 85+ · close 65–84 · good 40–64 · wider 15–39 · outer below 15.
-- circle stays and is filled from closeness by a trigger (1 inner … 5 outer), so every old reader keeps working.
-- Backfill from circle (1 → 90, 2 → 75, 3 → 55, 4 → 30, 5 → 10), marked closeness_source 'from_circle'.
-- People with no circle stay empty (nothing is invented). Only the owner changes the number later
-- (closeness_source 'owner'); a suggestion the owner dismissed is remembered so it is not shown again.
-- Safe to re-run. Rollback: supabase/migrations/rollback/20261214013300_closeness.down.sql
alter table public.people add column if not exists closeness smallint;
alter table public.people add column if not exists closeness_source text;
alter table public.people add column if not exists closeness_set_at timestamptz;
alter table public.people add column if not exists closeness_dismissed jsonb;
alter table public.people drop constraint if exists people_closeness_check;
alter table public.people add constraint people_closeness_check check (closeness is null or closeness between 0 and 100);
alter table public.people drop constraint if exists people_closeness_source_check;
alter table public.people add constraint people_closeness_source_check check (closeness_source is null or closeness_source in ('owner', 'from_circle', 'claude'));

create or replace function public.circle_from_closeness(c int) returns smallint language sql immutable set search_path = '' as $$
  select case when c is null then null when c >= 85 then 1 when c >= 65 then 2 when c >= 40 then 3 when c >= 15 then 4 else 5 end::smallint
$$;
create or replace function public.people_closeness_circle() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.closeness is not null and (tg_op = 'INSERT' or new.closeness is distinct from old.closeness) then
    new.circle := public.circle_from_closeness(new.closeness);
  end if;
  return new;
end $$;
drop trigger if exists people_closeness_circle on public.people;
create trigger people_closeness_circle before insert or update on public.people for each row execute function public.people_closeness_circle();

update public.people set closeness = case circle when 1 then 90 when 2 then 75 when 3 then 55 when 4 then 30 when 5 then 10 end,
  closeness_source = 'from_circle', closeness_set_at = now()
where closeness is null and circle between 1 and 5;
select count(*) people, count(closeness) with_closeness, count(*) filter (where closeness_source = 'from_circle') from_circle,
       count(*) filter (where public.circle_from_closeness(closeness) is distinct from circle and closeness is not null) circle_mismatch
from public.people where archived_at is null;
