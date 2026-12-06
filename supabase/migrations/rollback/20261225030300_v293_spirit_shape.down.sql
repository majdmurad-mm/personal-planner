-- Rollback of 20261225030300_v293_spirit_shape.sql. First keeps every shape and peak that was set in
-- backup_20261225.v293_spirit_shape (by id), then drops the columns: the stretches hold one height again.
create schema if not exists backup_20261225;
revoke all on schema backup_20261225 from public, anon, authenticated;
create table if not exists backup_20261225.v293_spirit_shape (tbl text not null, id uuid not null, shape text, peak date, peak_precision text, saved_at timestamptz not null default now());
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'milestones' and column_name = 'shape') then
    insert into backup_20261225.v293_spirit_shape (tbl, id, shape, peak, peak_precision)
      select 'milestones', id, shape, peak, peak_precision from public.milestones where shape is not null or peak is not null;
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'life_chapters' and column_name = 'shape') then
    insert into backup_20261225.v293_spirit_shape (tbl, id, shape, peak, peak_precision)
      select 'life_chapters', id, shape, peak, peak_precision from public.life_chapters where shape is not null or peak is not null;
  end if;
end $$;
alter table public.milestones drop constraint if exists milestones_shape_check;
alter table public.milestones drop constraint if exists milestones_peak_precision_check;
alter table public.milestones drop column if exists shape;
alter table public.milestones drop column if exists peak;
alter table public.milestones drop column if exists peak_precision;
alter table public.life_chapters drop constraint if exists life_chapters_shape_check;
alter table public.life_chapters drop constraint if exists life_chapters_peak_precision_check;
alter table public.life_chapters drop column if exists shape;
alter table public.life_chapters drop column if exists peak;
alter table public.life_chapters drop column if exists peak_precision;
select count(*) as shapes_kept_in_backup from backup_20261225.v293_spirit_shape;
