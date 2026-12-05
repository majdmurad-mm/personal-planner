-- Rollback of 20261219018200_v24_moment_cleanup.sql: every touched moment back to its copy in backup_20261219
-- (archived_at, kind, tone, is_contact, summary).
update public.person_moments m set archived_at = b.archived_at, tone = b.tone, is_contact = b.is_contact, summary = b.summary, updated_at = now()
  from backup_20261219.person_moments b
 where b.id = m.id and m.id in ('a25ef583-9202-4b9f-a076-186740ad9533', 'c49358e5-9637-4fa8-8bdf-149788470ad1',
   '306809b8-a774-4e07-9078-f2bce1609e0f', 'cfe42d2b-6135-4c97-b8a6-faae2b9338ff', '52400707-ae82-4b31-a499-c24d65638691',
   '3acc479d-b33d-4b98-8b7d-d3b6ecaa9121', 'fb55056c-c23b-4978-96fe-c2ba9a094e7f', '79826ee3-0f66-47c3-8df9-1fb981d6cc8d',
   '96cd85d1-ed0a-43a6-b87d-86f49ad0bafb');
update public.person_moments set kind = 'moment' where id in ('a25ef583-9202-4b9f-a076-186740ad9533', 'c49358e5-9637-4fa8-8bdf-149788470ad1');
