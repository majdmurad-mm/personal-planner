-- Rollback of 20261225030600_v293_day_card_pillars.sql. Takes the guessed pillar off again: only the keys "pillar" and
-- "pillar_guessed" of cards marked "pillar_guessed": true are removed; everything else on the cards (and any card Claude or
-- the owner gave a pillar later, which drops the mark) stays. The cards as they are now are copied into backup_20261225
-- first (archive, never delete). The original backup, backup_20261225.day_summaries_cards_030600, is kept.
create schema if not exists backup_20261225;
revoke all on schema backup_20261225 from public, anon, authenticated;
do $$
begin
  if to_regclass('backup_20261225.day_summaries_cards_030600_before_down') is null then
    create table backup_20261225.day_summaries_cards_030600_before_down as
      select id, user_id, date, cards, updated_at, now() as backed_up_at from public.day_summaries;
    alter table backup_20261225.day_summaries_cards_030600_before_down enable row level security;
  end if;
end $$;

with g as (
  select s.id, e.n,
         case when (e.card ->> 'pillar_guessed') = 'true' then e.card - 'pillar' - 'pillar_guessed' else e.card end as card,
         (e.card ->> 'pillar_guessed') = 'true' as changed
  from public.day_summaries s
  cross join lateral jsonb_array_elements(case when jsonb_typeof(s.cards) = 'array' then s.cards else '[]'::jsonb end) with ordinality e(card, n)
),
r as (
  select id, jsonb_agg(card order by n) as cards from g group by id having bool_or(changed)
)
update public.day_summaries s set cards = r.cards from r where s.id = r.id;

select count(*) as cards_still_marked_guessed
from public.day_summaries s
cross join lateral jsonb_array_elements(case when jsonb_typeof(s.cards) = 'array' then s.cards else '[]'::jsonb end) e(card)
where (e.card ->> 'pillar_guessed') = 'true';
