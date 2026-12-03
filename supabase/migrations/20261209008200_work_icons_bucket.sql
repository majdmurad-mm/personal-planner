-- 20261209008200_work_icons_bucket.sql
-- Work redesign: a private storage bucket for icons the owner uploads for goals and projects (SVG or PNG, at most
-- 512 KB). Files live under "<user id>/…"; only that user can read, add, replace or archive their files.
-- Safe to re-run.
-- Rollback: supabase/migrations/rollback/20261209008200_work_icons_bucket.down.sql (removes the policies, keeps the files)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('work-icons', 'work-icons', false, 524288, array['image/svg+xml', 'image/png'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists "work-icons: own files" on storage.objects;
create policy "work-icons: own files" on storage.objects for all to authenticated
  using (bucket_id = 'work-icons' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'work-icons' and (storage.foldername(name))[1] = (select auth.uid())::text);
-- check
select id, public, file_size_limit from storage.buckets where id = 'work-icons';
