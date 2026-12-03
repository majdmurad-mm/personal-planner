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

| Migration | Applied | How |
|---|---|---|
| 20261202001000_finance_backup | 2026-12-03 | Supabase SQL editor, one transaction together with 1100–1800 |
| 20261202001100_fin_categories | 2026-12-03 | same transaction |
| 20261202001200_fin_imports | 2026-12-03 | same transaction |
| 20261202001300_fin_transactions_fields | 2026-12-03 | same transaction |
| 20261202001400_fin_loans | 2026-12-03 | same transaction |
| 20261202001500_fin_holdings | 2026-12-03 | same transaction |
| 20261202001600_fin_actions | 2026-12-03 | same transaction |
| 20261202001700_fin_net_worth | 2026-12-03 | same transaction |
| 20261202001800_finance_legacy_archive | 2026-12-03 | same transaction |

Before the run: a dry run of all finance migrations and rollbacks in a rolled-back transaction; the finance tables
were copied into the private backup schema by 1000 in the same transaction. Existing finance rows were unchanged.
In the same transaction, one owner-approved data change (an alias on one account) was made; it is not in the repo.
