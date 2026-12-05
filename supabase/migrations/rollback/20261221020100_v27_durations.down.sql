-- Rollback of 20261221020100_v27_durations.sql. Puts the lines back from backup_20261221 (the milestone that moved to
-- People returns to its old line) and drops the new columns (the stretches go back to points). Nothing is deleted.
update public.milestones m set line = b.line, updated_at = now()
  from backup_20261221.milestones b where b.id = m.id and m.line is distinct from b.line;
alter table public.milestones drop constraint if exists milestones_until_check;
alter table public.milestones drop constraint if exists milestones_until_precision_check;
alter table public.milestones drop column if exists until;
alter table public.milestones drop column if exists until_precision;
alter table public.milestones drop column if exists ongoing;
