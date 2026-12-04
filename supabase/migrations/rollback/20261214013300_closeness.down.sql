-- Rollback of 20261214013300_closeness.sql. circle keeps whatever closeness last set it to (the backup in
-- backup_20261214.people has the circles from before); the closeness columns are copied to the backup, then dropped.
do $$ begin
  if to_regclass('backup_20261214.people_closeness_rolled_back') is null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'people' and column_name = 'closeness') then
    create table backup_20261214.people_closeness_rolled_back as select id, closeness, closeness_source, closeness_set_at, closeness_dismissed from public.people;
    alter table backup_20261214.people_closeness_rolled_back enable row level security;
  end if;
end $$;
drop trigger if exists people_closeness_circle on public.people;
drop function if exists public.people_closeness_circle();
drop function if exists public.circle_from_closeness(int);
alter table public.people drop constraint if exists people_closeness_check;
alter table public.people drop constraint if exists people_closeness_source_check;
alter table public.people drop column if exists closeness, drop column if exists closeness_source, drop column if exists closeness_set_at, drop column if exists closeness_dismissed;
select 'closeness rolled back (kept in backup_20261214)' as note;
