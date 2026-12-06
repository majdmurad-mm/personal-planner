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

| Migration | Applied | How |
|---|---|---|
| 20261203002000_time_backup | 2026-12-03 | Supabase SQL editor, one transaction together with 2100–2600 |
| 20261203002100_actions_done_at | 2026-12-03 | same transaction |
| 20261203002200_durations | 2026-12-03 | same transaction |
| 20261203002300_life_chapters | 2026-12-03 | same transaction |
| 20261203002400_milestones | 2026-12-03 | same transaction |
| 20261203002500_planner_settings_time | 2026-12-03 | same transaction |
| 20261203002600_time_hours | 2026-12-03 | same transaction |

Before the run: a dry run of all Time migrations (twice), the trigger behaviour and all rollbacks (twice) in a
rolled-back transaction; the planning tables were copied into the private backup schema by 2000 in the same
transaction. Row counts of the planning tables were the same before and after. Settings, chapters and
milestones are data, entered separately; they are not in the repo.

| Migration | Applied | How |
|---|---|---|
| 20261204003000_pillars_backup | 2026-12-03 | Supabase SQL editor, one transaction together with 3100–3200 |
| 20261204003100_pillars | 2026-12-03 | same transaction |
| 20261204003200_pillar_links | 2026-12-03 | same transaction |

Before the run: a dry run of the pillar migrations (twice) and rollbacks (twice) in a rolled-back transaction; the
five tables were copied into the private backup schema by 3000 in the same transaction. Row counts and the old
area text were the same before and after. In the same transaction, owner-approved corrections moved single
Growth rows to the pillar they belong to; those are data and are not in the repo.

| Migration | Applied | How |
|---|---|---|
| 20261205004000_work_backup | 2026-12-03 | Supabase SQL editor, one transaction together with 4100–4600 |
| 20261205004100_work_pillar | 2026-12-03 | same transaction |
| 20261205004200_project_fields | 2026-12-03 | same transaction |
| 20261205004300_links | 2026-12-03 | same transaction |
| 20261205004400_invoices | 2026-12-03 | same transaction |
| 20261205004500_milestone_project | 2026-12-03 | same transaction |
| 20261205004600_project_stats | 2026-12-03 | same transaction |

Before the run: a dry run of the Work migrations (twice), the project status trigger, the links uniqueness, the
"no money on Google projects" rule and all rollbacks (twice) in a rolled-back transaction; the touched tables were
copied into the private backup schema by 4000. Row counts and the old area text were the same before and after.
Sides, statuses and invoices are data, entered separately; they are not in the repo.

| Migration | Applied | How |
|---|---|---|
| 20261206005000_anatomy_bucket | 2026-12-03 | Supabase SQL editor, run twice in one transaction to prove it re-runs |

3D body step 4. Before the run: a dry run of all three (twice), four constraint checks (a 3D-only note saves; a
note with no place, a bad point and a bad mark kind are refused) and both rollbacks (twice), in a rolled-back
transaction. Note count was the same before and after; 5100 copied the touched tables into backup_20261206.

| Migration | Applied | How |
|---|---|---|
| 20261206005100_body3d_backup | 2026-12-03 | Supabase SQL editor, all three run twice in one transaction |
| 20261206005200_body_notes_3d | 2026-12-03 | same transaction |
| 20261206005300_body_marks | 2026-12-03 | same transaction |

3D body step 5 (owner OK'd the proposal). Before the run: a dry run (twice) and the rollback (twice) in a rolled-back
transaction; the rollback brought back every note's 2D-only state.

| Migration | Applied | How |
|---|---|---|
| 20261206005400_body_note_parts | 2026-12-03 | Supabase SQL editor, run twice in one transaction (counts: 4 notes moved, 1 kept on its 2D place) |

Health redesign step 4 (the outer body leaves the 3D viewer). Dry run (twice) and rollback (twice) in a rolled-back
transaction first; the rollback restored all 32 outer regions.

| Migration | Applied | How |
|---|---|---|
| 20261207006000_outer_to_inner | 2026-12-03 | Supabase SQL editor, run twice in one transaction (counts after: 0 outer regions, notes or marks on the outer body) |

Time redesign step 1 ("My week": from when the work block counts).

| Migration | Applied | How |
|---|---|---|
| 20261208007000_time_redesign_backup | 2026-12-03 | Supabase SQL editor (counts: 1 settings row live, 1 in backup_20261208) |
| 20261208007100_work_since | 2026-12-03 | same run (0 rows with work_since: the owner has not set it) |

Work redesign step 1 (mind map fields, waiting status, icon bucket). Dry run with the rollbacks in a rolled-back
transaction first (after the rollback: 0 new columns left).

| Migration | Applied | How |
|---|---|---|
| 20261209008000_work_map_backup | 2026-12-03 | Supabase SQL editor (goals, projects, actions copied to backup_20261209) |
| 20261209008100_work_map_fields | 2026-12-03 | same run (0 tasks had a "Waiting…" title, so 0 moved) |
| 20261209008200_work_icons_bucket | 2026-12-03 | same run (private bucket work-icons, per-user folder policy) |

Owner data (colours for 3 goals, icons for 10 projects) was set by a gitignored data script, not a migration.

People redesign step 1 (connection score, bands, pins, band history, photo bucket). Dry run with the rollbacks in a
rolled-back transaction first (after the rollback: 0 new columns left).

| Migration | Applied | How |
|---|---|---|
| 20261210009000_people_backup | 2026-12-03 | Supabase SQL editor (people, situations, links copied to backup_20261210) |
| 20261210009100_people_connection | 2026-12-03 | same run (108 people start in a band from their circle, 33 without one) |
| 20261210009200_people_photos_bucket | 2026-12-03 | same run (private bucket people-photos, per-user folder policy) |
| 20261210009300_people_bands_reset | 2026-12-03 | Supabase SQL editor, run twice while the formula was settled (counts after: 108 with a starting band, 33 without, 0 live history) |

Spirit pillar step 1 (day summary cards, mood, journal suggestions, experiences, life force settings, photo bucket).
Dry run with the rollbacks in a rolled-back transaction first. Note: the SQL editor now offers "Run and enable RLS";
use "Run without RLS" (every new table enables RLS itself; the auto-added step ran after the rollbacks and failed).

| Migration | Applied | How |
|---|---|---|
| 20261211010000_spirit_backup | 2026-12-03 | Supabase SQL editor (backup_20261211) |
| 20261211010100_spirit_data | 2026-12-03 | same run |
| 20261211010200_spirit_photos_bucket | 2026-12-03 | same run (private bucket spirit-photos) |
| 20261211010300_spirit_move_items | 2026-12-03 | same run (2 Spirit events moved to experiences, events archived) |

Planner pillar step 1 (Planner added, Skills archived, area reading, rows remapped). Dry run with the rollback in a
rolled-back transaction first.

| Migration | Applied | How |
|---|---|---|
| 20261212011000_planner_backup | 2026-12-03 | Supabase SQL editor (backup_20261212) |
| 20261212011100_planner_pillar | 2026-12-03 | same run (counts before and after in DECISIONS.md) |

Time Life improvements (Spirit and Money lanes; direction and strength on milestones and chapters). Dry run with the
rollback in a rolled-back transaction first.

| Migration | Applied | How |
|---|---|---|
| 20261213012000_life_backup | 2026-12-04 | Supabase SQL editor (backup_20261213: milestones, life_chapters) |
| 20261213012100_life_spirit | 2026-12-04 | same run (new kinds money and spirit; direction, strength; no rows changed) |

Data pass step 1 (pillar links on habits and day summaries, person moments + aliases, closeness). Dry run with all
three rollbacks in a rolled-back transaction first.

| Migration | Applied | How |
|---|---|---|
| 20261214013000_datapass_backup | 2026-12-04 | Supabase SQL editor (backup_20261214, 7 tables) |
| 20261214013100_pillar_links_more | 2026-12-04 | same run (16 of 16 habits linked through their goal; 0 day summaries exist) |
| 20261214013200_person_moments | 2026-12-04 | same run (table empty, aliases empty) |
| 20261214013300_closeness | 2026-12-04 | same run (108 of 141 people from circle; 33 without a circle left empty) |

Follow-up (Admin rename, pillar backfill, habit purge). Dry runs with the rollback in a rolled-back transaction first.

| Migration | Applied | How |
|---|---|---|
| 20261215014000_followup_backup | 2026-12-04 | Supabase SQL editor (backup_20261215, 10 tables) |
| 20261215014100_pillar_admin | 2026-12-04 | same run (key planner → admin; linked rows followed by cascade) |
| 20261215014200_pillar_backfill | 2026-12-04 | same session (4 notes → spirit; 5 tasks without any area stay No pillar) |
| 20261215014300_habits_purge | 2026-12-04 | same session: PERMANENT delete approved by the owner for habits only (16 habits, 771 ticks, their 16 tick lists); file backup backups/habits-backup-2026-12-04.json/.sql |

Last edits before going live. Dry runs with the rollback in a rolled-back transaction first.

| Migration | Applied | How |
|---|---|---|
| 20261216015000_golive_backup | 2026-12-04 | Supabase SQL editor (backup_20261216: milestones, life_chapters, planner_settings, actions) |
| 20261216015100_milestone_lanes | 2026-12-04 | same session (8 milestones to Spirit: 2 low, 1 high, 5 on the baseline) |
| 20261216015200_timeline_importance_colours | 2026-12-04 | same session (importance backfilled: 6 big, 9 medium milestones; chapters medium; lane colours empty) |
| 20261216015300_done_date_backfill | 2026-12-04 | same session (one task done_at → 2026-12-02 noon Berlin) |

Planner V2.1. Dry runs with the rollback in a rolled-back transaction first.

| Migration | Applied | How |
|---|---|---|
| 20261217016000_v21_backup | 2026-12-04 | Supabase SQL editor (backup_20261217: fin_accounts 10 rows, people 141 rows) |
| 20261217016100_fin_account_share | 2026-12-04 | same session (share_mode, my_share_amount, share_set_at; net worth view counts a fixed amount as least(amount, balance)) |
| 20261217016200_people_score_calculated | 2026-12-04 | same session (closeness_source may be 'calculated' after Clear) |
| (data, owner-approved in the brief) | 2026-12-04 | the shared account's share set to the owner's fixed amount; one person's score set to the owner's number (still pinned). Values not recorded here (public repo) |

Planner V2.3. Dry run with the rollback in a rolled-back transaction first.

| Migration | Applied | How |
|---|---|---|
| 20261218017000_v23_backup | 2026-12-05 | Supabase SQL editor (backup_20261218: gps_pings, points_of_interest, milestones, health_daily) |
| 20261218017100_location | 2026-12-05 | same session (location_visits, location_trips, location_settings, location_names; health_daily.stress_series; gps_pings index) |
| (data, owner-approved in the brief) | 2026-12-05 | Google Timeline import through the signed-in app (counts in DECISIONS.md, no values here); Home and Work saved places; trips away as proposed milestones |

Planner V2.4. Dry run with the rollback in a rolled-back transaction first (018100).

| Migration | Applied | How |
|---|---|---|
| 20261219018000_v24_backup | 2026-12-05 | Supabase SQL editor (backup_20261219: person_moments, day_summaries, points_of_interest, health_daily, people) |
| 20261219018100_v24_day | 2026-12-05 | same session (moment kind, archived bullets and cards, places I like, get_day_bundle) |
| 20261219018200_v24_moment_cleanup | 2026-12-05 | same session (2 moments to change history, 6 archived, 1 kept; ids only) |
| 20261219018300_v24_time_and_place | 2026-12-05 | same session (pillar name) |
| 20261219018400_v24_bundle_contacts | 2026-12-05 | same session (get_day_bundle_contacts) |
| (data, owner-approved in the brief) | 2026-12-05 | the kept moment's line (from the app); 4 Dec steps refreshed from Garmin Connect's page (values not recorded here) |
| 20261220019000_v25_backup | 2026-12-05 | Supabase SQL editor (backup_20261220: life_chapters, milestones, points_of_interest, location_visits) |
| 20261220019100_v25_lines | 2026-12-05 | same session, after a dry run (line columns and backfill, visit categories, poi categories, milestone source 'location'; the owner-specific data steps from data/private/v25/) |
| 20261221020000_v27_backup | 2026-12-05 | Supabase SQL editor (backup_20261221: milestones, life_chapters, location_names, points_of_interest) |
| 20261221020100_v27_durations | 2026-12-05 | same session (until, until_precision, ongoing; owner data step from data/private/v27: trip ends, one continuous low and its ongoing part, one milestone to People) |
| 20261221020200_v27_people_links | 2026-12-05 | same session (milestone_people, people.home_place_id and home_address; owner data step: trip links, two high stretches, one person's home; backup_20261221.people first) |
| 20261222021000_v28_backup | 2026-12-06 | Supabase SQL editor (backup_20261222: health_daily, experiences, location_visits, location_trips, gps_pings) |
| 20261222021100_v28_sync | 2026-12-06 | same session (health_daily heart_rate_series, hrv_readings, hrv_weekly_avg; sync_status, sync_keys, integration_secrets) |
| 20261222021200_v28_music | 2026-12-06 | same session (music_plays, music_artists, music_top, music_stats(), experiences.artists, cron job music-sync) |
| 20261222021300_v28_dupes | 2026-12-06 | same session (doubled GPS points from the old import moved to backup_20261222.gps_pings_duplicates; visits and trips had none) |
| 20261223022000_v291_backup | 2026-12-06 | Supabase SQL editor (backup_20261223: location tables, milestones, milestone_people, experiences, day_moods, day_summaries, health_status, body_notes, actions, music_artists, sync_status) |
| 20261223022100_v291_places | 2026-12-06 | same session (location_names.osm_class, location_names.transit) |
| 20261223022200_v291_sync_reasons | 2026-12-06 | Supabase SQL editor, after go-live (sync_status.reason_code also allows no_key, key_malformed, key_rejected, no_tokens; found by the force_fail run) |
| 20261224022900_v292_backup | 2026-12-06 | Supabase SQL editor (backup_20261224: life_chapters, milestones, milestone_people, goals, projects, actions, people, person_moments, body_notes, body_note_places_2d, location_names, day_summaries, planner_settings, pillars, sync_status, events) |
| 20261224023050_v292_body_surface | 2026-12-06 | Supabase SQL editor ("Run without RLS": the backup tables turn RLS on themselves, the other is temporary). 29 muscle-surface regions; 2 skin notes moved (to muscle.thigh_inner.r and muscle.groin.r); outer regions retired; backup in backup_20261224 |
| 20261224023100_v292_colours | 2026-12-06 | same session (life_chapters.subtype, colour check not valid, milestones.colour, planner_settings.life_row_tints) |
| 20261224023200_v292_work_admin | 2026-12-06 | same session (projects.colour) |
| 20261225030000_v293_backup | 2026-12-06 | Supabase SQL editor (backup_20261225: life_chapters, milestones, milestone_people, goals, projects, actions, people, person_links, person_moments, location_names, location_visits, location_settings, points_of_interest, day_summaries, planner_settings, pillars, spirit_settings, experiences; plus backup_20261225.schema_snapshot with the whole public schema as text) |
- 20261225030100_v293_scores — applied 2026-12-06 (pillar_scores, score_overrides/score_weights, actions.status_changed_at + trigger)
- 20261225030300_v293_spirit_shape — applied 2026-12-06
- 20261225030310_v293_place_merge — applied 2026-12-06
- 20261225030500_v293_card_width — applied 2026-12-06
- 20261225030320_v293_merge_old_flat — applied 2026-12-06 after a dry run (CTE renamed from e to edges: it clashed with a PL/pgSQL record). Merged 33 stays / 113.7 h; 0 cells archived (no cached cells of its own); east 3 visits, 201 m (within 220 m), not merged
- 20261225030600_v293_day_card_pillars — applied 2026-12-06; no change: all 60 cards already had a pillar
