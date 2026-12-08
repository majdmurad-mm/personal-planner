-- Undo V2.9.8 mail column grants.
revoke select (last_ok_at, last_ok_via, last_failed_at, last_failed_via) on public.comm_accounts from authenticated;
