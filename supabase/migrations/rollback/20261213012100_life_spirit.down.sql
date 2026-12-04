-- Rollback of 20261213012100_life_spirit.sql.
-- Rows that use the new kinds go back to 'other' first (their old state did not exist), then the old checks return.
-- direction and strength are dropped; the values stay in backup_20261213 only for rows that existed before.
update public.milestones set kind = 'other' where kind in ('money', 'spirit');
update public.life_chapters set kind = 'other' where kind in ('money', 'spirit');
alter table public.milestones drop constraint if exists milestones_kind_check;
alter table public.milestones add constraint milestones_kind_check
  check (kind in ('education', 'work', 'move', 'travel', 'personal', 'health', 'other'));
alter table public.life_chapters drop constraint if exists life_chapters_kind_check;
alter table public.life_chapters add constraint life_chapters_kind_check
  check (kind in ('place', 'education', 'work', 'relationship', 'other'));
alter table public.milestones drop constraint if exists milestones_direction_check;
alter table public.milestones drop constraint if exists milestones_strength_check;
alter table public.life_chapters drop constraint if exists life_chapters_direction_check;
alter table public.life_chapters drop constraint if exists life_chapters_strength_check;
alter table public.milestones drop column if exists direction;
alter table public.milestones drop column if exists strength;
alter table public.life_chapters drop column if exists direction;
alter table public.life_chapters drop column if exists strength;
select 'life_spirit rolled back' as note;
