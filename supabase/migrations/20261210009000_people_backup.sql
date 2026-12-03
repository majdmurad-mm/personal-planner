-- 20261210009000_people_backup.sql
-- People redesign (live constellation, tree, table). Run FIRST. Copies people, person_situations and person_links as
-- they are now into the private schema backup_20261210. Nothing in public is changed. Safe to re-run: the first copy wins.
-- Rollback: supabase/migrations/rollback/20261210009000_people_backup.down.sql (keeps the backup).
create schema if not exists backup_20261210;
revoke all on schema backup_20261210 from public, anon, authenticated;
do $$
declare t text;
begin
  foreach t in array array['people', 'person_situations', 'person_links'] loop
    if to_regclass('public.' || t) is not null and to_regclass('backup_20261210.' || t) is null then
      execute format('create table backup_20261210.%I as table public.%I', t, t);
      execute format('alter table backup_20261210.%I enable row level security', t);   -- no policy: only the owner role can read
    end if;
  end loop;
end $$;
-- check (counts only)
select t as table_name,
       (xpath('/row/n/text()', query_to_xml(format('select count(*) n from public.%I', t), false, true, '')))[1]::text::int as live_rows,
       (xpath('/row/n/text()', query_to_xml(format('select count(*) n from backup_20261210.%I', t), false, true, '')))[1]::text::int as backup_rows
from unnest(array['people', 'person_situations', 'person_links']) t;
