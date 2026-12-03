-- Rollback of 20261211010200_spirit_photos_bucket.sql: removes the access policy; the bucket and its files are kept.
drop policy if exists "spirit-photos: own files" on storage.objects;
