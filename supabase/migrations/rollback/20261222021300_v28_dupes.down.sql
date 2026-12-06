-- Rollback of 20261222021300_v28_dupes.sql: the moved duplicate points go back into public.gps_pings.
insert into public.gps_pings select d.* from backup_20261222.gps_pings_duplicates d where not exists (select 1 from public.gps_pings g where g.id = d.id);
