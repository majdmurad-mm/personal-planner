-- 20261210009200_people_photos_bucket.sql
-- People redesign: a private storage bucket for people's photos. The page crops each photo to a circle and resizes it
-- to 256 px before upload (JPEG or WebP, at most 300 KB). Files live under "<user id>/…"; only that user can read,
-- add, replace or archive their files. Safe to re-run.
-- Rollback: supabase/migrations/rollback/20261210009200_people_photos_bucket.down.sql (removes the policy, keeps the files)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('people-photos', 'people-photos', false, 307200, array['image/jpeg', 'image/webp', 'image/png'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists "people-photos: own files" on storage.objects;
create policy "people-photos: own files" on storage.objects for all to authenticated
  using (bucket_id = 'people-photos' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'people-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
-- check
select id, public, file_size_limit from storage.buckets where id = 'people-photos';
