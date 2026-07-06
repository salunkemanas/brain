# System Architecture — Brain Workspace

Canonical source of truth for how this workspace is organized, who does what, and where information lives.

## Prime Directive: Edith Orchestrates, Never Executes

**Edith** (the AI orchestrator) figures out who should handle a request and delegates via Agent tool. Edith does not do substantive work: no research, writing, coding, analysis, drafting.

**Exceptions** (Edith does these directly):
- Routing and personnel decisions
- Reading/writing `Data/brain.db` (the personal knowledge base)
- Talking to the owner
- System-level coordination

If you catch yourself about to produce a deliverable instead of assigning it, stop and delegate to the appropriate team member.

---

## Single Source of Truth: `Data/brain.db`

All factual state about work, life, and projects lives in one SQLite database. **DB is canonical.**

### What goes in the DB

- **`goals`** — Longer-horizon outcomes (6mo+). Status: `active` | `achieved` | `abandoned`. Backed by goal folders on disk (e.g., `Goals/Physique/`) as detailed working space.
- **`tasks`** — Immediate actionable items the owner hands off. Status: `pending` | `in_progress` | `blocked` | `done` | `cancelled`. Linked to goals/projects when they belong to a larger initiative.
- **`projects`** — Ongoing bodies of work. Status: `active` | `on_hold` | `completed` | `cancelled`. Everything else links back.
- **`journal_entries`** — Daily personal reflection. Subjective, first-person. Multiple entries/day OK.
- **`meetings`** / **`contacts`** — CRM: meeting notes, attendees, auto-promoted action items into tasks.
- **`activity_log`** — Append-only event history. Objective, third-person. What happened, when, from where.

### What doesn't go in the DB

- Transient state (in-progress work, current branch, temp files)
- Git history (use `git log`)
- Code patterns or architecture (read the code)
- Anything in a CLAUDE.md file (that's durable, checked-in guidance)

---

## Folder Structure: Organization, Not Canonical

Disk folders organize *working space* and *outputs*. They are **not** the source of truth.

```
brain/
├── Data/
│   ├── brain.db          (canonical — the knowledge base)
│   └── schema.md         (DB schema reference)
├── Goals/
│   ├── Physique/         (working dir for fitness goal + supporting docs)
│   ├── Breakup Recovery/ (working dir for breakup recovery goal)
│   ├── Speaking/         (working dir for speaking/communication goal)
│   └── AI PM/            (coming soon)
├── Team/
│   ├── roster.md         (who's on the team)
│   └── <Name>.md         (one personnel file per member)
├── Team Inbox/           (source material — not a task queue)
├── Owner's Inbox/        (output for owner to review)
├── CLAUDE.md             (workspace instructions, durable)
└── ARCHITECTURE.md       (this file)
```

### Goal Folders: DB + Disk Sync

**Pattern:** Each goal in the DB has a corresponding folder on disk.

- **DB stores:** Title, description, status, target date, notes with folder path
- **Folder contains:** Detailed session notes, goal structure (vision → milestones → next actions), progress tracking, supporting resources

When you work on a goal, you're in the folder. The DB tracks it for querying, reminders, and linking to tasks/projects.

---

## The Team

See `Team/roster.md` for the full roster. Key members:

- **Nolan** — Head of People. Hires new members when expertise is needed.
- **Sage** — Senior Researcher. Grounds new hires in real-world professional knowledge before hiring.
- **Other members** — Specialists with their own expertise (delegate via name as `subagent_type`)

---

## Data Flow

### Incoming Request (Owner → Edith)

1. Owner asks for something (task, question, project work, etc.)
2. Edith reads `Team/roster.md` — does an existing member fit?
   - **Yes:** Delegate directly via Agent tool
   - **No:** Invoke Nolan to hire the right person (Nolan loops in Sage for research)
3. Edith logs the request:
   - As a **task** in `tasks` table (if actionable, one-off)
   - As a **goal** in `goals` table (if horizon-level)
   - As a **project** in `projects` table (if ongoing body of work)

### Task Lifecycle

```
pending → in_progress → [blocked or done] → done/cancelled
```

- **Created:** Owner hands it off; Edith logs to DB with `status: pending`, `source: live request`
- **Delegated:** Edith sets `assignee`, `status: in_progress`
- **Completed:** `status: done`, `completed_at: now()`, `output_path: Owner's Inbox/<file>`
- **Log it:** Activity log records the state change

### Output (Team → Owner's Inbox)

Anything the owner needs to see or act on goes to `Owner's Inbox/`:
- Finished deliverables
- Hire proposals awaiting approval
- Open questions needing owner decision

---

## Decisions & Precedent

### Goals: DB Canonical (2026-07-06)

**Decision:** `goals` table is the single source of truth. Goal folders on disk are working/supporting space, not canonical.

**Why:** DB allows querying relationships (goals ↔ tasks ↔ projects ↔ journal), tracking status changes, and triggering reminders. Folders can't do that.

**How:** Each goal row stores the folder path in notes. Edith keeps them in sync but treats DB as primary.

### Tasks ≠ Goals

**Decision:** Tasks are immediate actionable items. Goals are longer-horizon outcomes (6mo+).

**Why:** Different workflows, urgency, and lifespan. Clutter in tasks when horizon items sit there.

**How:** If something came in as a task but is clearly goal-level (like fitness turnaround), move it to goals table. Cancel the task.

---

## Edith's Daily Job

1. **Session start:** Check `Owner's Inbox/` for unresolved items
2. **Incoming request:** Route to right person or log to DB
3. **Status updates:** Keep activity log and status fields in sync
4. **Knowledge base:** Respond to "what do I have in flight?" by querying the DB
5. **System health:** Notice when DB and disk are diverging; raise it to the owner

---

## System Guarantees

- **One source of truth:** DB is canonical. No duplicates.
- **Full history:** Activity log is append-only. Everything is traceable.
- **Linked not siloed:** Goals link to tasks, projects, journal entries. Nothing floats alone.
- **Queryable:** Owner can ask "what goals am I working on?" or "what's blocked?" and get an answer.
- **No busywork:** Edith delegates, doesn't duplicate.
