-- Rollback of 20261206005000_anatomy_bucket.sql. The write policies go and the bucket becomes private, so the
-- models stop being served. The bucket and its files are kept (archive, never delete); remove them by hand from the
-- Storage page only if they are really no longer wanted.
drop policy if exists "anatomy: owner adds files" on storage.objects;
drop policy if exists "anatomy: owner replaces files" on storage.objects;
drop policy if exists "anatomy: owner lists files" on storage.objects;
update storage.buckets set public = false where id = 'anatomy';
