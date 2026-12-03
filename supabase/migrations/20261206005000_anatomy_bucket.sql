-- 20261206005000_anatomy_bucket.sql
-- Health › Body in 3D: a public storage bucket for the converted anatomy models (generic human body, no personal
-- data): outer.glb, skeleton.glb, muscles.glb, organs.glb, parts.json and LICENSE.txt. The files are adaptations of
-- Z-Anatomy / BodyParts3D and carry CC BY-SA 4.0; the outer body is CC0 (MakeHuman).
--   * Anyone can read (the Body page loads them by public URL, cached).
--   * Only the planner's owner can add or replace files: the signed-in user who has a planner_settings row.
--   * Files are at most 10 MB, and only glTF binaries, JSON and plain text.
-- Notes, pins and everything personal stay in the database behind row level security, never in this bucket.
-- Safe to re-run.
-- Rollback: supabase/migrations/rollback/20261206005000_anatomy_bucket.down.sql

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('anatomy', 'anatomy', true, 10485760, array['model/gltf-binary', 'application/octet-stream', 'application/json', 'text/plain'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "anatomy: owner adds files" on storage.objects;
create policy "anatomy: owner adds files" on storage.objects for insert to authenticated
  with check (bucket_id = 'anatomy' and exists (select 1 from public.planner_settings s where s.user_id = (select auth.uid())));
drop policy if exists "anatomy: owner replaces files" on storage.objects;
create policy "anatomy: owner replaces files" on storage.objects for update to authenticated
  using (bucket_id = 'anatomy' and exists (select 1 from public.planner_settings s where s.user_id = (select auth.uid())))
  with check (bucket_id = 'anatomy' and exists (select 1 from public.planner_settings s where s.user_id = (select auth.uid())));
drop policy if exists "anatomy: owner lists files" on storage.objects;
create policy "anatomy: owner lists files" on storage.objects for select to authenticated
  using (bucket_id = 'anatomy' and exists (select 1 from public.planner_settings s where s.user_id = (select auth.uid())));

-- check
select id, public, file_size_limit from storage.buckets where id = 'anatomy';
