# Data audit (4 Dec 2026)

This is how pillars, day summaries, people, contacts and notes are stored today, and what links them. It's step 0 of
"Planner V2: Data pass, then Work, People and Spirit". The rule is to reuse what exists and not duplicate it. Only
counts appear here: no names, no text.

## Pillars

- **`pillars` is already a real table** (`20261204003100_pillars.sql`). Its columns: `key` (text, primary key),
  `name`, `colour_token`, `icon`, `position`, `stat_function`, `holds` and `archived_at`.
  - Seven live pillars: Health, Money, Time, Work, People, Spirit and Planner.
  - Skills is parked (`archived_at` set on 3 Dec).
  - The colour tokens are in `shared/areas.css`, and `_shared/pillars.js` mirrors the list for the pages and the
    connector.
- **Links:** `goals`, `projects`, `actions` (tasks, deadlines, blocks), `events` and `journal` (notes) each have:
  - `pillar text references pillars(key)`, so the key is the id;
  - `second_pillars text[]`;
  - the old area text kept beside them (`category`, `categories`, `secondary_categories`).
- **Coverage (live rows):**

  | Table | Rows | With a pillar |
  |---|---|---|
  | goals | 13 | 13 |
  | projects | 17 | 17 |
  | actions | 40 | 35 (the 5 without have no area at all) |
  | events | 1 | 1 |
  | journal | 61 | 57 |

- **Not linked yet:**
  - `habits`: 16 rows. All have a `goal_id`, so their pillar can come from their goal.
  - `day_summaries`: no row-level pillar. Each topic card in `cards` already carries an optional `pillar`.
- **Reading an area:** `pillar_from_area()` in SQL and `PPPillars.fromArea()` in JS give the same answer:
  - Health → health
  - Finance → money
  - Career → work
  - Maintenance, Home, Admin → planner
  - Relationships → people
  - Sol → spirit
  - Growth, Learning, Skills → work (set by the Planner brief on 3 Dec)
- "No pillar" is a null `pillar`. The pages say "No pillar".

## Day summaries

- **`day_summaries`:** `date`, `summary jsonb` (bullets), `topics text[]`, `source`, `cards jsonb`, `archived_at`.
  There is one row per day; a new save merges into it.
- **Live rows: 0.** Nothing has been saved yet.
- **A card today:** `{ id, title, summary, kind (practical|personal), pillar, project_id, source, tone (−2…2),
  emotion, emotion2 }`. Cards have no links to people, goals or more than one project, and no mention tone.
- Written by `save_day_summary` (and the voice tool). Read by the Day page, Spirit and `get_day`.

## People

- **`people`:** 141 live rows, 108 of them placed in a `circle`. Relevant columns:
  - Where they stand: `circle` (1–5), `quality` (strong, ok, weak, strained, conflict, cut_off), `energy`,
    `rhythm_days`.
  - Contact: `last_contact_at`, `last_contact_kind`.
  - The People redesign's computed score: `connection_score`, `connection_parts`, `score_on`, `band`, `band_since`,
    `band_pin`, `band_pinned_at`.
- **There are no aliases.** `findPerson()` in the connector matches the name with `ilike` and refuses when more than
  one person matches.
- **Related tables (owner rows behind RLS):**
  - `person_band_history`: band moves, with the reason and the score.
  - `person_situations`: "current situation" notes (0 live), with a free `mood` text.
  - `person_profile_notes`: research and opinion (0 live).
  - `person_links`: ties between two people, with a quality.
  - `links`: generic links from a project, goal, chapter or person to an email, document, note, event, transaction,
    invoice or task.
- **Where the score lives:** `_shared/people.js` (PPPeopleScore). It computes 0.50 tie + 0.25 tone + 0.25 contact,
  with 4 bands (inner ≥ 66, close ≥ 53, good ≥ 45, wider). The page and the connector share it.

## Contacts

- **There is no contacts table.** A contact is the change of `people.last_contact_at`, written by `log_contact` or the
  page.
- History is read back from `activity_log` (table `people`, op `update`, `after.last_contact_at`): there are 776 such
  log rows. The Day page and Time read contacts this way.

## Notes

- **`journal`** holds My words (61 live). It has `linked_objects jsonb` (links to people and others), `sentiment
  jsonb` (mood tags), `categories` and `pillar`.
- Mentions of a person are found by name in the text (`get_person_context`, PPPeopleScore) and by `linked_objects`.
- **Rule:** nothing writes notes into the journal unless the owner says yes. Claude's suggestions go to
  `journal_suggestions`.

## What links what today

| From | To | How |
|---|---|---|
| goal, project, task, event, note | pillar | `pillar`, `second_pillars` |
| habit | goal | `goal_id` (pillar through the goal) |
| task, event, habit | people | `linked_people_ids jsonb` |
| note | people and others | `linked_objects jsonb`, plus the name in the text |
| day summary card | pillar, one project | `cards[].pillar`, `cards[].project_id` |
| person | person | `person_links` |
| project, goal, chapter, person | emails, documents, notes … | `links` |
| contact | person | `people.last_contact_at` (history in `activity_log`) |

## Plan (reuse, don't duplicate)

1. **Pillars:**
   - Keep the `pillars` table and its links.
   - Add `pillar` and `second_pillars` to `habits` (backfilled from the habit's goal) and to `day_summaries` (filled
     from its cards).
   - Leave empty rows empty: that's "No pillar".
   - Keep the old text columns.
2. **Person moments:** a new table `person_moments`, one row per mention, with:
   - person (or none while unmatched), date, source and its id, a one-line summary, tone (positive, neutral,
     strained, conflict), whether it was a real contact;
   - for unmatched mentions: the name as said and the candidates.
   - Same owner-only RLS as notes. Add `people.aliases text[]` for name matching.
   - A moment that was a real contact also moves `last_contact_at`, so the existing contact history keeps working.
3. **Closeness:** add `people.closeness` (0–100) with where it came from:
   - Backfill from `circle`, marked "from circle".
   - `circle` stays, kept in step with the closeness band by a trigger.
   - `connection_score` stays as the engine behind the suggestions, which never apply by themselves.
