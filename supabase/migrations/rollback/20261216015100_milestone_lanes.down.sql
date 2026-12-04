-- Rollback of 20261216015100_milestone_lanes.sql: kind, direction and strength go back to what backup_20261216 holds.
update public.milestones m set kind = b.kind, direction = b.direction, strength = b.strength
from backup_20261216.milestones b where b.id = m.id and (m.kind, m.direction, m.strength) is distinct from (b.kind, b.direction, b.strength);
select 'milestone_lanes rolled back' as note;
