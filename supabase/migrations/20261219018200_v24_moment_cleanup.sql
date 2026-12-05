-- 20261219018200_v24_moment_cleanup.sql
-- Planner V2.4, owner-approved in the brief. Ids only (no names or text in this public repo).
--   1. Two planner changes that were saved as moments become change history (kind 'change'). Not deleted.
--   2. Three moments on the wrong day and three near-duplicates are archived (never deleted).
--   3. The one kept moment of that conversation is marked as contact, positive. (Its line is set from the app.)
-- Safe to re-run. Rollback: supabase/migrations/rollback/20261219018200_v24_moment_cleanup.down.sql
update public.person_moments set kind = 'change', is_contact = false, updated_at = now()
 where id in ('a25ef583-9202-4b9f-a076-186740ad9533', 'c49358e5-9637-4fa8-8bdf-149788470ad1') and kind <> 'change';
update public.person_moments set archived_at = now(), updated_at = now()
 where id in ('306809b8-a774-4e07-9078-f2bce1609e0f', 'cfe42d2b-6135-4c97-b8a6-faae2b9338ff', '52400707-ae82-4b31-a499-c24d65638691',
              '3acc479d-b33d-4b98-8b7d-d3b6ecaa9121', 'fb55056c-c23b-4978-96fe-c2ba9a094e7f', '79826ee3-0f66-47c3-8df9-1fb981d6cc8d')
   and archived_at is null;
update public.person_moments set tone = 'positive', is_contact = true, updated_at = now()
 where id = '96cd85d1-ed0a-43a6-b87d-86f49ad0bafb';
select (select count(*) from public.person_moments where kind = 'change') as change_rows,
       (select count(*) from public.person_moments where archived_at is not null) as archived_rows;
