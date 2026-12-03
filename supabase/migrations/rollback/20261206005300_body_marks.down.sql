-- Rollback of 20261206005300_body_marks.sql.
-- The table moves into rollback_20261206 (kept, rows included).
create schema if not exists rollback_20261206;
revoke all on schema rollback_20261206 from public, anon, authenticated;
do $$ begin
  if to_regclass('public.body_marks') is not null and to_regclass('rollback_20261206.body_marks') is null then
    drop trigger if exists log_activity on public.body_marks;
    alter table public.body_marks set schema rollback_20261206;
  end if;
end $$;
