-- Rollback of 20261219018400_v24_bundle_contacts.sql
drop function if exists public.get_day_bundle_contacts(date, date);
