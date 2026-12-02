# Applied migrations

Which migrations have run on the live database, and when. Add a line for every run. No data, values or row
counts here: the repo is public.

| Migration | Applied | How |
|---|---|---|
| 20261202000000_health_backup | 2026-12-02 | Supabase SQL editor, one transaction together with 0100–0700 |
| 20261202000100_body_regions | 2026-12-02 | same transaction |
| 20261202000200_body_notes | 2026-12-02 | same transaction |
| 20261202000300_measurements | 2026-12-02 | same transaction |
| 20261202000400_food | 2026-12-02 | same transaction |
| 20261202000500_health_targets | 2026-12-02 | same transaction |
| 20261202000600_medical | 2026-12-02 | same transaction |
| 20261202000700_exercise_kind | 2026-12-02 | same transaction |

Before the run: a dry run of all migrations and all rollbacks in a rolled-back transaction, and an export of the
health tables to the owner's computer (gitignored, never committed).
