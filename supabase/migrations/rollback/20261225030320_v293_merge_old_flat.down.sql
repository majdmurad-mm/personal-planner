-- Rollback of 20261225030320_v293_merge_old_flat.sql. Keeps the saved place's merged_from in backup_20261225 first, then
-- takes the entry the migration added (by = 'migration 20261225030320') off the saved place and un-archives its cells in
-- location_names. The stays count as the auto place again. Safe to run when the merge never ran (changes nothing).
-- No place names in this file: the repository is public, so the entry is found by its "by" tag.
create schema if not exists backup_20261225;
revoke all on schema backup_20261225 from public, anon, authenticated;
create table if not exists backup_20261225.v293_merge_old_flat (id uuid not null, merged_from jsonb, saved_at timestamptz not null default now());
alter table backup_20261225.v293_merge_old_flat enable row level security;
with t as (select p.id, p.merged_from from public.points_of_interest p where exists (select 1 from jsonb_array_elements(coalesce(p.merged_from, '[]'::jsonb)) as x(v) where x.v->>'by' = 'migration 20261225030320'))
insert into backup_20261225.v293_merge_old_flat (id, merged_from) select id, merged_from from t;
with k as (select p.id, p.user_id, jsonb_array_elements_text(x.v->'keys') as key from public.points_of_interest p, jsonb_array_elements(coalesce(p.merged_from, '[]'::jsonb)) as x(v) where x.v->>'by' = 'migration 20261225030320')
update public.location_names n set merged_into = null, merged_at = null from k
  where n.user_id = k.user_id and n.key = k.key and n.merged_into = k.id;
update public.points_of_interest p set merged_from = (select coalesce(jsonb_agg(x.v), '[]'::jsonb) from jsonb_array_elements(p.merged_from) as x(v) where x.v->>'by' is distinct from 'migration 20261225030320')
  where exists (select 1 from jsonb_array_elements(coalesce(p.merged_from, '[]'::jsonb)) as x(v) where x.v->>'by' = 'migration 20261225030320');
select count(*) as entries_left from public.points_of_interest p, jsonb_array_elements(coalesce(p.merged_from, '[]'::jsonb)) as x(v)
  where x.v->>'by' = 'migration 20261225030320';
