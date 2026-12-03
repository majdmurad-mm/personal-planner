-- Rollback of 20261203002600_time_hours.sql: the view and its two helper functions are removed (no data in them).
drop view if exists public.time_hours;
drop function if exists public.time_overlap_minutes(time, int, time, time);
drop function if exists public.time_area(text);
