-- Rollback of 20261229070100_v299_owntracks_log_paypal.sql.
-- The log holds counts only; it can go. bank_text: first put the bank's words back where a PayPal receipt filled the
-- shop, then drop the column.
update public.fin_transactions set counterparty = bank_text where bank_text is not null;
alter table public.fin_transactions drop column if exists bank_text;
drop table if exists public.owntracks_log;
