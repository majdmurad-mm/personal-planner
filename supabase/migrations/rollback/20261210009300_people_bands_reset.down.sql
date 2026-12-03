-- Rollback of 20261210009300_people_bands_reset.sql: puts back the bands, scores and live band history as they were
-- before the reset, from rollback_20261210b.
update public.people p set band = b.band, band_since = b.band_since, connection_score = b.connection_score, connection_parts = b.connection_parts, score_on = b.score_on
from rollback_20261210b.people_bands b where b.id = p.id;
update public.person_band_history h set archived_at = null from rollback_20261210b.band_history_ids x where x.id = h.id;
