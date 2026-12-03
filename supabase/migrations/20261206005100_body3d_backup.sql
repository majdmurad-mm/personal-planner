-- 20261206005100_body3d_backup.sql
-- 3D body step 4. Run FIRST, before 5200 and 5300.
-- Copies the tables this step touches, as they are now, into the private schema backup_20261206.
-- Nothing in public is changed. Safe to re-run: the first copy wins.
-- Rollback: supabase/migrations/rollback/20261206005100_body3d_backup.down.sql (keeps the backup).

create schema if not exists backup_20261206;
revoke all on schema backup_20261206 from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['body_notes', 'health_appointments', 'health_doc_links', 'health_status'] loop
    if to_regclass('public.' || t) is not null and to_regclass('backup_20261206.' || t) is null then
      execute format('create table backup_20261206.%I as table public.%I', t, t);
    end if;
    if to_regclass('backup_20261206.' || t) is not null then
      execute format('alter table backup_20261206.%I enable row level security', t);   -- no policy: only the owner role can read
    end if;
  end loop;
end $$;

-- check: rows per table, original next to backup (counts only)
select 'body_notes' as t, (select count(*) from public.body_notes) as live, (select count(*) from backup_20261206.body_notes) as backup
union all select 'health_appointments', (select count(*) from public.health_appointments), (select count(*) from backup_20261206.health_appointments)
union all select 'health_doc_links', (select count(*) from public.health_doc_links), (select count(*) from backup_20261206.health_doc_links)
union all select 'health_status', (select count(*) from public.health_status), (select count(*) from backup_20261206.health_status);
