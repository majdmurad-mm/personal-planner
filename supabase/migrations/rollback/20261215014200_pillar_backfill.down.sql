-- Rollback of 20261215014200_pillar_backfill.sql: a link that was empty in backup_20261215 (taken just before) and is set
-- now is emptied again. Links set before the backfill, or set later by a person to something else, are left alone only
-- if the backup already had them; pillar_for_item() goes.
update public.goals x set pillar = null from backup_20261215.goals b where b.id = x.id and b.pillar is null and x.pillar is not null;
update public.projects x set pillar = null from backup_20261215.projects b where b.id = x.id and b.pillar is null and x.pillar is not null;
update public.actions x set pillar = null from backup_20261215.actions b where b.id = x.id and b.pillar is null and x.pillar is not null;
update public.events x set pillar = null from backup_20261215.events b where b.id = x.id and b.pillar is null and x.pillar is not null;
update public.journal x set pillar = null from backup_20261215.journal b where b.id = x.id and b.pillar is null and x.pillar is not null;
update public.habits x set pillar = null from backup_20261215.habits b where b.id = x.id and b.pillar is null and x.pillar is not null;
drop function if exists public.pillar_for_item(text, text);
select 'pillar_backfill rolled back' as note;
