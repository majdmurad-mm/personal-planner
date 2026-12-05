-- Rollback of 20261221020200_v27_people_links.sql. The links are kept in backup_20261221 first (nothing is lost), then
-- the table and the two people columns go. People's location text and home pins are restored from backup_20261221.people.
create table if not exists backup_20261221.milestone_people as table public.milestone_people;
update public.people p set location = b.location, home_lat = b.home_lat, home_lng = b.home_lng
  from backup_20261221.people b where b.id = p.id and (p.location is distinct from b.location or p.home_lat is distinct from b.home_lat or p.home_lng is distinct from b.home_lng);
drop table if exists public.milestone_people;
alter table public.people drop column if exists home_place_id;
alter table public.people drop column if exists home_address;
