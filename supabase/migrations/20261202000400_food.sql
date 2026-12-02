-- 20261202000400_food.sql
-- Planner V2 step 1 (Health): the meal log.
-- meals gains meal_type, source, saved_meal_id, archived_at, updated_at. Its old columns stay:
--   label    kept (the old check still allows breakfast/lunch/dinner/snack/meal); new rows also get label,
--            set from meal_type ('shake' is stored as label 'snack'). Default 'meal' so old code keeps working.
--   protein_g, calories  kept, but no longer required: a meal's totals come from its items.
--   planned  kept, unused.
-- New: meal_items (what was in a meal, with an estimate and how sure it is) and saved_meals ("usual breakfast").
-- Daily totals are worked out in code from meal_items; nothing is stored twice.
-- Safe to re-run.
-- Rollback: supabase/migrations/rollback/20261202000400_food.down.sql

create table if not exists public.saved_meals (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users (id),
  name         text not null,
  meal_type    text check (meal_type in ('breakfast', 'shake', 'lunch', 'dinner', 'snack')),
  items        jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
               -- each item: {name, amount, unit, kcal, protein_g, carbs_g, fat_g, confidence}
  use_count    int not null default 0,
  last_used_at timestamptz,
  archived_at  timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create unique index if not exists saved_meals_name on public.saved_meals (user_id, lower(name)) where archived_at is null;

alter table public.meals add column if not exists meal_type text;
alter table public.meals add column if not exists source text;
alter table public.meals add column if not exists saved_meal_id uuid;
alter table public.meals add column if not exists archived_at timestamptz;
alter table public.meals add column if not exists updated_at timestamptz not null default now();
alter table public.meals alter column protein_g drop not null;
alter table public.meals alter column label set default 'meal';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'meals_meal_type_check') then
    alter table public.meals add constraint meals_meal_type_check check (meal_type is null or meal_type in ('breakfast', 'shake', 'lunch', 'dinner', 'snack'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'meals_source_check') then
    alter table public.meals add constraint meals_source_check check (source is null or source in ('voice', 'chat', 'app', 'import'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'meals_saved_meal_fk') then
    alter table public.meals add constraint meals_saved_meal_fk foreign key (saved_meal_id) references public.saved_meals (id);
  end if;
end $$;
update public.meals set meal_type = label where meal_type is null and label in ('breakfast', 'lunch', 'dinner', 'snack');
create index if not exists meals_user_date on public.meals (user_id, date) where archived_at is null;

create table if not exists public.meal_items (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id),
  meal_id     uuid not null references public.meals (id) on delete restrict,   -- archive, never delete
  position    int not null default 0,
  name        text not null,
  amount      numeric,
  unit        text,                                  -- g, ml, piece, cup, ...
  kcal        numeric check (kcal is null or kcal >= 0),
  protein_g   numeric check (protein_g is null or protein_g >= 0),
  carbs_g     numeric check (carbs_g is null or carbs_g >= 0),
  fat_g       numeric check (fat_g is null or fat_g >= 0),
  confidence  text not null default 'medium' check (confidence in ('high', 'medium', 'low')),
  archived_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists meal_items_meal on public.meal_items (meal_id) where archived_at is null;

do $$
declare t text;
begin
  foreach t in array array['meals', 'meal_items', 'saved_meals'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "own rows only" on public.%I', t);
    execute format('create policy "own rows only" on public.%I for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    if to_regprocedure('public.log_activity()') is not null then
      execute format('drop trigger if exists log_activity on public.%I', t);
      execute format('create trigger log_activity after insert or update or delete on public.%I for each row execute function public.log_activity()', t);
    end if;
  end loop;
end $$;

-- check
select (select count(*) from public.meals) as meals, (select count(*) from public.meal_items) as meal_items, (select count(*) from public.saved_meals) as saved_meals;
