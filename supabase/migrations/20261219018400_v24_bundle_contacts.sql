-- 20261219018400_v24_bundle_contacts.sql
-- Planner V2.4: get_day_bundle also returns the day's archived contact moments (person and date only), so a contact that
-- came from moments archived as wrong (on the wrong day, doubled) no longer shows as "in touch" that day.
-- Rollback: supabase/migrations/rollback/20261219018400_v24_bundle_contacts.down.sql (back to the 018100 version).
create or replace function public.get_day_bundle_contacts(p_from date, p_to date)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('person_id', m.person_id, 'date', m.date)), '[]'::jsonb)
  from public.person_moments m
  where m.archived_at is not null and m.is_contact and m.person_id is not null and m.date between p_from and p_to;
$$;
revoke all on function public.get_day_bundle_contacts(date, date) from public, anon;
grant execute on function public.get_day_bundle_contacts(date, date) to authenticated;
