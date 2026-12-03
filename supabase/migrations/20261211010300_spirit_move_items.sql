-- 20261211010300_spirit_move_items.sql
-- Spirit: the events filed under Spirit become experiences (type "event", size medium, status done or planned by
-- date, source "moved", moved_from_event = the event's id), and the old events are archived (kept, never deleted).
-- The type of each moved item can be corrected afterwards (for example to "concert"). Safe to re-run: an event
-- already moved is not moved again.
-- Rollback: supabase/migrations/rollback/20261211010300_spirit_move_items.down.sql
insert into public.experiences (user_id, date, title, type, size, status, place, people, note, source, moved_from_event)
select e.user_id, e.date, e.title, 'event', 'medium', case when e.date > current_date then 'planned' else 'done' end,
       nullif(e.location_address, ''),
       coalesce((select array_agg(v::uuid) from jsonb_array_elements_text(case when jsonb_typeof(e.linked_people_ids::jsonb) = 'array' then e.linked_people_ids::jsonb else '[]'::jsonb end) v where v ~* '^[0-9a-f-]{36}$'), '{}'),
       null, 'moved', e.id
from public.events e
where e.pillar = 'spirit' and e.archived_at is null and e.date is not null
  and not exists (select 1 from public.experiences x where x.moved_from_event = e.id);
update public.events e set archived_at = now()
where e.pillar = 'spirit' and e.archived_at is null and exists (select 1 from public.experiences x where x.moved_from_event = e.id);
-- check (counts only)
select (select count(*) from public.experiences where source = 'moved') as moved, (select count(*) from public.events where pillar = 'spirit' and archived_at is null) as spirit_events_left;
