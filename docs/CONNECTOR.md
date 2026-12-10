# Planner connector: tools after the slim-down (v2.0.0)

The owner connector (`/mcp`) used to list 146 tools. Claude voice calls stopped loading it, probably because voice mode
skips large connectors. Tools that share a pattern are now **merged into one tool with a `kind`, `action`, `mode` or `view`**,
and a separate **voice edition** (`/mcp-voice`) serves 21 small tools.

Nothing was dropped. Each merged route checks the arguments against the old tool's own schema and then runs the old tool's code,
so results, permissions, privacy (items kept from Claude stay hidden), archive-never-delete and activity-log entries are unchanged.
A field that belongs to another kind is refused with a message naming the allowed fields for that kind.

| | Tools | tools/list size |
|---|---|---|
| Owner connector before | 146 | 130,939 bytes (≈ 36.4k tokens) |
| Owner connector now | **119** | about 147,000 bytes (≈ 41k tokens) |
| Voice edition (`/mcp-voice`) | **21** | about 5,000 bytes (≈ 1.4k tokens) |
| Agent connector (agent token, unchanged) | 28 | 25,195 bytes |

The size falls less than the count because every field the old tools took is still there. Most of the remaining weight sits in
the core create/edit tools, which keep their full typed schemas on purpose.

The agent connector still serves its tools under their old names, so the Agent PgM bots are unaffected.

## Old tool → new tool

| Old tool | New tool | Call it with |
|---|---|---|
| `archive_action` | `archive` | `kind: "action"` |
| `archive_goal` | `archive` | `kind: "goal"` |
| `archive_project` | `archive` | `kind: "project"` |
| `archive_item` | `archive` | `kind: "item"` |
| `archive_record` | `archive` | `kind: "record"` |
| `restore_item` | `restore` | `kind: "item"` |
| `restore_record` | `restore` | `kind: "record"` |
| `complete_action` | `set_done` | `kind: "action"` |
| `uncomplete_item` | `set_done` | `kind: "item"`, `done: false` |
| `complete_item` | `set_done` | `kind: "item"` |
| `save_note` | `save_knowledge` | `kind: "note"` |
| `save_idea` | `save_knowledge` | `kind: "idea"` · renamed: `kind` → `ideaKind` |
| `save_link` | `save_knowledge` | `kind: "link"` |
| `save_quote` | `save_knowledge` | `kind: "quote"` |
| `save_author` | `save_knowledge` | `kind: "author"` |
| `add_note` | `save_knowledge` | `kind: "journal"` |
| `list_actions` | `list` | `kind: "actions"` |
| `list_events` | `list` | `kind: "events"` |
| `list_items` | `list` | `kind: "items"` · renamed: `kind` → `itemKind` |
| `list_goals` | `list` | `kind: "goals"` |
| `list_projects` | `list` | `kind: "projects"` |
| `list_notes` | `list` | `kind: "notes"` |
| `list_people` | `list` | `kind: "people"` |
| `list_decisions` | `list` | `kind: "decisions"` |
| `list_proposals` | `list` | `kind: "proposals"` |
| `list_agent_reports` | `list` | `kind: "agent_reports"` |
| `list_pois` | `list` | `kind: "pois"` |
| `list_located_items` | `list` | `kind: "located_items"` |
| `list_recent_knowledge` | `list` | `kind: "recent_knowledge"` |
| `get_tracker` | `list` | `kind: "tracker"` |
| `link_item` | `link` | `kind: "item"` |
| `link_people` | `link` | `kind: "people"` · renamed: `kind` → `relation` |
| `set_link_kind` | `link` | `kind: "people_kind"` · renamed: `kind` → `relation` |
| `link_scenarios` | `link` | `kind: "scenarios"` |
| `link_knowledge` | `link` | `kind: "knowledge"` |
| `remove_dependency` | `link` | `kind: "dependency"`, `remove: true` |
| `add_dependency` | `link` | `kind: "dependency"` |
| `set_recurrence` | `recurrence` | `action: "set"` |
| `end_recurrence` | `recurrence` | `action: "end"` |
| `skip_occurrence` | `recurrence` | `action: "skip"` |
| `edit_occurrence` | `recurrence` | `action: "edit_occurrence"` |
| `reschedule` | `reschedule` | `mode: "date"` |
| `snooze` | `reschedule` | `mode: "snooze"` |
| `make_someday` | `reschedule` | `mode: "someday"` |
| `get_planner_settings` | `settings` | `action: "get"`, `scope: "planner"` |
| `set_planner_settings` | `settings` | `action: "set"`, `scope: "planner"` |
| `get_reminder_settings` | `settings` | `action: "get"`, `scope: "reminders"` |
| `set_reminder_settings` | `settings` | `action: "set"`, `scope: "reminders"` |
| `set_reminders` | `settings` | `action: "set"`, `scope: "item"` |
| `list_upcoming_reminders` | `settings` | `action: "get"`, `scope: "upcoming"` |
| `set_health_condition` | `set_health` | `kind: "condition"` |
| `set_health_flag` | `set_health` | `kind: "flag"` |
| `set_health_status` | `set_health` | `kind: "status"` |
| `log_metric` | `log_metric` | `kind: "tracker"` |
| `log_body_metric` | `log_metric` | `kind: "body"` |
| `upsert_health_day` | `upsert_health` | `kind: "day"` |
| `upsert_workout` | `upsert_health` | `kind: "workout"` |
| `upsert_activity` | `upsert_health` | `kind: "activity"` |
| `upsert_routine` | `upsert_health` | `kind: "routine"` |
| `list_topics` | `topics` | `action: "list"` |
| `rename_topic` | `topics` | `action: "rename"` |
| `merge_topics` | `topics` | `action: "merge"` |
| `add_knowledge_source` | `knowledge_source` | `action: "add"` |
| `set_source_privacy` | `knowledge_source` | `action: "set_privacy"` |
| `remove_knowledge_source` | `knowledge_source` | `action: "remove"` |
| `sync_source` | `knowledge_source` | `action: "sync"` |
| `memory_get` | `memory_read` | `action: "get"` |
| `memory_search` | `memory_read` | `action: "search"` |
| `memory_overview` | `memory_read` | `action: "overview"` |
| `memory_topics` | `memory_read` | `action: "topics"` |
| `create_place` | `place` | `action: "create"` |
| `edit_place` | `place` | `action: "edit"` |
| `create_scenario` | `scenario` | `action: "create"` |
| `edit_scenario` | `scenario` | `action: "edit"` |
| `get_finance` | `get_finance` | `view: "summary"` |
| `get_finance_snapshot` | `get_finance` | `view: "snapshot"` |
| `get_communication_status` | `comm_status` | `view: "sources"` |
| `get_whatsapp_sync_state` | `comm_status` | `view: "whatsapp"` |

## Merged tools (19)

- `archive`: action, goal, project, item, record
- `restore`: item, record
- `set_done`: action, item+false, item
- `save_knowledge`: note, idea, link, quote, author, journal
- `list`: actions, events, items, goals, projects, notes, people, decisions, proposals, agent_reports, pois, located_items, recent_knowledge, tracker
- `link`: item, people, people_kind, scenarios, knowledge, dependency+true, dependency
- `recurrence`: set, end, skip, edit_occurrence
- `reschedule`: date, snooze, someday
- `settings`: get+planner, set+planner, get+reminders, set+reminders, set+item, get+upcoming
- `set_health`: condition, flag, status
- `log_metric`: tracker, body
- `upsert_health`: day, workout, activity, routine
- `topics`: list, rename, merge
- `knowledge_source`: add, set_privacy, remove, sync
- `memory_read`: get, search, overview, topics
- `place`: create, edit
- `scenario`: create, edit
- `get_finance`: net_worth, spending, loans, investments, accounts, freshness, summary, snapshot
- `comm_status`: sources, whatsapp

## Tools that stayed as they were (74)

`apply_plan`, `browse_onedrive_folders`, `cluster_knowledge`, `connector_info`, `create_action`, `create_event`, `create_goal`, `create_item`, `create_person`, `create_project`, `edit_action`, `edit_event`, `edit_goal`, `edit_item`, `edit_note`, `edit_person`, `edit_project`, `finish_spider_web`, `geocode_address`, `get_agenda`, `get_backlog`, `get_decision`, `get_exercise_progress`, `get_family_tree`, `get_health_summary`, `get_horizon`, `get_item`, `get_knowledge_item`, `get_location_history`, `get_month`, `get_next_session`, `get_person_context`, `get_spider_web`, `get_sync_status`, `get_today_overview`, `get_workout_history`, `list_knowledge_sources`, `log_checkin`, `log_contact`, `log_transaction`, `mail_attachment`, `mail_folders`, `mail_get`, `mail_search`, `map_knowledge`, `memory_archive`, `memory_save`, `mute_item`, `plan_day`, `plan_week`, `quick_add`, `read_scans`, `save_person_research`, `save_whatsapp_chat`, `schedule_from_backlog`, `search_everything`, `search_items`, `search_knowledge`, `set_action_decision`, `set_item_location`, `set_item_type`, `set_main_thing`, `set_milestone`, `set_person_situation`, `set_relationship`, `set_sleep_correction`, `spider_note`, `spin_thread`, `start_spider_web`, `unweave`, `weave_theme`, `weekly_review`, `write_health_brief`

## Voice edition: `/mcp-voice`

A second connector for Claude voice calls, on the same server and database, with its own token (`VOICE_MCP_TOKEN`).
Answers are plain sentences meant to be spoken: times and titles first, at most five things, no ids, no JSON.
Write tools take a name, not an id, and match it loosely. If nothing fits, they say so. If two things fit, they ask
"Did you mean A or B?" and change nothing. Writes appear in Today's "What Claude changed" feed marked **voice** (with
`_Memory/migration_voice_actor.sql` applied; until then they show as claude).

| Tool | What it does |
|---|---|
| `today` | Today at a glance: the main thing, what's next with times, free time from now, and the workout. |
| `agenda` (day) | A short spoken agenda for one day: today, tomorrow, a weekday or a date. |
| `add` (text) | Add something from one plain sentence, like 'call the landlord Wednesday 10:00'. |
| `done` (title) | Mark a task done by saying its name. |
| `move` (title, when) | Move a task or event by name to another time: tomorrow, Friday 9:00, or someday. |
| `main_thing` (text) | Set today's main thing, by naming a task or saying a new one. |
| `next_workout` | When the next workout is and which routine is due. |
| `health` | One line on readiness: energy, sleep, last workout and any pains. |
| `checkin` (energy, mood, note) | Log how you feel today: energy and mood from 1 to 5, and an optional note. |
| `note` (text) | Save a quick idea or note to Knowledge. |
| `find` (query) | Search everything and say the top three results. |
| `contact` (person, note) | Log that you talked to someone, with an optional short note. |
| `meal` (meal, what, items or saved) | Log what you ate; answers with the meal and today's totals against the targets. |
| `body` (where, what, clear, recovering) | A quick body note: 'right knee, sore after squats'. Asks which side when unclear; clear or recovering updates it. |
| `week` | How the week looks, in two short sentences: free hours left, the busiest day and the biggest block of time. |
| `milestone` (title, when, kind) | Add a milestone to the life timeline. `when` is a date, a month (2014-09) or just a year. |
| `character` | The pillars in two sentences: the stats that exist, and which are still to come. |
| `work` | Work in one or two sentences: deadlines this week, the next one, and work tasks due. |

### Add it in claude.ai as "Planner Voice"

1. Open `_Memory/voice_token.txt` on your computer (it is never committed) and copy the token.
2. In claude.ai: **Settings → Connectors → Add custom connector**. Name: **Planner Voice**.
3. URL: `https://eqguvoaysqspogtdmpun.supabase.co/functions/v1/planner-mcp/<token>/mcp-voice`, with the token pasted in place of `<token>`.
4. Leave the OAuth fields empty and save. In a voice call, turn on **Planner Voice** (you can leave the big connector off there).
5. Check it: ask "what's my day?" It should call `today` and answer in a few sentences.

## One task table

Every task, deadline and time block lives in one table, `actions` (`kind`: task, deadline or block). Where a task hangs is
`parent_type` (none, goal or project) plus `parent_id`. Calendar events are a separate table, `events`. The `*_item` tools
(`list_items`, `create_item`, `edit_item` …) read and write both through one view, so Claude never has to pick the table.

## Goal scores

Each goal has `score` (0–100) and `score_mode`: `manual` (your own rating, shown as x/10), `sleep` (7-day sleep score),
`workout` (workouts done of planned, 28 days), `net_zero` (share of the starting debt cleared) or `tasks` (tasks done, the
default). Auto scores refresh every morning and after a health sync or a finance snapshot; `score_history` keeps one point a
day for the 4-week sparkline. `create_goal` / `edit_goal` take `score`, `score_mode` and `secondary_areas`.

## iCloud Mail (read-only)

`mail_folders`, `mail_search` (from, subject, words, dates, folder, has attachment), `mail_get` (one message: text body and
attachment list) and `mail_attachment` (the text of a PDF, Word, Excel or text attachment). Folders are opened read-only
(IMAP EXAMINE): nothing is moved, flagged, marked read or deleted. The tools work once iCloud Mail is connected on the
Communication page with "Claude can read" on. Each search is written to the activity log as "Searched mail: <query>".
Scanned PDFs without a text layer come back without text (no OCR on the server).

## Scanned documents in Knowledge (read_scans)

The spider can read scans itself. `read_scans` with no id lists Knowledge items whose pages have no text or weak text
(scans the browser could not read, skipped scanned pages, quick browser OCR). With an id it returns up to 4 pages as
pictures: a scan's JPEG is passed on unchanged, other scans are wrapped as PNG; nothing is drawn or kept on the server.
With `save` it stores what Claude read as that page's text (Supabase only), so search and the spider web can use it.
Files come from the planner's own storage or from OneDrive folders set to **Index**; links-only and private files and
zones kept from Claude are never opened. Fax-style (CCITT), JBIG2 and JPEG 2000 pages cannot be shown and are listed
with the reason. Each read and save appears in the spider's steps on the Knowledge page.

## People: job, about, research (save_person_research)

`edit_person` takes `job` and `about` (what they do). `save_person_research` saves what Claude found online about a person,
with at least one source link, as a Research note on their People page. The owner's own view of a person (kind `opinion`)
is a separate list written only in the app; no connector tool reads or writes it, and `get_person_context` returns
research but never the owner's view. Both kinds live in `person_profile_notes` behind RLS and are hidden, never deleted.

## The day as one data point (get_day, get_days)

`get_day(date)` returns one day in short form: a summary (sleep score, mood, stress, workout yes/no, tasks done, spending), then health,
workouts with top sets, tasks done and due-not-done, events, notes (title and first lines), the check-in, money and people contacted.
`get_days(from, to, metrics?)` returns the same for up to 92 days: summary lines, or one series per metric, or (up to 14 days, `full: true`)
every day in full. Both are read-only and computed fresh from the live tables by `supabase/functions/_shared/day.js`, the same code the Day
page uses; nothing is stored. Sections without data are left out and a missing value is null, never 0. Days are Europe/Berlin; sleep belongs
to the morning you wake. Tasks count as done on the day they were ticked when the change log has it (since 10 Nov 2026), else on their due date.

**Mood** is never typed in. It is worked out per day from the feelings tagged in notes, Claude's own check-in from a conversation
(`log_checkin` now takes an optional `mood` 1–5 for how the owner sounded), the owner's energy check-in, the sleep score and average stress.
The voice edition has `day`: one spoken sentence for a date.

## Conversations with Claude (save_day_summary)

`save_day_summary(date, summary, topics, source)` saves 3 to 8 bullet points about a conversation to a day. It is shown on that Day page under
"Conversations with Claude" and returned by `get_day` as `conversations` (newest first, no ids). Summaries live in their own table,
`day_summaries`, never in Notes; several per day are fine; the owner can archive one on the page (archived, never deleted).
The voice edition has `save_summary`, which saves with source `voice`.

## Finance by bank and account (push_finance, get_finance)

Bank data arrives the way health data does: the owner signs in to a bank in the browser and approves 2FA, Claude reads the pages and pushes
what it read. No bank API, no stored login, read-only; nothing is clicked that moves money.

- `push_finance` kind `balances` (bank, as_of, every account seen): accounts are matched by key, name or the last 4 IBAN characters and created
  when new; every push is kept as a dated reading. Kind `transactions` (bank, account, list): the same transaction pushed twice is stored once
  (date, amount, counterparty, purpose); categories come from rules, the rest goes to "To check". Kind `balance`: one balance for a date.
- `get_finance` view `accounts`: banks and their accounts, net worth and its change since last month, cash against the cash floor, loans sorted
  by rate with payoff, cash flow by month (transfers between own accounts left out, the shared account kept apart); pass `account` for its
  transactions. View `freshness`: which accounts are older than 14 days or never read, with the reading guide per bank. View `summary`: every
  ledger account with its latest balance and date read (loan terms included) and the transactions in a date range. View `snapshot`: the older
  imported monthly snapshot.
- `log_transaction` (account key, name, other name or id; amount; description; optional date and category) writes one transaction into the
  ledger (`fin_transactions`): the same one sent twice is kept once, and without a matching category it goes to "To check". `get_day` and
  `get_days` read spending from the ledger too, leaving out moves between own accounts and money put into savings.
- The older `finance_accounts` and `finance_transactions` tables are archived (kept, read-only); nothing reads or writes them any more.
- Only the last 4 IBAN characters are ever stored; IBANs and card numbers inside a counterparty or purpose are cut to their last 4.
- A shared account counts with "my share" (50% by default) in net worth. Loans, the credit card and a Bauspar contract in its loan phase are
  debts; "Reach Net 0" follows the real loan balances (not the credit card) once accounts exist.
- Money V2 tools: `get_money_stat` (net worth, change since last month, cash against the floor, debt, last updated);
  `get_finance` views `net_worth` (own, owe and net per date, incomplete and snapshot-only dates marked), `spending` (by month, fixed
  and flexible against the average, subscriptions, how many to check), `loans` (sorted by rate, payoff date, interest still to pay;
  `payoffDate` gives an early-payoff estimate) and `investments` (value, put in, earned, Sparplan, holdings); `finance_to_check` and
  `categorise` (with `make_rule`); `update_balance`.
- Every `push_finance` and snapshot import is logged in `fin_imports` with rows added, skipped and to check, what it covered, and the
  known accounts or months it missed (reported, never filled in).
- Voice: `money` says net worth, cash against the floor and debt in one or two sentences.
- The model is `supabase/functions/_shared/fin.js`, shared with the Finance page. Tables: `fin_accounts`, `fin_balances`, `fin_transactions`,
  `fin_rules`, `fin_settings`, `fin_categories`, `fin_imports`, `fin_loans`, `fin_holdings`, `fin_actions` and the view `fin_net_worth`.

## Health V2: body notes, meals, measurements

The Health page opens on **Body** (a figure with four layers: muscles, skeleton, organs, outer body), with Training, Rest, Food
and Medical beside it. The tables come from `supabase/migrations/20261202*`, each with a rollback in `rollback/`.

- `body_note` (action add, update, clear, list): a pain, injury, condition, check-up, test result or note pinned to a place.
  Places come in plain words (`right knee`, `lower back`, `L4`, `liver`, `left forearm`) or as region ids from
  `body_regions`. When the side is missing or the words fit several places, it asks and saves nothing. States: watch,
  recovering, cleared (kept as history). Each note records who added it (you, Claude or voice) and when.
  3D body: a note also lands on the matching part of the 3D body (`right knee` → Patella, right), through
  `body_region_parts` (migration 5400). `part` names a 3D part directly (`left patella`, `Vertebra L4`,
  `Long head of biceps brachii, left`, from the models' public `anatomy/v1/parts.json`), with an optional `point`;
  words that are no 2D place but name a part work as `where` too. update and clear find a note by place or by part.
  Notes come back with `where` (2D region), `part` (clear name), `partId` and `point`. Voice `body` ("note on my left
  knee") lands on the part the same way.
- `log_measurement`: weight, waist, blood pressure (value and value2), a hand-taken resting heart rate, body fat.
- `log_meal`: the meal type, the owner's own words and the items Claude estimates (kcal, protein, carbs, fat, how sure), or a
  saved meal by name. Answers with the meal and the day's totals against the calorie and protein targets.
- `saved_meal` (save, list, archive) for one-phrase logging. `get_food` (from, to): daily totals and weekly averages.
- `get_body`: the status bar (readiness, Body Battery, sleep score, stress and weight, each against its 30-day average), the
  active notes (with their 3D part), `medicalMarks` (appointments, documents and sick periods marked on a 3D part), and
  the muscle load of the last 7 days from Hevy (a primary muscle counts each set, a secondary one half).
- `set_health` kind status, fixed: `normal` also closes a period whose end date is today or later, says which periods it
  closed, and when nothing is open it names the latest period instead of answering "closed 0". `closeStart` closes or
  corrects the period that began on that day.
- The older tools keep working and also write a copy into the new tables, so what they record shows on the new pages:
  `set_health` flag and the check-in's pains become body notes, `set_health` condition becomes a condition note with its
  check-up, and `log_metric` kind body becomes a measurement.

## Time V2: hours, free time, life timeline, habits

Planner V2 step 3 (migrations `supabase/migrations/20261203*`). Every number comes from `supabase/functions/_shared/time.js`
(PPTime), the same code the Time page uses, and follows the same rules as the `time_hours` view.

- `get_time_stat`: free hours this week (the days, minus the sleep window, minus work hours on work days, minus booked
  commitments), how many of them are already planned, what is left from now, and whether the work hours or the sleep
  window are assumptions (`assumed`, `work_source`, `sleep_source`). The Character homepage will read this.
- `get_time` (range day | week | month, date): hours per area for done tasks, events, ticked habits and workouts, with
  `default_hours` (hours that come from a default duration) and `planned_hours` per area; free and planned hours; the three
  busiest weeks ahead. A done task counts on the day it was done (`done_at`); a task the log could not date counts on its
  planned date, and the answer says how many (`tasks_dated_by_plan`).
- `get_timeline` (from, to, zoom life | year | week): chapters with their lane, milestones, and for year and week also
  events, deadlines and project due dates; goals with a due date as bars. Dates may be YYYY, YYYY-MM or YYYY-MM-DD.
- `chapter` (action add | edit | archive): a life chapter with title, kind (place, education, work, relationship, other),
  place, start, end (left out while ongoing), area, colour, summary. The precision of a date is kept (day, month, year).
  `link` and `unlink` attach a note or a Knowledge document. Editing a proposed chapter confirms it. Adding the same
  title and start twice changes nothing.
- `milestone` (action add | edit | archive): title, date (a year is enough), kind (education, work, move, travel, personal,
  health, other), chapter, note.
- `habit` (action list | edit | pause | done): the habits table, which no tool reached before. list shows schedule,
  duration and whether it is a default, area (from the goal), pause state and recent ticks. pause stops planning it
  (`resume: true` starts it again). done ticks the habit's daily-log line for a date.
- `set_done` now also records `done_at` (and clears it when unticked). A database trigger does the same for every
  other writer, so the page and voice record it too.
- Areas are read through one function (`PPTime.area`, `time_area()` in SQL): the stored names, the aliases Money, Work,
  People, Home, Admin, Learning, Self and Life, and the first entry of a list all give one answer; empty is "No area".
- Default durations (`duration_source` = default): task 30 min, deadline 30 min, block 60 min, event 60 min, habit 15 min.
- Habits count on days they were ticked by hand. Entries the daily log filled in automatically are not counted. The part
  of a habit inside the sleep window is not counted as time in an area.
- `set_health` milestone counters stay in `health_milestones` for the Health page; a copy goes onto the timeline as a
  milestone of kind health.

## Six pillars and the Data parts (Planner V2 phase 1)

Migrations `supabase/migrations/20261204*`. The shared code is `supabase/functions/_shared/pillars.js` (PPPillars);
Home uses the same file.

- Pillars, what the owner has: Health, Money, Time (with work and admin projects), People, Spirit, Skills. Table
  `pillars` (key, name, colour token, icon, order, stat function). Data parts, where data comes from: Numbers, Things
  (the Command Center), My words (notes, day summaries, From Claude), Others' words (Communication), Knowledge.
- The stat contract: each pillar has one function `get_<pillar>_stat` returning value, display, label, trend,
  trend_good, as_of and status (ok, no_data, coming). Built: `get_health_stat` (readiness), `get_money_stat` (net worth;
  the tool returns the Money details, the contract form is in `get_character`), `get_time_stat` (free hours this week).
  People, Spirit and Skills report `coming` and never carry a value.
- `get_character`: the six stats in one call, plus the five Data parts. Voice `character` says it in two sentences.
- Pillar parameter: `create_goal`, `edit_goal`, `create_project`, `edit_project`, `create_action`, `edit_action`,
  `create_event`, `edit_event`, `create_item`, `edit_item` and `edit_note` take `pillar` and `second_pillars` (a key, a
  pillar name or an old area name). An old `area` alone still works and sets the matching pillar (Career and
  Maintenance → time, Growth → skills, Sol → spirit). A pillar alone on a create also stores the matching area text,
  so older pages keep showing it. An edit with only a pillar changes only the link.
- The old area text is never removed. Reading a row's pillar: its link first, else its area (`pillar_of()` in SQL,
  `PPPillars.of` in code).
- The journal is the owner's: the instructions tell Claude never to write a note unless asked.

## Work (Planner V2 step 4)

Migrations `supabase/migrations/20261205*`. Work is the seventh pillar (order 4, orange). Career rows moved from Time
to Work; Time keeps hours and admin. Shared code: `supabase/functions/_shared/work.js` (PPWork), used by the Work page.

- `get_work`: both sides (Google, ArdForm Geo) with active projects (status, next deadline, open tasks), next deadlines
  and tasks due this week; ArdForm Geo also has linked income and open invoices. Plus hours on work this week (from
  Time) and the deadlines of the next 14 days. What each side is comes from the owner's goals, not from code.
  V2.9.5 (connector 2.17.0): `view: "week"` with optional `week_of` (any day of the week, default this week) returns
  the Work page's Week instead (`PPWork.week`): seven days Monday to Sunday (Berlin days) with their work tasks (title,
  time, project, side, done, status), `overdue` (open tasks from before that week and before today, oldest first),
  `no_date` (open tasks without a date, with a count), day and week footers, today and muted days. A work task has Work
  as its pillar (own, area, project or goal) or as a second pillar. Voice: `work` with `view: "week"` (or item "work
  week") answers in two sentences (`PPWork.sayWeek`).
- `get_project` (project id or title): the standard template: header, info bar, and the tabs in short (overview,
  tasks, linked emails with the mail sync state, documents, notes).
- `project` (action add | edit | archive): title, side, status (active, waiting, paused, done), start_date, end_date,
  due, client, aim, summary, key_links, info_fields, second_pillars, goal. `create_project` and `edit_project` accept
  the same template fields.
- `link_to_project` (kind, item, project, unlink): email, document, note, task, event, transaction or invoice, through
  the shared `links` table. A task without a project becomes that project's task. Unlinking archives the link.
- Google rule: titles, dates and status only. Transactions and invoices can't be linked to a Google project, its info
  bar never offers money, and `project_stats` returns no amounts for it.
- The journal is never changed: a note is only linked.


## Money: sources (Money redesign, December 2026)

Balances and transactions come only from Claude reading the banks in the browser (`push_finance`) and from
`update_balance`. The monthly snapshot import (`import_finance_snapshot`, the exported finance file) is retired and
archived in `archive/finance-snapshot-import/`; snapshots already stored are still read (`get_finance_snapshot`, the
Money history and Spending "from the monthly snapshot"). `get_finance` view `freshness` lists what to read next.

## People: connection, bands, photos (People redesign, December 2026)

Connector 2.1.0. Every number comes from `supabase/functions/_shared/people.js` (`PPPeopleScore`), the same code the
People page uses. The score is 0.50 × tie + 0.25 × tone + 0.25 × contact. The bands are Inner (66 or more), Close
(53 or more), Good (45 or more) and Wider. Notes are read only to count positive, neutral and strained mentions; no
note text is returned, and "Your view" is never read.

- `explain_connection(person)`: one sentence on why someone sits where they do, plus the band, whether it is pinned,
  the score, the three parts and the mention counts.
- `pin_band(person, band)`: band is `inner`, `close`, `good`, `wider` or `unpin`. A pin always wins over the score and
  is marked on the map. A move made by a pin is logged in `person_band_history` with reason `pin`.
- `get_people_stat`: how the close circle (the Inner and Close bands) feels, positive, neutral or strained, with a
  trend against 30 days ago. `say` is one or two sentences with no names. `get_character` now carries this stat.
- `person_photo(person, action, image_url?)`:
  - `get` returns a link that works for an hour.
  - `set` stores an https JPEG, PNG or WebP of at most 300 KB in the private `people-photos` bucket.
  - `remove` takes the photo off the person; the file is kept.
- Voice (`/mcp-voice`): `circle` answers "how's my circle doing?" in one or two sentences, with no names and no notes.

The existing people tools (`create_person`, `edit_person`, `set_relationship`, `log_contact`, `set_person_situation`,
the `list` tool with kind `people`, and the rest) are unchanged.

## Spirit: mood, life force, day cards, experiences (December 2026)

Connector 2.2.0, with 128 owner tools and 26 voice tools. The numbers come from `supabase/functions/_shared/spirit.js`
(`PPSpirit`), the same code the Spirit page uses.

- `save_day_summary` now takes `cards`: title, two to four sentences, kind `practical` or `personal`, optional pillar
  and project, and source. Personal cards carry Claude's guessed `tone` (−2…+2) and `emotion`.
  - There is one summary per day. A new save merges into it: bullets are appended, topics joined, and a card with
    the same title replaces the older one.
  - Bullets-only callers still work. `get_day` shows one conversation entry per day.
- **The journal rule, in code:**
  - `save_knowledge` with kind `journal` (`add_note`) writes to the journal only with `owner_asked: true`. Without
    it, the note is stored as a journal suggestion.
  - `edit_note` refuses without `owner_asked: true`.
  - `suggest_journal(day, text, title?)` stores a draft.
  - `journal_suggestion(action: list | accept | dismiss)`: accept needs `owner_said_yes: true`.
  - Voice `journal` answers yes or no.
- `mood(day, amplitude?, emotion?, emotion2?, note?, clear?)` sets or corrects a day, stored as confirmed. Voice
  `mood` does the same: "that day was tired, not sad".
- `log_checkin` takes `emotion` and `emotion2`; the owner's check-in always wins. The voice `checkin` now also stores
  its mood value.
- `experience(action: add | edit | archive | tune | list)`:
  - `add` takes travel (with `end_date`), concert, event, nice or inspiration, plus a size, place and people. A
    future date is a plan.
  - `tune` sets the half-life and the boosts.
  - Voice `experience` logs in one sentence.
- `get_spirit_stat` gives the week's mood (word, main emotion, words, trend) and life force (value, trend, days since
  the last experience). `say` gives "how am I doing?" in one or two sentences with no journal text; voice `spirit`
  uses it. `get_character` now carries it.
- `explain_life_force(day?)` gives one sentence, the experiences that still count and the settings.

## Planner pillar: the week (3 December 2026)

Connector 2.3.0, with 129 owner tools. Skills is parked and Planner (purple) takes its place.

- **Pillars:** every tool that takes a pillar accepts `planner`. The old area Maintenance now reads as Planner, and
  `skills` reads as Work. `get_character` lists Planner with its stat and leaves Skills out.
- `get_week(week?)`: one week, Monday to Sunday, from `supabase/functions/_shared/planner.js` (`PPPlan`), the same
  code the Planner page uses. It returns:
  - the cards per day: tasks, events, habits, workouts and work blocks, each with time, title, pillar, project or
    goal, minutes, status and overdue;
  - the Planner tasks with no date;
  - the five counters;
  - every overdue task;
  - a spoken summary.
- Voice `week`: the Planner summary ("Busy Tuesday and Thursday, 3 admin tasks open, the driving school call is
  overdue"), then the free hours left.
- `get_planner_stat` (inside `get_character`): admin tasks done this week of planned, plus the overdue count.

## Syncs, goals and done dates (V2.9.6, connector 2.18.0)

- `get_sync_status`:
  - `hevy` (new): the hourly Hevy sync (`hevy-sync`, also "Sync now" in Settings › Health check): last run, last
    success, last failure with a plain reason (`no_key`, `key_rejected`, `unreachable`, `changed`, `refused`, `other`),
    the last workout (date, title), and how many workouts the last run added and changed.
  - `owntracks` gains `points_today` (fixes stored today, one per fix: resends only move `last_seen_at`),
    `posts_today` (posts the phone sent today) and `stays_today` (stays from today's live points).
- `list_goals`: archived goals are left out unless `include_archived: true` (new); an archived row carries `archivedAt`.
  Progress counts live tasks only (a goal with no live tasks is 0 %, never done).
- `get_day`: a done item carries `doneAt` when the owner gave a done date (done_at) that falls on that day; the item is
  listed on that day instead of the day it was ticked.
- Places (`get_day_places`, `get_location_history`): a live place lasts until the next point (capped at 16 hours);
  imported Google Timeline days win over live points for the time they cover; live trips have mode "unknown".
- Tool counts unchanged: 134 owner tools, 31 voice tools.

## Scores always show; Quiet mode; past days (V2.9.7, connector 2.19.0)

- Every Score (in `get_character`, `score`, the `get_*_stat` tools and the voice `character` / `score` tools) now always
  carries its number. A loss no longer hides anything.
- New fields on a Score:
  - `quiet` (boolean): the owner's Quiet mode is on (Settings › Scores; off by default). Only then are `score`,
    `calculated`, `word`, the parts' values and `explain` left out. `grief` is kept as an alias of `quiet`, and
    `grief_note` now says "Quiet mode is on …: do not speak this score".
  - `tender` (boolean) and `tender_note`: a loss lies within one year before today (ongoing or not). Wording only: the
    numbers are fine to give when asked; never speak of recovery or improving; never read scores in the same breath as
    the loss. Spirit carries no `explain.moved` sentence while `tender` is true.
- `score` gains two actions:
  - `action: "quiet"`, `on: true | false`: switch Quiet mode. Answers `{ ok, quiet, changed }`.
  - `action: "day"`, `date: "YYYY-MM-DD"` (optional `pillar`): the scores of one past day, `{ date, scores: [Score] }`.
    A stored day is read; a day without a stored row is worked out as of that day and stored. A day ahead answers with
    an empty list and a note. Past days never carry a manual override.
- Voice: with Quiet mode on, `character` and `score` say that the numbers are left out and why.
- Tool counts unchanged: 134 owner tools, 31 voice tools.


## Manual sources, mail status, waiting, scanned letters (V2.9.8, connector 2.20.0)

- `get_sync_status`:
  - `garmin_nightly` is now `{ automatic_sync: "off", how, last_automatic_run }`; the failure fields and `notice` are
    gone. `garmin` gains `last_updated` and `note_line` ("Garmin · last updated 8 Dec, 17:40").
  - `hevy` is `{ automatic_sync: "off", last_workout, note_line, how, last_automatic_run }`.
  - A day is `partial` only when its last write was before 17:00 Berlin on that day.
- `get_today_overview` / `home`: Garmin and Hevy never appear in `sync_problem`, `syncProblems` or `needs_me`. A
  waiting task waited longer than `waiting_days` appears in `needs_me` as "follow up: …". A mail account appears only
  while its last failure is newer than its last good read, with the date.
- `comm_status` (`view: "sources"`): each mail account gains `lastRead`, `lastReadBy` (search, fetch, attachment,
  folders, sync, connect) and `failedAt`; `status` is `ok` unless it is failing now.
- `edit_item`: `waiting_on` (who) and `waiting_since` (YYYY-MM-DD). Setting either marks the task waiting; status
  `open` clears both. `get_item` / lists show them.
- Voice: new tool `waiting` (`title`, `on`, `since`, `off: true` to clear).
- `knowledge_source` (`action: "set_privacy"`) and `set_source_privacy`: `ocr: true | false` switches text recognition
  for scans in that folder. Turning it on answers `queuedForOcr` (files queued). `list_knowledge_sources` gains
  `ocrStats { read, poor, pending, failed }` per source with OCR on.
- `read_scans`: poorly read pages (OCR confidence under 60) rank lower.
- `score` / Score for Admin: `explain` names the tasks; new `tasks { overdue, on_time, waiting }` (each
  `{ id, title, days, on?, since? }`) and `wait_days`.
- Tool counts: 134 owner tools, 32 voice tools.

## Linked cards, honest location, fuzzy voice, PayPal shops (V2.9.9, connector 2.21.0)

New and changed fields (no tools added or removed; 134 owner tools, 32 voice tools):

- `save_day_summary` and voice `save_summary`: each card takes `links: { tasks, events, goals, projects, people }`,
  string arrays (ids or names, up to 8 each). Names are matched like voice (archived items count). The reply gains
  `links: { linked, not_found, unclear }`; stored cards carry `links: [{ type, id, title, pillar }]`. Old cards have
  none.
- `get_day` / `get_day_bundle` cards: `links` as stored.
- Voice `done`, `waiting`, `move`: new optional `closed: true` (a done or archived task may be used, only if it is the
  only match). `main_thing` uses the same match. Several matches: nothing changes, up to five are named.
- `quick_add` / voice `add`: understand "in the … project", "under …", "for …", a pillar, date, time, priority and
  "waiting on …". `quick_add` returns `filed: { project, project_asked, pillar, waiting_on }` and `note` when the
  project named does not exist (the task is added without one).
- `get_day_places`: `no_location_data: [{ from, to, minutes }]` (15 minutes or longer, up to now on today). A live
  place lasts until its last fix plus an hour.
- `get_sync_status`: `owntracks.days` (last 7 days, counts only: `posts`, `messages`, `new_points`, `resent`,
  `stale`, `by_type`, `by_trigger`, `rejected`), `owntracks.why` (plain words) and `owntracks.checks` (phone settings
  to look at, when nothing new arrives). `timeline.last_ok` is the last recorded Timeline upload.
- `finance_to_check`: new option `match_paypal: true` (matches the open blind PayPal lines to PayPal receipts in
  iCloud, read-only) and the reply's `paypal: { checked, matched, no_receipt, several, mail_error, shops }`; blind
  PayPal lines are listed with `paypal_no_shop: true`.
- `push_finance` (transactions): the reply gains `paypal` (the same counts) for the new lines of that push.
- A matched line: `counterparty` "PayPal · shop", the category from the rules on the shop, the bank's words in the new
  column `bank_text`.

## Task and project pages, Net 0 from net worth (V2.9.10, connector 2.22.0)

New and changed fields (no tools added or removed):

- Net 0 goals (`score_mode: "net_zero"`) are scored from net worth, the Money page's figure: 100 and done at or above
  zero, below it the share of the starting debt covered. `score_baseline` gains `basis` (`"net_worth"`, or `"loans"`
  when there are no balances), `at_or_above_zero` and `cleared`; `debt` is the debt now (minus net worth when below zero).
- Goal score output (`list` goals, `get_item`, `score`): `netZero` gains `basis` and `done`.
- `get_character`: the Money pillar gains `net_zero: [{ goal, id, score, done }]`.
- Voice `money`: starts with the Net 0 sentence ("done, net worth is at or above zero" or "N % of the starting debt
  covered").
- `update_balance` on a shared account now refreshes goal scores too (`push_finance` balances already did).
- `get_work` / the Work model: a project with status done reports `progress_pct: 100` and progress "Complete".
