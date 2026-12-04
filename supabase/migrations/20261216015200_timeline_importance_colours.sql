-- 20261216015200_timeline_importance_colours.sql
-- Last edits, step 2: the Life map's sizes and colours become data, editable by voice.
--   * milestones.importance and life_chapters.importance: small, medium or big. It sets a station's dot size and
--     whether it gets a label. Backfill from the map's own size logic: a Spirit milestone with a strength takes it
--     (1 small, 2 medium, 3 big); otherwise by kind (education, work, move → big; travel, health, personal,
--     relationship, money, spirit → medium; the rest small). Chapters start at medium (their end stations).
--   * planner_settings.life_lane_colours (jsonb): per lane an override { input, light, dark } — the colour the owner
--     said and the contrast-checked versions for each theme. Empty = every lane in its pillar colour.
-- Safe to re-run. Rollback: supabase/migrations/rollback/20261216015200_timeline_importance_colours.down.sql
alter table public.milestones add column if not exists importance text;
alter table public.life_chapters add column if not exists importance text;
alter table public.milestones drop constraint if exists milestones_importance_check;
alter table public.milestones add constraint milestones_importance_check check (importance is null or importance in ('small', 'medium', 'big'));
alter table public.life_chapters drop constraint if exists life_chapters_importance_check;
alter table public.life_chapters add constraint life_chapters_importance_check check (importance is null or importance in ('small', 'medium', 'big'));
update public.milestones set importance = case
    when strength = 1 then 'small' when strength = 2 then 'medium' when strength = 3 then 'big'
    when kind in ('education', 'work', 'move') then 'big'
    when kind in ('travel', 'health', 'personal', 'relationship', 'money', 'spirit') then 'medium'
    else 'small' end
where importance is null;
update public.life_chapters set importance = 'medium' where importance is null;
alter table public.planner_settings add column if not exists life_lane_colours jsonb not null default '{}'::jsonb;
select importance, count(*) from public.milestones group by importance order by importance;
