# Rolling back V2.9.10: task and project pages, Net 0 from net worth (written 10 Dec 2026, not run)

`live-before-v2.9.10` (= `v2.9.9-live`) is the live state before this round; `v2.9.10-live` is what went live.

1. Website and functions: `git revert <the V2.9.10 commit>` and push, or move master back to `live-before-v2.9.10` and
   push. Pages and every edge function redeploy; the connector goes back to 2.21.0, tasks open in the old form again and
   Net 0 is scored from loans again at the next push.
2. Database: no schema change this round. Net 0's stored score and baseline live in `goals`; to put the old ones back,
   copy `score`, `score_history` and `score_baseline` for the Net 0 goal from `backup_20261230.goals`.
3. Copied first into `backup_20261230` (`20261230080000_v2910_backup.sql`): goals, projects, actions, events,
   pillar_scores, planner_settings, fin_accounts, fin_balances, fin_transactions, fin_imports, finance_snapshots,
   day_summaries, cron jobs and a schema snapshot. The full data export is
   `backups/production-backup-2026-12-10-v2910.json` (not in git).

# Rolling back V2.9.9: linked day cards, honest location, steadier pages, voice that understands (written 9 Dec 2026, not run)

`live-before-v2.9.9` (= `v2.9.8-live`) is the live state before this round; `v2.9.9-live` is what went live.

1. Website and functions: `git revert <the V2.9.9 commit>` and push, or move master back to `live-before-v2.9.9` and push.
   Pages and every edge function redeploy; the connector goes back to 2.20.0, the sidebar unfolds again, places last
   until the next fix again, and the wheel zooms again.
2. Database: `supabase/migrations/rollback/20261229070100_v299_owntracks_log_paypal.down.sql` puts the bank's own words
   back into `counterparty` wherever a PayPal receipt filled the shop, drops `fin_transactions.bank_text` and drops
   `owntracks_log` (counts only). Card links live inside `day_summaries.cards` (jsonb); the old code ignores them.
3. Copied first into `backup_20261229` (`20261229070000_v299_backup.sql`): day_summaries, pillar_scores,
   planner_settings, actions, projects, goals, gps_pings, location_visits, location_settings, location_names, sync_status,
   fin_transactions, fin_rules, fin_imports, cron jobs and a schema snapshot. The full
   data export is `backups/production-backup-2026-12-09-v299.json` (not in git).

# Rolling back V2.9.8: honest warnings, Admin waiting, scanned letters (written 8 Dec 2026, not run)

`live-before-v2.9.8` (= `v2.9.7-live`) is the live state before this round; `v2.9.8-live` is what went live.

1. Website and functions: `git revert <the V2.9.8 commit>` and push, or move master back to `live-before-v2.9.8` and push.
   Pages and every edge function redeploy; the connector goes back to 2.19.0 and the Garmin/Hevy warnings return.
2. Database: `supabase/migrations/rollback/20261228060100_v298_waiting_mail_ocr.down.sql` schedules the `hevy-sync` job
   again (from `backup_20261228.cron_job`). The new columns (`comm_accounts.last_ok_*` / `last_failed_*`,
   `actions.waiting_on` / `waiting_since`, `planner_settings.waiting_days`) are kept; the old code ignores them.
3. Garmin nightly: uncomment the `schedule:` lines in `.github/workflows/garmin-sync.yml`.
4. OCR results live in `knowledge_items.meta` and `knowledge_chunks`; the old code reads the chunks and ignores the
   meta. To switch reading off: `knowledge_source` `set_privacy` with `ocr: false`.
5. Copied first into `backup_20261228` (`20261228060000_v298_backup.sql`): sync_status, comm_accounts, actions,
   planner_settings, knowledge_sources, knowledge_items, knowledge_chunks, health_daily, cron jobs and a schema
   snapshot. The full data export is `backups/production-backup-2026-12-08-v298.json` (not in git).

# Rolling back V2.9.7: scores always show, Home in two slabs (written 7 Dec 2026, not run)

`live-before-v2.9.7` (= `v2.9.6-live`) is the live state before this round; `v2.9.7-live` is what went live.

1. Website and functions: `git revert <the V2.9.7 commit>` and push, or move master back to `live-before-v2.9.7` and push.
   Pages and every edge function redeploy; the connector goes back to 2.18.0. Note that the old code brings the old
   grief rule back (it hides every score while a loss milestone is ongoing).
2. Database: `supabase/migrations/rollback/20261227050100_v297_quiet_mode.down.sql` switches Quiet mode off. The column
   `planner_settings.quiet_mode` is kept (the old code ignores it).
3. The daily score rows written by the backfill can stay (the old code reads them). To put `pillar_scores` back as it
   was, use the copy in `backup_20261227.pillar_scores` (the commented lines in the down file).
4. Copied first into `backup_20261227` (`20261227050000_v297_backup.sql`): pillar_scores, planner_settings, milestones,
   life_chapters, day_moods and a schema snapshot. The full data export is
   `backups/production-backup-2026-12-07-v297.json` (not in git).

# Rolling back V2.9.6: location, Hevy, Home as Today, reliability (written 7 Dec 2026, not run)

`live-before-v2.9.6` (= `v2.9.5-live`) is the live state before this round; `v2.9.6-live` is what went live.

1. Website and functions: `git revert <the V2.9.6 merge>` and push, or move master back to `live-before-v2.9.6` and push.
   Pages and every edge function redeploy (owntracks goes back to one row per post; `hevy-sync` stays deployed but is
   harmless without its cron job).
2. Database: run `supabase/migrations/rollback/20261226040100_v296_location_hevy.down.sql`. It unschedules the hevy-sync
   cron job, drops the unique index, puts the moved duplicate fixes back from `backup_20261226.gps_pings_duplicates`,
   renames `live` stays back to `owntracks-kept` and restores the old sync_status service list. The new columns are kept
   (dropping them would lose the arrival times; the old code ignores them). Then re-run the get_day_bundle part of
   `20261219018100_v24_day.sql`.
3. Everything this round touched was copied first into `backup_20261226` (`20261226040000_v296_backup.sql`): gps_pings,
   location_visits, location_trips, workouts, workout_sets, goals, projects, actions and more, plus a schema snapshot.
   The full data export is `backups/production-backup-2026-12-07-v296.json` (not in git).
4. Hevy workouts added by the sync carry `source = 'hevy'` with a UUID `source_id`; archive them by that if needed.
5. The connector goes back to 2.17.0.

# Rolling back V2.9.5: Work › Week (written 7 Dec 2026, not run)

Website and connector only, no database change. `git revert <the V2.9.5 commit>` and push (Pages and the edge functions redeploy), or move master back to `live-before-v2.9.5` (= `v2.9.4-live`). The connector goes back to 2.16.0; `get_work` without `view` never changed.

# Rolling back V2.9.4: Gathered by pillar, People drop-down (written 7 Dec 2026, not run)

Website only, no database change. `git revert <the V2.9.4 commit>` and push, or move master back to the tag `live-before-v2.9.4` (= `v2.9.3-live`). The connector picks up `_shared/home.js` on the same push; the new `gathered.lanes` field is only added, nothing reads it but Home.

# Rolling back V2.9.3: one score per pillar, overrides and review fixes (written 6 Dec 2026, not run)

`live-before-v2.9.3` (`8a4987c`) is the live state before this round. `v2.9.3-live` is what went live.

## 1. The website and the connector

```powershell
git checkout master
git pull
git rm -r -q .
git checkout live-before-v2.9.3 -- .
git commit -m "Roll back to live-before-v2.9.3"
git push origin master
```

- The push redeploys Pages and the functions: the connector goes back to 2.15.0.
- The V2.9.2 code reads none of the new tables or columns, so the database can stay as it is.

## 2. The database (only if needed)

Run the down files in reverse order in the SQL editor (each copies what it removes into `backup_20261225` first):

1. `rollback/20261225030600_v293_day_card_pillars.down.sql`: removes guessed pillars only (none were guessed).
2. `rollback/20261225030500_v293_card_width.down.sql`: saves any card widths, then drops `goals.card_width` and `projects.card_width`.
3. `rollback/20261225030320_v293_merge_old_flat.down.sql`: takes the merge entry tagged `migration 20261225030320` off the saved place, so those stays count as their own place again.
4. `rollback/20261225030310_v293_place_merge.down.sql`: drops the merge columns.
5. `rollback/20261225030300_v293_spirit_shape.down.sql`: saves and drops `shape`, `peak` and `peak_precision`.
6. `rollback/20261225030100_v293_scores.down.sql`: saves and drops `pillar_scores`, `score_overrides`, `score_weights`, `actions.status_changed_at` and its trigger.
7. `rollback/20261225030000_v293_backup.down.sql`: keeps the backup schema (it only reports). Drop `backup_20261225` by hand once nothing in it is needed.

# Rolling back V2.9.2: page edits from the review (written 6 Dec 2026, not run)

`live-before-v2.9.2` (`c5d5088`) is the live state before this round. `v2.9.2-live` is what went live.

## 1. The website and the connector

```powershell
git checkout master
git pull
git rm -r -q .
git checkout live-before-v2.9.2 -- .
git commit -m "Roll back to live-before-v2.9.2"
git push origin master
```

- The push redeploys Pages and the functions: the connector goes back to 2.14.0, and `health-ingest` and `place-names` go back to V2.9.1.
- The V2.9.1 code reads none of the new columns, so the database can stay as it is.
- V2.9.1 code still has the browser place-name fallback (coordinates in a lookup URL). After a rollback, keep that in mind.

## 2. The database (only if needed)

Run the down files in reverse order in the SQL editor:

1. `supabase/migrations/rollback/20261224023200_v292_work_admin.down.sql`: copies any project colours to `backup_20261224.v292_project_colours_undo`, then drops `projects.colour`.
2. `supabase/migrations/rollback/20261224023100_v292_colours.down.sql`: copies chapter subtypes and colours, milestone colours and row tints to `backup_20261224`, then drops `life_chapters.subtype`, `milestones.colour` and `planner_settings.life_row_tints` (`life_chapters.colour` is older and stays).
3. `supabase/migrations/rollback/20261224023050_v292_body_surface.down.sql`: the two moved skin notes go back to their outer regions from `backup_20261224.body_notes_v292_surface`, the outer regions come back, and the 29 new muscle-surface regions are retired (kept).
4. `supabase/migrations/rollback/20261224022900_v292_backup.down.sql`: keeps the backup schema (it only reports). Drop `backup_20261224` by hand once nothing in it is needed.

# Rolling back V2.9.1: the closing release (written 6 Dec 2026, not run)

`live-before-v2.9.1` (`43e566c`) is the live state before this round. `v2.9.1-live` is what went live.

## 1. The website and the connector

```powershell
git checkout master
git pull
git rm -r -q .
git checkout live-before-v2.9.1 -- .
git commit -m "Roll back to live-before-v2.9.1"
git push origin master
```

- The push redeploys Pages and the functions: the connector goes back to 2.13.0, and `health-ingest`, `place-names` and `music-sync` go back to V2.8.
- The Garmin workflow goes back to its V2.8 schedule.
- If the sync key was replaced in the meantime, the new key still works with the V2.8 function, so nothing has to be redone.

## 2. The database (only if needed)

Run the down files in reverse order in the SQL editor:

1. `supabase/migrations/rollback/20261223022200_v291_sync_reasons.down.sql`: back to the V2.8 reason list; rows with a V2.9.1 code become "other".
1. `supabase/migrations/rollback/20261223022100_v291_places.down.sql`: copies `location_names.osm_class` and `transit` to `backup_20261223.location_names_v291_cols`, then drops both columns.
2. `supabase/migrations/rollback/20261223022000_v291_backup.down.sql`: only drops the backup schema. Run it last, and only once nothing in it is needed any more.

Place names written by the new batch are ordinary `location_names` rows (a name cache). The V2.8 code reads them as well, so they can stay.

The snapshot taken before the round is the schema `backup_20261223`, holding the location tables, milestones, day summaries, health status, body notes, actions and music artists. The full export is `backups/production-backup-2026-12-06-v291.json` (local, gitignored).

# Rolling back V2.8: Garmin nightly sync, Timeline upload, Location on Numbers, Music (written 6 Dec 2026, not run)

`live-before-v2.8` is the live state before this round (`cebe05d`, V2.7). `v2.8-live` is what went live.

## 1. The website and the connector

```powershell
git checkout master
git pull
git rm -r -q .
git checkout live-before-v2.8 -- .
git commit -m "Roll back to live-before-v2.8"
git push origin master
```

- Pages redeploys; the connector goes back to 2.12.0 on its own (the push touches `supabase/functions/**`).
- The functions `health-ingest` and `music-sync` stay deployed but nothing calls them once the workflow file is gone;
  delete them in Supabase › Edge Functions if wanted. Turn off the schedule first if the music migration is kept:
  `select cron.unschedule('music-sync');`
- The workflow `.github/workflows/garmin-sync.yml` disappears with the rollback, so the morning job stops.
- The V2.7 pages ignore the new columns and tables, so the website can go back without touching the database.

## 2. The database (only if needed, after the website), in this order

1. `supabase/migrations/rollback/20261222021300_v28_dupes.down.sql`: puts the moved duplicate GPS points back.
2. `supabase/migrations/rollback/20261222021200_v28_music.down.sql`: stops the schedule, moves the music tables into
   `backup_20261222`, copies `experiences.artists` there and drops the column, drops `music_stats`.
3. `supabase/migrations/rollback/20261222021100_v28_sync.down.sql`: copies the new health columns to the backup and drops
   them, moves `sync_status`, `sync_keys` and `integration_secrets` into the backup schema.
4. `supabase/migrations/rollback/20261222021000_v28_backup.down.sql`: keeps the backup schema (drop it by hand later).

Full exports from before the round: `backups/production-backup-2026-12-06-v28.json` (data) and
`backups/production-schema-2026-12-06-v28.json` (schema), both local and gitignored.

# Rolling back V2.7: durations, the Spirit curve, people on trips, place names, phone (written 5 Dec 2026, not run)

`live-before-v2.7` is the live state before this round (`728a8dc`, V2.5). `v2.7-live` is what went live.

## 1. The website and the connector

```powershell
git checkout master
git pull
git rm -r -q .
git checkout live-before-v2.7 -- .
git commit -m "Roll back to live-before-v2.7"
git push origin master
```

- Pages redeploys; the connector goes back to 2.11.0 on its own (the push touches `supabase/functions/**`).
- The `place-names` function stays deployed but nothing calls it; delete it in Supabase › Edge Functions if wanted.
- The V2.5 pages ignore the new columns and table, so the website can go back without touching the database.

## 2. The database (only if needed, after the website), in this order

1. `supabase/migrations/rollback/20261221020200_v27_people_links.down.sql`: keeps the trip links in
   `backup_20261221.milestone_people`, restores people's location text and home pins, drops the table and the two
   people columns.
2. `supabase/migrations/rollback/20261221020100_v27_durations.down.sql`: puts milestone lines back from
   `backup_20261221` and drops `until`, `until_precision` and `ongoing` (every stretch becomes a point again).
3. `supabase/migrations/rollback/20261221020000_v27_backup.down.sql`: keeps the backup schema (drop it by hand later).

Full exports from before the round: `backups/production-backup-2026-12-05-v27.json` (data) and
`backups/production-schema-2026-12-05-v27.json` (schema), both local and gitignored.

# Rolling back V2.5: Life timeline rows, the map page, connector 2.11.0 (written 5 Dec 2026, not run)

`live-before-v2.5` is the live state before this round (`c44dabd`, V2.4 plus its rollback notes). `v2.5-live` is what
went live.

## 1. The website and the connector

Option A, one commit that puts every file back:

```powershell
git checkout master
git pull
git rm -r -q .
git checkout live-before-v2.5 -- .
git commit -m "Roll back to live-before-v2.5"
git push origin master
```

- Pages redeploys.
- The connector goes back to 2.10.0 on its own, because the push touches `supabase/functions/**`.
- The service worker build goes back to `2026-12-05-v2.4`, so open pages show the "Updated, reload" toast.
- The V2.4 pages ignore the new columns, so the website can be rolled back without touching the database.

Option B is a hard reset of `master` to `live-before-v2.5` and a force push. That rewrites history; prefer Option A.

## 2. The database (only if needed, after the website)

Run in the Supabase SQL editor, in this order:

1. `supabase/migrations/rollback/20261220019100_v25_lines.down.sql`: puts chapter titles and ends, trip sources and
   place categories back from `backup_20261220`, archives the added neighbourhood chapter (never deletes it), restores
   the two check constraints and drops `line` and `location_visits.category`. The owner copy with the exact ids is
   `data/private/v25/20261220019100_v25_lines.full.down.sql`.
2. Only when the backup tables are no longer wanted: `drop schema backup_20261220 cascade;` (as noted in
   `supabase/migrations/rollback/20261220019000_v25_backup.down.sql`, which itself keeps the schema).

Trips the location pipeline adds after the rollback come back as `proposed` again (the V2.4 code).

The full export taken first is `backups/production-backup-2026-12-05-v25.json` (local, gitignored: 98 tables,
61,571 rows).

# Rolling back V2.4: Places lane, map card, editing day entries, Time and Place (written 5 Dec 2026, not run)

`live-before-v2.4` is the live state before this round (`b7c7abb`, V2.3 plus its rollback notes). `v2.4-live`
(`9cf097c`) is what went live.

## 1. The website and the connector

Option A, one commit that puts every file back:

```powershell
git checkout master
git pull
git rm -r -q .
git checkout live-before-v2.4 -- .
git commit -m "Roll back to live-before-v2.4"
git push origin master
```

- Pages redeploys.
- The connector goes back to 2.9.0 on its own (the push touches `supabase/functions/**`). `edit_day_entry` and `list`
  kind places disappear with it.
- The service worker build goes back to `2026-12-05-v2.3`.
- **The V2.3 pages don't use the new columns or functions**, so they keep working with the database as it is now.

Option B is a hard reset of `master` to `live-before-v2.4` and a force push. That rewrites history; prefer Option A.

## 2. The database (only if wanted)

Run in the SQL editor, newest first. Each step saves what it removes into `backup_20261219` first.

1. `supabase/migrations/rollback/20261219018400_v24_bundle_contacts.down.sql`
2. `supabase/migrations/rollback/20261219018300_v24_time_and_place.down.sql`: the pillar is named "Time" again.
3. `supabase/migrations/rollback/20261219018200_v24_moment_cleanup.down.sql`: the 9 touched moments go back to their
   saved copies, so the six archived moments are visible again.
4. `supabase/migrations/rollback/20261219018100_v24_day.down.sql`: removes `get_day_bundle`, the moment kind, the
   archived bullets and cards, and the liked-place columns, keeping copies in `backup_20261219`.

**To restore whole tables** from before this round, the copies are in the private schema `backup_20261219`
(`person_moments`, `day_summaries`, `points_of_interest`, `health_daily`, `people`), for example:

```sql
-- only if a table must be put back exactly as it was before V2.4 (later changes to it are lost)
-- begin; delete from public.person_moments; insert into public.person_moments select * from backup_20261219.person_moments; commit;
```

**The full export** taken first is `backups/production-backup-2026-12-05-v24.json` (local, gitignored).

**Data changes outside the migrations:**
- the kept moment's line (its old line is in `backup_20261219.person_moments`);
- 4 Dec's steps, refreshed from Garmin (the old value is in `backup_20261219.health_daily`).

# Rolling back V2.3, the Day timeline and location (written 5 Dec 2026, not run)

`live-before-v2.3` is the live state before this round (`2f3fca9`, V2.2 plus its rollback notes). `v2.3-live`
(`66d5731`) is what went live.

## 1. The website and the connector

Option A, one commit that puts every file back:

```powershell
git checkout master
git pull
git rm -r -q .
git checkout live-before-v2.3 -- .
git commit -m "Roll back to live-before-v2.3"
git push origin master
```

- Pages redeploys.
- The connector goes back to 2.8.0 on its own, because the push touches `supabase/functions/**`.
- **The `owntracks` function stays deployed:** the deploy only adds and updates functions, it never removes them. To
  stop it, either switch on "Pause location tracking" before rolling back, or delete the function in Supabase › Edge
  Functions.
- The service worker build goes back to `2026-12-05-v2.2`.

Option B is a hard reset of `master` to `live-before-v2.3` and a force push. That rewrites history; prefer Option A.

## 2. The database (only if the location data should go too)

The V2.2 pages simply don't read the new tables, so after step 1 they do no harm. To remove them, run
`supabase/migrations/rollback/20261218017100_location.down.sql` in the SQL editor.

- It first copies visits, trips, settings, the names cache and the stress series into `backup_20261218`, then drops
  them.
- The imported and phone points stay in `gps_pings` unless its last, commented line is run.
- The two saved places (Home, Work) and the proposed trip milestones stay too. Archive them on Places and map and on
  the Life map if they should go.

The full export taken first is `backups/production-backup-2026-12-05-v23.json` (local, gitignored). The tables as they
were before are in `backup_20261218`.

# Rolling back the V2 go-live (written 4 Dec 2026, not run)

Use this only if V2 has to come off the live site. Every step can be undone again by re-merging `v2`.

## 1. The website (GitHub Pages serves `master`)

`live-before-v2` points at the last commit before V2. `v2-live` is the commit that went live.

Option A keeps the history, so it's the safer one. It adds one commit that puts every file back to how it was at
`live-before-v2` (the files V2 added are removed):

```powershell
git checkout master
git pull
git rm -r -q .
git checkout live-before-v2 -- .
git commit -m "Roll back to live-before-v2"
git push origin master
```

(`git revert` on the range doesn't work here: the V2 history contains merge commits.)

Option B puts master back exactly where it was, rewriting the branch:

```powershell
git checkout master
git reset --hard live-before-v2
git push --force-with-lease origin master
```

Pages redeploys by itself within a minute or two. The service worker is network-first for code, and the next normal load
picks up the old build. If a phone still shows V2, reload once.

The `v2` branch is never deleted, so V2 can be merged again later.

## 2. The connector (Edge Function `planner-mcp`)

The connector redeploys on every push to master that touches `supabase/functions/**`. Both options above touch it,
so the old connector (before 2.6.0) comes back on its own. Check it with `connector_info`. If the workflow fails, run
it again from the Actions tab (`deploy-connector.yml`).

The old connector ignores the new columns (`importance`, `life_lane_colours`), so the database can stay as it is.

## 3. The database (only if data has to go back too)

The database has a single copy, so the website and connector rollbacks above don't need any of this. Run these in the
Supabase SQL editor, newest first, and only the ones you need:

| Order | Rollback file (`supabase/migrations/rollback/`) | What it restores |
|---|---|---|
| 1 | `20261216015300_done_date_backfill.down.sql` | The one task's done date, from `backup_20261216.actions` |
| 2 | `20261216015200_timeline_importance_colours.down.sql` | Copies importance and lane colours into the backup schema, then drops the columns |
| 3 | `20261216015100_milestone_lanes.down.sql` | Milestone kind, direction and strength, from `backup_20261216.milestones` |
| 4 | `20261216015000_golive_backup.down.sql` | Nothing (it keeps the backup schema on purpose) |

Earlier V2 migrations each have their own `.down.sql` in the same folder (see `supabase/migrations/APPLIED.md`).
Backup schemas `backup_20261202` … `backup_20261216` are still in the database.

**A full restore from the export:** `backups/production-backup-2026-12-04.json` is a local file, not in the
repository. It holds 95 tables as rows, taken before go-live. To restore one table:

1. Back up its current rows first (`create table backup_x.<table> as select * from public.<table>`).
2. Load the rows from the JSON for that table and upsert them by `id`.

Don't truncate. Restore table by table, as needed. Not in the export: secret and connection tables (left out on
purpose), derived search chunks, and server-only logs.

---

# Rolling back V2.1 (written 4 Dec 2026, not run)

`live-before-v2.1` is the live state before this round (`ba3820c`). `v2.1-live` is what went live.

## 1. The website and the connector

The same two options as above, with `live-before-v2.1` in place of `live-before-v2`. Option A:

```powershell
git checkout master
git pull
git rm -r -q .
git checkout live-before-v2.1 -- .
git commit -m "Roll back to live-before-v2.1"
git push origin master
```

Pages redeploys and the connector goes back to 2.6.0 on its own (the push touches `supabase/functions/**`).

## 2. The database (only if needed)

The 2.6.0 connector and the older pages ignore the new columns. With the code rolled back, the shared account still
counts the fixed amount, because `my_share` keeps the fraction in effect, and the person's score stays 95 as their
closeness number.

To undo the database changes too, run in the Supabase SQL editor, newest first:

| Order | Rollback file (`supabase/migrations/rollback/`) | What it does |
|---|---|---|
| 1 | `20261217016200_people_score_calculated.down.sql` | Lists rows cleared to "calculated" in `backup_20261217`, sets them back to "not placed", and restores the old check |
| 2 | `20261217016100_fin_account_share.down.sql` | Saves the share settings in `backup_20261217`, restores `my_share` from the backup, puts the net worth view back, and drops the three columns |
| 3 | `20261217016000_v21_backup.down.sql` | Nothing (keeps `backup_20261217`) |

**The two values set in this round:**

- **The shared account's share:** rollback 2 restores `my_share` from `backup_20261217.fin_accounts`, the state
  before (assumed 50 %).
- **The person's score:** restore their closeness from the backup by id:
  ```sql
  update public.people p set closeness = b.closeness, closeness_source = b.closeness_source, closeness_set_at = b.closeness_set_at, circle = b.circle
  from backup_20261217.people b where b.id = p.id and p.closeness is distinct from b.closeness;
  ```
  This puts back every person whose number changed since the backup. Check the row count first with a `select`.

# Rolling back V2.2, the Day page by pillar (written 5 Dec 2026, not run)

`live-before-v2.2` is the live state before this round (`62d7ea0`, the same as `v2.1-live`). `v2.2-live` (`4f66a2b`)
is what went live.

## 1. The website and the connector

Option A, one commit that puts every file back:

```powershell
git checkout master
git pull
git rm -r -q .
git checkout live-before-v2.2 -- .
git commit -m "Roll back to live-before-v2.2"
git push origin master
```

- Pages redeploys.
- The connector goes back to 2.7.0 on its own, because the push touches `supabase/functions/**`.
- The service worker build goes back to `2026-12-04-v2.1`. A changed build is enough for open pages to show the
  "Updated, reload" toast.

Option B is a hard reset of `master` to `live-before-v2.2` and a force push. That rewrites history; prefer Option A.

## 2. The database

Nothing to undo: this round changed no schema and no data. The saved cards were always in `day_summaries.cards`.
They're simply shown now. The full export taken first is `backups/production-backup-2026-12-05.json` (local,
gitignored).
