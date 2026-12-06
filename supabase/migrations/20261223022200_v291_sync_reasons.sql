-- V2.9.1: the Garmin sync's key and token reasons. sync_status.reason_code only allowed the V2.8 codes, so a failure
-- for no_key, key_malformed, key_rejected or no_tokens was refused by the table and never reached the planner.
-- Safe to re-run. Rollback: supabase/migrations/rollback/20261223022200_v291_sync_reasons.down.sql
alter table public.sync_status drop constraint if exists sync_status_reason_code_check;
alter table public.sync_status add constraint sync_status_reason_code_check check (reason_code is null or reason_code in
  ('login_expired', 'changed', 'unreachable', 'refused', 'not_connected', 'other', 'no_key', 'key_malformed', 'key_rejected', 'no_tokens'));
