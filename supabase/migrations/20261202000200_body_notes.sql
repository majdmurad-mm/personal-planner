-- 20261202000200_body_notes.sql
-- Planner V2 step 1 (Health): body notes on the four layers of the body figure.
-- New table body_notes. health_flags and health_conditions are COPIED in; both old tables stay
-- as they are and readable. Each copied row remembers where it came from (legacy_table, legacy_id), which also
-- makes this file safe to re-run: a row already copied is not copied again.
-- Needs: 20261202000100_body_regions.sql.
-- Rollback: supabase/migrations/rollback/20261202000200_body_notes.down.sql

-- (layer, region) must name a real region on that layer
create unique index if not exists body_regions_id_layer on public.body_regions (id, layer);

create table if not exists public.body_notes (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id),
  layer       text not null check (layer in ('muscle', 'skeleton', 'organ', 'outer', 'any')),
  region      text not null,
  kind        text not null default 'note' check (kind in ('pain', 'injury', 'condition', 'checkup', 'result', 'note')),
  state       text not null default 'watch' check (state in ('watch', 'recovering', 'cleared')),
  highlight   boolean not null default false,     -- glow the whole region (a bone, an organ)
  title       text not null,
  note        text,
  since       date,
  until       date,
  -- for kind condition / checkup (what health_conditions held)
  checkup_every_months int check (checkup_every_months is null or checkup_every_months between 1 and 120),
  next_checkup date,
  metrics     text[] not null default '{}',       -- measurements worth watching for this note, e.g. {blood_pressure}
  added_by    text not null default 'me' check (added_by in ('me', 'claude', 'voice')),
  updated_by  text check (updated_by in ('me', 'claude', 'voice')),
  legacy_table text,
  legacy_id    uuid,
  archived_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint body_notes_region_fk foreign key (region, layer) references public.body_regions (id, layer),
  constraint body_notes_dates check (until is null or since is null or until >= since)
);
create unique index if not exists body_notes_legacy on public.body_notes (legacy_table, legacy_id) where legacy_id is not null;
create index if not exists body_notes_user_live on public.body_notes (user_id, layer) where archived_at is null;

alter table public.body_notes enable row level security;
drop policy if exists "own rows only" on public.body_notes;
create policy "own rows only" on public.body_notes for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

do $$ begin
  if to_regprocedure('public.log_activity()') is not null then
    drop trigger if exists log_activity on public.body_notes;
    create trigger log_activity after insert or update or delete on public.body_notes for each row execute function public.log_activity();
  end if;
end $$;

-- Copy health_flags. A generic rule, no list of anyone's flags: an old region name is matched against the region
-- list in this order and the first region that exists wins:
--   1. the spine names set_health_flag documented: lower_back, upper_back, neck → lumbar, thoracic, cervical
--   2. any.<name>, then skeleton, organ and outer: <layer>.<name>, then <layer>.<name>.r
-- A flag that named no side lands on the right side; the owner moves it on the Body page if needed.
-- kind follows the layer: skeleton, muscle, outer → pain; organ, any → condition.
-- Who added a flag comes from the activity log.
with alias(old_region, new_region) as (values ('lower_back', 'skeleton.lumbar'), ('upper_back', 'skeleton.thoracic'), ('neck', 'skeleton.cervical')),
pick as (
  select f.id flag_id,
         (select r.id from public.body_regions r
           join (values (1, coalesce((select a.new_region from alias a where a.old_region = f.region), '')),
                        (2, 'any.' || f.region),
                        (3, 'skeleton.' || f.region), (4, 'skeleton.' || f.region || '.r'),
                        (5, 'organ.' || f.region), (6, 'organ.' || f.region || '.r'),
                        (7, 'outer.' || f.region), (8, 'outer.' || f.region || '.r')) c(rank, rid) on c.rid = r.id
           where r.retired_at is null order by c.rank limit 1) region
  from public.health_flags f
)
insert into public.body_notes (user_id, layer, region, kind, state, title, note, since, added_by, legacy_table, legacy_id, archived_at, created_at, updated_at)
select f.user_id, r.layer, r.id,
       case when r.layer in ('skeleton', 'muscle', 'outer') then 'pain' else 'condition' end,
       f.state, r.label_en, f.note, f.since,
       coalesce((select case when a.actor in ('claude', 'voice') then a.actor else 'me' end from public.activity_log a
                 where a.table_name = 'health_flags' and a.row_id = f.id and a.op = 'insert' order by a.created_at limit 1), 'me'),
       'health_flags', f.id, f.archived_at, f.created_at, f.updated_at
from public.health_flags f
join pick p on p.flag_id = f.id
join public.body_regions r on r.id = p.region
on conflict (legacy_table, legacy_id) where legacy_id is not null do nothing;

-- Flags whose region matches nothing go to "whole body" so nothing is lost.
insert into public.body_notes (user_id, layer, region, kind, state, title, note, since, added_by, legacy_table, legacy_id, archived_at, created_at, updated_at)
select f.user_id, 'any', 'any.whole_body', 'note', f.state, initcap(replace(f.region, '_', ' ')), f.note, f.since, 'me', 'health_flags', f.id, f.archived_at, f.created_at, f.updated_at
from public.health_flags f
where not exists (select 1 from public.body_notes b where b.legacy_table = 'health_flags' and b.legacy_id = f.id)
on conflict (legacy_table, legacy_id) where legacy_id is not null do nothing;

-- Fold health_conditions into body_notes as kind 'condition' on the whole body; the owner can move
-- each one onto an organ afterwards. Its action link (no foreign key) is kept in the note text.
insert into public.body_notes (user_id, layer, region, kind, state, title, note, checkup_every_months, next_checkup, metrics, added_by, legacy_table, legacy_id, archived_at, created_at, updated_at)
select c.user_id, 'any', 'any.whole_body', 'condition', case when c.archived_at is null then 'watch' else 'cleared' end, c.name,
       nullif(concat_ws(E'\n', c.note, case when c.body_area is not null then 'Body area: ' || c.body_area end), ''),
       c.checkup_every_months, c.next_checkup, coalesce(c.metrics, '{}'), 'me', 'health_conditions', c.id, c.archived_at, c.created_at, c.updated_at
from public.health_conditions c
on conflict (legacy_table, legacy_id) where legacy_id is not null do nothing;

-- check (counts only)
select (select count(*) from public.health_flags) as health_flags,
       (select count(*) from public.health_conditions) as health_conditions,
       (select count(*) from public.body_notes where legacy_table = 'health_flags') as notes_from_flags,
       (select count(*) from public.body_notes where legacy_table = 'health_conditions') as notes_from_conditions,
       (select count(*) from public.body_notes) as body_notes_total;
