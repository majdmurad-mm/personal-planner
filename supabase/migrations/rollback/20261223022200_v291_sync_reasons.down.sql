-- Undo 20261223022200_v291_sync_reasons: the V2.8 list again. Rows that carry a V2.9.1 code are set to 'other' first
-- (their sentence in reason is kept), so the old constraint can be added.
update public.sync_status set reason_code = 'other' where reason_code in ('no_key', 'key_malformed', 'key_rejected', 'no_tokens');
alter table public.sync_status drop constraint if exists sync_status_reason_code_check;
alter table public.sync_status add constraint sync_status_reason_code_check check (reason_code is null or reason_code in
  ('login_expired', 'changed', 'unreachable', 'refused', 'not_connected', 'other'));
