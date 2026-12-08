-- V2.9.8: the owner's page reads the new mail status columns (timestamps and a 'via' word; no secret).
-- comm_accounts uses column grants so the stored password stays unreadable; these four were missing.
grant select (last_ok_at, last_ok_via, last_failed_at, last_failed_via) on public.comm_accounts to authenticated;
