-- Rollback of 20261209008200_work_icons_bucket.sql: removes the access policy. The bucket and any uploaded files are
-- kept (archive, never delete); without the policy nobody but the service role can reach them.
drop policy if exists "work-icons: own files" on storage.objects;
