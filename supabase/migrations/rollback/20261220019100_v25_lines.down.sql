-- Rollback of 20261220019100_v25_lines.sql. Puts chapter titles and ends, trip sources and place categories back from
-- backup_20261220, archives the neighbourhood chapter V2.5 added (never deletes it), and drops the new columns.
-- (The owner's copy with the exact ids is in data/private/v25/, not in this public repo.)
update public.life_chapters c set title = b.title, end_date = b.end_date, end_precision = b.end_precision, updated_at = now()
  from backup_20261220.life_chapters b where b.id = c.id and (c.title is distinct from b.title or c.end_date is distinct from b.end_date);
update public.life_chapters set archived_at = now() where kind = 'place' and source = 'claude' and line = 'places.residence' and archived_at is null
  and id not in (select id from backup_20261220.life_chapters) and created_at < '2026-12-06';
update public.milestones m set source = b.source from backup_20261220.milestones b where b.id = m.id and m.source = 'location';
update public.points_of_interest p set category = b.category from backup_20261220.points_of_interest b where b.id = p.id;
alter table public.milestones drop constraint if exists milestones_source_check;
alter table public.milestones add constraint milestones_source_check check (source = any (array['me', 'claude', 'voice', 'proposed', 'health']));
alter table public.points_of_interest drop constraint if exists poi_category_check;
alter table public.points_of_interest add constraint poi_category_check check (category is null or category = any (array['cafe', 'restaurant', 'bar', 'club', 'cinema', 'park', 'shop', 'viewpoint', 'other']));
alter table public.life_chapters drop column if exists line;
alter table public.milestones drop column if exists line;
alter table public.location_visits drop column if exists category;
