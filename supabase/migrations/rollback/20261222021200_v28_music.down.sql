-- Rollback of 20261222021200_v28_music.sql. Stops the schedule; the music tables move to backup_20261222 (kept, not
-- dropped); experiences.artists is copied there, then dropped.
do $$ begin
  if exists (select 1 from cron.job where jobname = 'music-sync') then perform cron.unschedule('music-sync'); end if;
end $$;
alter table if exists public.music_plays set schema backup_20261222;
alter table if exists public.music_artists set schema backup_20261222;
alter table if exists public.music_top set schema backup_20261222;
create table if not exists backup_20261222.experiences_artists as select id, artists from public.experiences where artists <> '{}';
alter table public.experiences drop column if exists artists;
drop function if exists public.music_stats(date, date, int, uuid);
