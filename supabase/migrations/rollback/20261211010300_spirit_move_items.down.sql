-- Rollback of 20261211010300_spirit_move_items.sql: brings the moved events back and archives their experiences.
update public.events e set archived_at = null from public.experiences x where x.moved_from_event = e.id and x.source = 'moved';
update public.experiences set archived_at = now() where source = 'moved' and archived_at is null;
