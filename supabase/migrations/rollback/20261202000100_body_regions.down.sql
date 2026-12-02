-- Rollback of 20261202000100_body_regions.sql. Run AFTER rolling back 000200 (body_notes points at this table).
-- The region list is not personal data and is regenerated from shared/body_regions.js, so it is dropped outright.
drop table if exists public.body_regions;
