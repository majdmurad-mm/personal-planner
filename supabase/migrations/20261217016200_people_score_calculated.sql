-- 20261217016200_people_score_calculated.sql
-- Planner V2.1, step 3: the owner's score override. closeness (0–100) with source 'owner' or 'claude' is the owner's
-- override and wins over the calculated connection score. Clearing it stores closeness null with the new source
-- 'calculated': the calculated score then places the person. People who never had a number keep source null and stay
-- "not placed yet", as before. No data is changed here.
-- Rollback: supabase/migrations/rollback/20261217016200_people_score_calculated.down.sql
alter table public.people drop constraint if exists people_closeness_source_check;
alter table public.people add constraint people_closeness_source_check check (closeness_source is null or closeness_source in ('owner', 'from_circle', 'claude', 'calculated'));
select count(*) filter (where closeness_source = 'owner') as set_by_owner, count(*) filter (where closeness is null) as no_number from public.people where archived_at is null;
