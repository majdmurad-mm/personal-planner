-- Rollback of 20261228060100_v298_waiting_mail_ocr.sql. The new columns are kept (the V2.9.7 code ignores them).
-- The hourly Hevy job is put back exactly as it was (schedule and command from the backup).
do $$ declare j record; begin
  select * into j from backup_20261228.cron_job where jobname = 'hevy-sync';
  if found and not exists (select 1 from cron.job where jobname = 'hevy-sync') then perform cron.schedule(j.jobname, j.schedule, j.command); end if;
end $$;
select (select count(*) from cron.job where jobname = 'hevy-sync') as hevy_jobs;
