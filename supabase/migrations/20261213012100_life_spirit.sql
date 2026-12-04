-- 20261213012100_life_spirit.sql
-- Time Life improvements: the Spirit and Money lanes.
--   * milestones.kind and life_chapters.kind also allow 'spirit' and 'money'.
--   * direction ('high' or 'low') and strength (1 small, 2 medium, 3 big) on both tables. The Spirit lane draws a
--     high moment above its baseline and a hard one below it, as far as its strength. Both stay empty unless the
--     owner says so (milestone and chapter tools). Existing rows are not changed.
-- Safe to re-run. Run after 20261213012000_life_backup.sql.
-- Rollback: supabase/migrations/rollback/20261213012100_life_spirit.down.sql
alter table public.milestones drop constraint if exists milestones_kind_check;
alter table public.milestones add constraint milestones_kind_check
  check (kind in ('education', 'work', 'move', 'travel', 'personal', 'health', 'money', 'spirit', 'other'));
alter table public.life_chapters drop constraint if exists life_chapters_kind_check;
alter table public.life_chapters add constraint life_chapters_kind_check
  check (kind in ('place', 'education', 'work', 'relationship', 'money', 'spirit', 'other'));

alter table public.milestones add column if not exists direction text;
alter table public.milestones add column if not exists strength smallint;
alter table public.life_chapters add column if not exists direction text;
alter table public.life_chapters add column if not exists strength smallint;
alter table public.milestones drop constraint if exists milestones_direction_check;
alter table public.milestones add constraint milestones_direction_check check (direction is null or direction in ('high', 'low'));
alter table public.milestones drop constraint if exists milestones_strength_check;
alter table public.milestones add constraint milestones_strength_check check (strength is null or strength between 1 and 3);
alter table public.life_chapters drop constraint if exists life_chapters_direction_check;
alter table public.life_chapters add constraint life_chapters_direction_check check (direction is null or direction in ('high', 'low'));
alter table public.life_chapters drop constraint if exists life_chapters_strength_check;
alter table public.life_chapters add constraint life_chapters_strength_check check (strength is null or strength between 1 and 3);

-- check (counts only)
select (select count(*) from public.milestones) as milestones,
       (select count(*) from public.milestones where direction is not null) as with_direction,
       (select count(*) from public.life_chapters) as chapters;
