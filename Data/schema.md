# Personal Knowledge Base — `Data/brain.db`

This is the owner's single database for everything worth remembering: goals, projects, tasks, daily journal, and meeting/CRM data. It's not human-readable by just opening the file — ask Edith to query it (`sqlite3 Data/brain.db "..."`) if you want a look.

Every write against this db should start with `PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;` — SQLite doesn't persist those pragmas in the file itself, so they must be set per connection or the foreign keys below won't actually be enforced, and concurrent writers (Edith plus any team member writing independently) can hit spurious "database is locked" errors without the busy timeout.

## `projects`

Ongoing bodies of work. Everything else can optionally link back to a project.

| Column        | Meaning                                                         |
|---------------|------------------------------------------------------------------|
| `id`          | Auto-incrementing id.                                            |
| `name`        | Project name (unique).                                           |
| `status`      | `active` \| `on_hold` \| `completed` \| `cancelled`.             |
| `description` | What the project is.                                             |
| `start_date` / `target_date` / `end_date` | Dates as `YYYY-MM-DD` text.          |
| `notes`       | Free-form notes.                                                 |
| `created_at` / `updated_at` | Set automatically (trigger maintains `updated_at`).|

## `goals`

Longer-horizon outcomes, distinct from one-off tasks.

| Column        | Meaning                                                         |
|---------------|------------------------------------------------------------------|
| `id`          | Auto-incrementing id.                                            |
| `title`       | Short goal statement.                                            |
| `description` | Fuller detail.                                                   |
| `status`      | `active` \| `achieved` \| `abandoned`.                           |
| `target_date` | When the owner wants to hit it, if applicable.                   |
| `project_id`  | Optional link to `projects.id`.                                  |
| `notes`       | Free-form notes.                                                 |
| `created_at` / `updated_at` | Set automatically.                                |

## `goals` progress tables

Each goal has a `progress_type` (`milestone` \| `metric` \| `practice` \| `narrative`, column on `goals`) that determines which of these tables drives its main widget. A goal can still have rows in more than one — e.g. check-ins alongside milestones — the `progress_type` just decides what's primary.

### `goal_milestones`

Ordered checklist for `milestone`-type goals (e.g. a pipeline: decision → prep → applications → offer).

| Column        | Meaning                                                |
|---------------|---------------------------------------------------------|
| `id`          | Auto-incrementing id.                                   |
| `goal_id`     | FK to `goals.id`, cascades on delete.                   |
| `title`       | Milestone label.                                        |
| `status`      | `todo` \| `doing` \| `done`.                             |
| `sort_order`  | Display order.                                          |
| `target_date` / `done_at` | Optional dates as `YYYY-MM-DD`.             |
| `created_at`  | Set automatically.                                      |

### `goal_metrics`

Quantified targets for `metric`-type goals (e.g. body fat %, weight, weekly mileage).

| Column        | Meaning                                                |
|---------------|---------------------------------------------------------|
| `id`          | Auto-incrementing id.                                   |
| `goal_id`     | FK to `goals.id`, cascades on delete.                   |
| `label`       | Metric name.                                             |
| `unit`        | e.g. `%`, `kg`, `km`, `sessions`.                        |
| `start_value` / `target_value` / `current_value` | Numeric values, nullable until known. |
| `direction`   | `up` \| `down` — which way is progress.                 |

### `goal_habits`

Streak/consistency tracking for recurring-habit goals (e.g. workout streak, held N×/week).

| Column             | Meaning                                            |
|--------------------|-----------------------------------------------------|
| `id`               | Auto-incrementing id.                              |
| `goal_id`          | FK to `goals.id`, cascades on delete.               |
| `label`            | Habit name, e.g. `Workout streak`.                 |
| `frequency_target` | How many times per `frequency_period` counts as "held". |
| `frequency_period` | `day` \| `week` \| `month`.                        |
| `streak_count`     | Current streak length, in `frequency_period` units unless noted otherwise. |
| `last_logged_date` | Last date the streak was updated — used to detect breaks. |
| `created_at`       | Set automatically.                                 |

### `goal_checkins`

Freeform check-ins/reflections, used across `practice` and `narrative` goals (and as a supplement on any goal).

| Column         | Meaning                                              |
|----------------|--------------------------------------------------------|
| `id`           | Auto-incrementing id.                                |
| `goal_id`      | FK to `goals.id`, cascades on delete.                |
| `checkin_date` | Defaults to today.                                   |
| `rating`       | Optional numeric self-rating.                        |
| `mood`         | Optional freeform mood text.                          |
| `note`         | The check-in content.                                |
| `created_at`   | Set automatically.                                    |

### `goal_daily_logs`

One row per goal per day — a lightweight behavioral log for `metric`-type goals that chart daily consistency (e.g. training/eating/rest), feeding a GitHub-style contribution heatmap and a last-7-days activity list. Nullable booleans mean "not logged" (no row, or a `NULL` field) is a distinct state from "logged false" — never conflate the two into a fabricated miss.

| Column        | Meaning                                                |
|---------------|---------------------------------------------------------|
| `id`          | Auto-incrementing id.                                   |
| `goal_id`     | FK to `goals.id`, cascades on delete.                   |
| `log_date`    | Defaults to today. One row per `(goal_id, log_date)` — unique constraint. |
| `gym`         | `0`/`1`/`NULL` — strength session happened.             |
| `ran`         | `0`/`1`/`NULL` — running session happened.              |
| `distance_km` | Optional, set on run days.                              |
| `ate_clean`   | `0`/`1`/`NULL` — on-plan eating day.                     |
| `rest_day`    | `0`/`1`/`NULL` — intentional rest, counts as a pass, not a miss. |
| `note`        | Free-form note for the day.                              |
| `created_at`  | Set automatically.                                       |

## `contacts`

People — the CRM side of meeting notes.

| Column         | Meaning                                                        |
|----------------|-------------------------------------------------------------------|
| `id`           | Auto-incrementing id.                                          |
| `name`         | Contact's name.                                                |
| `organization` | Where they work/are affiliated.                                |
| `role`         | Their title/role.                                              |
| `email` / `phone` | Contact details.                                            |
| `relationship` | e.g. `client`, `investor`, `friend`, `vendor`.                 |
| `notes`        | Free-form notes.                                               |
| `created_at` / `updated_at` | Set automatically.                              |

## `tasks`

Anything actionable the owner hands off.

| Column        | Meaning                                                          |
|---------------|---------------------------------------------------------------------|
| `id`          | Auto-incrementing id.                                            |
| `title`       | Short task title.                                                |
| `description` | Fuller detail on what's being asked.                             |
| `assignee`    | Team member name it's delegated to, or NULL if unassigned.      |
| `status`      | `pending` \| `in_progress` \| `blocked` \| `done` \| `cancelled`.|
| `priority`    | `low` \| `normal` \| `high`.                                     |
| `source`      | Where it came from, e.g. `live request`, `Team Inbox: <file>`, `meeting:<id>`. |
| `output_path` | Path to the deliverable in `Owner's Inbox/`, once produced.      |
| `notes`       | Free-form notes/updates.                                          |
| `project_id`  | Optional link to `projects.id`.                                   |
| `goal_id`     | Optional link to `goals.id`.                                      |
| `created_at` / `updated_at` | Set automatically.                                 |
| `completed_at` | Set when status moves to `done` or `cancelled`.                  |

## `journal_entries`

Daily personal journaling. Multiple entries per day are allowed.

| Column        | Meaning                                                          |
|---------------|---------------------------------------------------------------------|
| `id`          | Auto-incrementing id.                                            |
| `entry_date`  | Defaults to today (`YYYY-MM-DD`).                                |
| `title`       | Optional title.                                                  |
| `content`     | The entry text.                                                  |
| `mood`        | One of `great` \| `good` \| `neutral` \| `low` \| `rough`, or NULL.|
| `tags`        | Comma-separated free-form tags, e.g. `gratitude,work,health`.    |
| `project_id`  | Optional link to `projects.id`.                                  |
| `created_at` / `updated_at` | Set automatically.                                 |

## `meetings` / `meeting_attendees`

Meeting notes, CRM-linked to attendees via `contacts`.

**`meetings`**

| Column         | Meaning                                                        |
|----------------|-------------------------------------------------------------------|
| `id`           | Auto-incrementing id.                                          |
| `meeting_date` | Defaults to today.                                             |
| `title`        | Meeting title/subject.                                         |
| `notes`        | Full meeting notes body.                                       |
| `action_items` | Raw record of what was decided. Real follow-ups should also be promoted into `tasks` (see below), linked via `source: meeting:<id>`. |
| `project_id`   | Optional link to `projects.id`.                                 |
| `created_at` / `updated_at` | Set automatically.                              |

**`meeting_attendees`** — join table: `(meeting_id, contact_id)`, cascade-deletes with either side. A contact must exist before being linked as an attendee — create the contact first if they're new.

## `activity_log`

Append-only history of what happened across the workspace — "what, when, from where." Distinct from `journal_entries`: this is an objective, third-person event record written automatically by Edith/agents/system; the journal is the owner's subjective, first-person reflection. **Never mirror journal `content` or `mood` into this table.**

| Column        | Meaning                                                          |
|---------------|---------------------------------------------------------------------|
| `id`          | Auto-incrementing id.                                            |
| `occurred_at` | UTC ISO-8601 timestamp; defaults to now. Indexed `DESC` for the feed. |
| `actor`       | Who did it: `Edith`, `Nolan`, `Sage`, `Mira`, `owner`, `system`. |
| `action`      | `object.verb` dotted namespace, e.g. `task.create`, `goal.update`, `hire.approve`. Filter with `action LIKE 'task.%'`. |
| `object_type` | The noun: `task`, `goal`, `project`, `meeting`, `journal_entry`, `contact`, `hire`. |
| `object_id`   | Soft reference to the source row — **not** a real FK (so deleting a task doesn't erase its history). NULL-able. |
| `object_label`| The object's title/name **frozen at event time**, so old lines still read right after renames/deletes. |
| `source`      | Where it came from — same vocabulary as `tasks.source` (`live request`, `meeting:<id>`, `Team Inbox: <file>`, `system`). |
| `summary`     | Optional pre-rendered sentence for events that don't fit the template (e.g. hires). Usually NULL; the UI templates the line from the structured fields. |
| `changes`     | JSON diff for updates only, `{"field":[old,new]}`, e.g. `{"status":["in_progress","done"]}`. Scalar fields only — never long free-text bodies. |
| `metadata`    | JSON escape hatch; NULL when unused.                            |

**Append-only by convention** — writers only ever `INSERT`. Log state-changing domain events (create / meaningful update / status change / delete / hire), not reads, UI queries, or `updated_at`-only touches. Indexed on `occurred_at DESC`, `object_type`, `actor`.

## Full-text search

Three FTS5 virtual tables shadow their source tables and stay in sync automatically via triggers (insert/update/delete on the source table updates the index — never write to the `_fts` tables directly):

- `journal_entries_fts` — indexes `title`, `content` from `journal_entries`.
- `meetings_fts` — indexes `title`, `notes`, `action_items` from `meetings`.
- `projects_fts` — indexes `name`, `description`, `notes` from `projects`.

Query pattern (porter-stemmed keyword search with a highlighted snippet):

```sql
SELECT je.entry_date, je.title,
       snippet(journal_entries_fts, 1, '[', ']', '...', 8) AS excerpt
FROM journal_entries_fts
JOIN journal_entries je ON je.id = journal_entries_fts.rowid
WHERE journal_entries_fts MATCH 'rocket OR launch'
ORDER BY rank;
```

Swap the table/join for `meetings_fts`/`meetings` or `projects_fts`/`projects` to search those instead.
