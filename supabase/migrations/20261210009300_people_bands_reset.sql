-- 20261210009300_people_bands_reset.sql
-- People redesign: the connection formula was revised on the day it shipped (see DECISIONS.md, "People redesign",
-- step 6). Bands written that day by the first formula are reset to where everyone started (their circle; Outer joins
-- Wider; nobody without a circle is placed yet), so the revised formula starts from the same point. Today's score is
-- cleared so the page works it out again, and the band moves logged that day are archived (kept, never deleted).
-- The values before the reset are copied into rollback_20261210b first. Safe to re-run.
-- Rollback: supabase/migrations/rollback/20261210009300_people_bands_reset.down.sql
create schema if not exists rollback_20261210b;
revoke all on schema rollback_20261210b from public, anon, authenticated;
do $$ begin
  if to_regclass('rollback_20261210b.people_bands') is null then
    create table rollback_20261210b.people_bands as select id, band, band_since, connection_score, connection_parts, score_on from public.people;
    alter table rollback_20261210b.people_bands enable row level security;
    create table rollback_20261210b.band_history_ids as select id from public.person_band_history where archived_at is null;
    alter table rollback_20261210b.band_history_ids enable row level security;
  end if;
end $$;
update public.people set band = case when circle is null then null else least(greatest(circle, 1), 4) end, band_since = null, score_on = null;
update public.person_band_history set archived_at = now() where archived_at is null;
-- check (counts only)
select count(*) filter (where band is not null) as with_band, count(*) filter (where band is null) as without_band,
       (select count(*) from public.person_band_history where archived_at is null) as live_history
from public.people where archived_at is null;
