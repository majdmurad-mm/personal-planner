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
