-- Rollback of 20261202000400_food.sql.
-- meal_items and saved_meals move into rollback_20261202 (kept). The columns added to meals are copied there too,
-- then removed from meals, and protein_g becomes required again (meals without it get 0, as the old default).
create schema if not exists rollback_20261202;
revoke all on schema rollback_20261202 from public, anon, authenticated;
do $$ begin
  if to_regclass('public.meal_items') is not null and to_regclass('rollback_20261202.meal_items') is null then
    alter table public.meal_items set schema rollback_20261202;
  end if;
  if to_regclass('rollback_20261202.meals_v2_columns') is null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'meals' and column_name = 'meal_type') then
    create table rollback_20261202.meals_v2_columns as select id, meal_type, source, saved_meal_id, archived_at, updated_at, protein_g from public.meals;
    alter table rollback_20261202.meals_v2_columns enable row level security;
  end if;
end $$;
alter table public.meals drop constraint if exists meals_saved_meal_fk;
alter table public.meals drop constraint if exists meals_meal_type_check;
alter table public.meals drop constraint if exists meals_source_check;
drop index if exists public.meals_user_date;
alter table public.meals drop column if exists meal_type, drop column if exists source, drop column if exists saved_meal_id,
  drop column if exists archived_at, drop column if exists updated_at;
update public.meals set protein_g = 0 where protein_g is null;
alter table public.meals alter column protein_g set not null;
alter table public.meals alter column label drop default;
do $$ begin
  if to_regclass('public.saved_meals') is not null and to_regclass('rollback_20261202.saved_meals') is null then
    alter table public.saved_meals set schema rollback_20261202;
  end if;
end $$;
