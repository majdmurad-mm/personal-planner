-- 20261211010200_spirit_photos_bucket.sql
-- Spirit: a private bucket for experience photos (JPEG, PNG or WebP, at most 2 MB; the page resizes before upload).
-- Files live under "<user id>/…"; only that user can read, add, replace or archive their files. Safe to re-run.
-- Rollback: supabase/migrations/rollback/20261211010200_spirit_photos_bucket.down.sql (removes the policy, keeps the files)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('spirit-photos', 'spirit-photos', false, 2097152, array['image/jpeg', 'image/webp', 'image/png'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists "spirit-photos: own files" on storage.objects;
create policy "spirit-photos: own files" on storage.objects for all to authenticated
  using (bucket_id = 'spirit-photos' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'spirit-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
select id, public, file_size_limit from storage.buckets where id = 'spirit-photos';
