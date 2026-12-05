-- Rollback of 20261219018300_v24_time_and_place.sql
update public.pillars set name = 'Time' where key = 'time';
