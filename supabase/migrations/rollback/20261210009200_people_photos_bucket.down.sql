-- Rollback of 20261210009200_people_photos_bucket.sql: removes the access policy. The bucket and any uploaded photos are
-- kept (archive, never delete); without the policy nobody but the service role can reach them.
drop policy if exists "people-photos: own files" on storage.objects;
