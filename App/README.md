# Brain — knowledge-base browser

A local, **read-only** interface over the owner's knowledge base (`Data/brain.db`).
This is **Increment 1**: the app foundation plus one proven view — the **Home / Today
dashboard**.

## Run

Requires only **Python 3** (already on macOS — no install, no dependencies, no build step).

```bash
cd App
python3 server.py
```

Then open **http://127.0.0.1:8765** in your browser.
Press **⌘K** for the command palette. Stop the server with **Ctrl-C**.

## What's here (Increment 1)

- **Home / Today dashboard** — a glanceable read of what's in flight:
  - At-a-glance stat tiles (open tasks, active projects, journal entries, meetings).
  - **In flight**: open tasks ordered by priority then status, with status/priority
    chips, assignee avatar, and project (when linked).
  - **Upcoming meetings** (with attendees) and **Recent journal** (mood + tags).
  - Every empty section has an intentional empty state, so sparse data feels
    designed, not broken.
- **Activity feed** — a read-only, reverse-chronological timeline of workspace
  events, read from the `activity_log` table:
  - Each row is a **frozen sentence** templated from the structured columns
    (`{actor} {verb} {object_type} "{object_label}" · {relative time}`), so old
    lines still read correctly after renames or deletes.
  - **Grouped by day** with sticky Today / Yesterday / weekday dividers; a
    per-actor colored avatar on a timeline rail, per-object-type icons for
    pre-attentive scanning, and relative time on the row with the absolute
    UTC ISO timestamp in a hover tooltip.
  - **Diff pills** render the `changes` JSON (`status: In Progress → Done`) only
    when present; **burst-collapse** folds consecutive same-actor, same-second,
    same-action events into one expandable row ("Edith created 3 tasks").
  - **Server-side filters** — object type, actor, source, and a date range —
    plus keyset "load older" pagination. Two distinct empty states: first-run
    ("No activity yet…") vs. filtered-empty ("No Task activity in this range…").
  - Strictly separate from the Journal: the feed shows objective **events**,
    never mood or first-person reflection.
- **Design system first**: a 12-step Radix-mold color scale mapped to semantic
  tokens, 8pt grid, system font stack (native-Mac feel), automatic light/dark
  (themed at the token layer — dark raises surfaces lighter, not inverted).
- **Keyboard**: ⌘K palette for navigation, full focus-visible rings, `prefers-reduced-motion` honored.
- **Journal** — an always-on composer (mood picker, tags, optional project
  link) plus two views over one dataset:
  - **River** — the default, month-grouped timeline. Content is the headline
    when there's no title (most real entries have none); a mood-colored dot
    sits on the same rail geometry the Activity feed uses for actor avatars.
    Toolbar filters by mood and a quick text/tag match; entries tagged to a
    project surface a clickable cross-nav chip.
  - **Year in Pixels** — a full-year mood calendar (Daylio's "Year in
    Pixels", digitized from the analog bullet-journal original), 5 explicit
    mood hues on the same "invisible until real signal" rule as the fitness
    heatmap. Click a day to see what's logged.
  - Ships from the research in `Owner's Inbox/Journal-Page-Design-Options.html`
    — see that doc for the fuller set of concepts considered and what's
    deliberately deferred (Cards/Ledger density options, "On This Day"
    resurfacing) until there's more real history to justify them.

## Architecture

- **`server.py`** — Python stdlib `http.server` + `sqlite3`. Opens the DB
  **read-only** (`file:…?mode=ro`) on a **fresh connection per request**, so the UI
  always reflects the latest on-disk state even while Edith writes to it (the
  frontend also re-queries on window focus). The DB is never modified.
- **`web/`** — a static SPA shell: `index.html`, design tokens in `styles.css`,
  an inline Lucide-geometry icon set in `icons.js`, and view logic in `app.js`.
  No framework, no bundler.

**Why this stack:** Node/Bun aren't installed on this machine, so the usual
better-sqlite3 path would mean making the owner install a runtime first. Python 3
ships with macOS and includes `sqlite3`, so this is the lightest thing that reaches
a polished, keyboard-friendly UI with zero setup. If we later want a distributable
`.app`, the same frontend ports to Tauri with the query layer moved into Rust.

## Where Increment 2 plugs in

The app is a small registry, extended in two symmetric places — no rewrite:

1. **Backend** — add a query function in `server.py` and register it in the
   `ROUTES` map (e.g. `"/api/tasks"`, `"/api/journal"`, `"/api/search"`).
   FTS5 search targets the existing `*_fts` tables with `MATCH` + `bm25()` +
   `snippet()`/`highlight()` — see the marked placeholders in `ROUTES`.
   The Activity feed's `"/api/activity"` route reads the append-only
   `activity_log` table (columns `occurred_at`, `actor`, `action`,
   `object_type`, `object_id`, `object_label`, `source`, `summary`, `changes`,
   `metadata` — full docs in `Data/schema.md`). It is `ORDER BY occurred_at DESC`,
   server-side filtered on `object_type` / `actor` / `source` / date range, and
   **keyset-paginated** on `(occurred_at, id)` — never `SELECT *` the whole log.
   Distinct filter values ride along as `facets` on the first page only.
2. **Frontend** — flip a nav item's `ready` flag in `app.js`'s `NAV` array and add
   a matching object to `VIEWS` with a `render()` method. It inherits the sidebar,
   the ⌘K palette, and all design tokens automatically.

**Recommended next increment:** **Projects**, **Meetings**, and **Contacts**
browsers — the three remaining "Soon" nav items — reusing the same view-registry
pattern (Tasks, Activity, Goals, and Journal are all live). Meetings/Contacts
in particular want the same cross-navigation principle Journal just shipped
(a contact's page should list the meetings it appears in, and vice versa).
