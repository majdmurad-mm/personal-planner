# Rolling back the Planner V2 Health migrations

Run the `.down.sql` files in reverse order, newest first, in the Supabase SQL editor:

    000700 exercise_kind → 000600 medical → 000500 health_targets → 000400 food → 000300 measurements
    → 000200 body_notes → 000100 body_regions → 000000 health_backup (does nothing; the backup is kept)

Nothing is lost in a rollback. Every new table, and every new column's values, is moved or copied into the
private schema `rollback_20261202` instead of being dropped. The old tables (health_flags, health_conditions,
body_metrics, bp_readings, meals, health_settings, exercise_muscle_map) were never changed except for the added
columns listed in each file, so they come back exactly as they were. The full copy taken before the migration
stays in `backup_20261202`.

Each rollback can be re-run safely. The connector and page code that use the new tables must be reverted first
(check out the commit before them on the v2 branch), or they will report the missing tables.

## Money (Planner V2 step 2)

Run newest first:

    001800 finance_legacy_archive → 001700 fin_net_worth → 001600 fin_actions → 001500 fin_holdings
    → 001400 fin_loans → 001300 fin_transactions_fields → 001200 fin_imports → 001100 fin_categories
    → 001000 finance_backup (does nothing; the copies are kept)

As for Health, nothing is lost: new tables and added columns' values move or are copied into rollback_20261202,
and the full pre-migration copy of every finance table stays in backup_20261202.

## Time (Planner V2 step 3)

Run newest first:

    002600 time_hours → 002500 planner_settings_time → 002400 milestones → 002300 life_chapters
    → 002200 durations → 002100 actions_done_at → 002000 time_backup (does nothing; the copies are kept)

Nothing is lost: new tables move into rollback_20261203 with their rows, added columns' values are copied there
before the columns go, and durations that were only defaults become empty again. The full pre-migration copy of
the planning tables stays in backup_20261203.

## Six pillars (Planner V2 phase 1)

Run newest first:

    003200 pillar_links → 003100 pillars → 003000 pillars_backup (does nothing; the copies are kept)

Nothing is lost: the pillar links are copied into rollback_20261204 before the columns go, the pillars table moves
there, and the old area text was never changed. The full pre-migration copy of the five tables stays in
backup_20261204.

## Work (Planner V2 step 4)

Run newest first:

    004600 project_stats → 004500 milestone_project → 004400 invoices → 004300 links → 004200 project_fields
    → 004100 work_pillar → 004000 work_backup (does nothing; the copies are kept)

Nothing is lost: new tables move into rollback_20261205 with their rows, added columns' values are copied there before
the columns go, rows moved to Work go back to Time (their area text never changed), and the full pre-migration copy of
the touched tables stays in backup_20261205.

## Anatomy bucket (Health 3D body)

    005000 anatomy_bucket: drops the write policies and makes the bucket private; files are kept.
