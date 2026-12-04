-- Rollback of 20261214013200_person_moments.sql. The moments are copied to backup_20261214 first (archive, never
-- delete), then the table and the aliases column go.
do $$ begin
  if to_regclass('public.person_moments') is not null then
    if to_regclass('backup_20261214.person_moments_rolled_back') is null then
      create table backup_20261214.person_moments_rolled_back as table public.person_moments;
      alter table backup_20261214.person_moments_rolled_back enable row level security;
    end if;
    if to_regclass('backup_20261214.people_aliases_rolled_back') is null then
      create table backup_20261214.people_aliases_rolled_back as select id, aliases from public.people where aliases <> '{}';
      alter table backup_20261214.people_aliases_rolled_back enable row level security;
    end if;
  end if;
end $$;
drop table if exists public.person_moments;
alter table public.people drop column if exists aliases;
select 'person_moments rolled back (kept in backup_20261214)' as note;
