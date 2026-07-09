#!/usr/bin/env python3
"""
Brain — a local browser + light editor for the owner's knowledge base (Data/brain.db).

Stack: Python stdlib only (http.server + sqlite3). No dependencies, no build step.
Reads open the DB READ-ONLY via a `file:...?mode=ro` URI, per-request, so the UI
always reflects the latest on-disk state even while another process (Edith) writes.
Writes (currently: task create/update/delete, journal entry create, and
goal-folder doc edits, from the UI) go through a small, explicit set of
endpoints below — never ad-hoc SQL from the frontend — each one validated,
and each one appended to `activity_log`
as `actor='owner'` so the app's own edits show up in the same timeline as
Edith's.

Run:  python3 server.py   ->   http://127.0.0.1:8765

Architecture / extension points:
  - ROUTES maps a GET path to a handler that returns a JSON-able dict.
    Adding a new view (Journal, Projects, Meetings/CRM) is: add a query function
    + register it in ROUTES, then build the view in web/.
  - WRITE_ROUTES maps (METHOD, path) to a handler that takes (conn, params, body)
    against a real read-write connection and returns a JSON-able dict, or raises
    ApiError(code, message) for a clean 4xx instead of a raw 500.
  - The frontend (web/) is a static SPA shell; new nav destinations plug into
    the same router + design tokens without touching this file's core.
"""

import json
import os
import re
import sqlite3
from datetime import date, datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

HOST = "127.0.0.1"
PORT = 8765

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
WEB_DIR = os.path.join(BASE_DIR, "web")
ROOT_DIR = os.path.abspath(os.path.join(BASE_DIR, ".."))  # workspace root; goal folders live under it
DB_PATH = os.path.abspath(os.path.join(BASE_DIR, "..", "Data", "brain.db"))

# Ordering weights so the most urgent/active items surface first.
STATUS_ORDER = "CASE t.status WHEN 'in_progress' THEN 0 WHEN 'blocked' THEN 1 WHEN 'pending' THEN 2 ELSE 3 END"
PRIORITY_ORDER = "CASE t.priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 WHEN 'low' THEN 2 ELSE 3 END"


def connect():
    """Fresh read-only connection per GET. We don't own this DB — Edith writes it too."""
    conn = sqlite3.connect(f"file:{DB_PATH}?mode=ro", uri=True, timeout=5)
    conn.row_factory = sqlite3.Row
    return conn


def write_connect():
    """Fresh read-WRITE connection per mutating request. Foreign keys are pragma'd
    on every connection per Data/schema.md (SQLite doesn't persist the pragma).
    journal_mode=WAL is a one-time, durable, on-disk setting (it *does* persist),
    but is asserted here too — it's what lets the many concurrent read-only GET
    connections (dashboard polling, focus-refresh) coexist with this writer
    without the classic mode=ro + rollback-journal 'disk I/O error'."""
    conn = sqlite3.connect(DB_PATH, timeout=5)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA journal_mode = WAL;")
    return conn


def rows(conn, sql, params=()):
    return [dict(r) for r in conn.execute(sql, params).fetchall()]


def scalar(conn, sql, params=()):
    return conn.execute(sql, params).fetchone()[0]


class ApiError(Exception):
    """A validation/not-found error meant to reach the client as a clean 4xx,
    not a raw 500 — the write endpoints raise this instead of trusting SQLite's
    own error text (which is fine for us, but not for a UI toast)."""
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code
        self.message = message


def log_activity(conn, *, actor, action, object_type, object_id=None,
                  object_label=None, source=None, changes=None, summary=None):
    """Append one row to the activity_log. Writers only ever INSERT here —
    never edited or deleted after the fact (Data/schema.md)."""
    conn.execute("""
        INSERT INTO activity_log (occurred_at, actor, action, object_type, object_id,
                                   object_label, source, summary, changes)
        VALUES (?,?,?,?,?,?,?,?,?)""",
        (datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), actor, action, object_type,
         object_id, object_label, source, summary, json.dumps(changes) if changes else None))


# ---------------------------------------------------------------------------
# Query layer — one function per data need. Views compose these.
# ---------------------------------------------------------------------------

def q_counts(conn):
    return {
        "tasks_open": scalar(conn, "SELECT COUNT(*) FROM tasks WHERE status IN ('pending','in_progress','blocked')"),
        "tasks_in_progress": scalar(conn, "SELECT COUNT(*) FROM tasks WHERE status='in_progress'"),
        "tasks_blocked": scalar(conn, "SELECT COUNT(*) FROM tasks WHERE status='blocked'"),
        "tasks_done": scalar(conn, "SELECT COUNT(*) FROM tasks WHERE status='done'"),
        "projects_active": scalar(conn, "SELECT COUNT(*) FROM projects WHERE status='active'"),
        "goals_active": scalar(conn, "SELECT COUNT(*) FROM goals WHERE status='active'"),
        "journal_total": scalar(conn, "SELECT COUNT(*) FROM journal_entries"),
        "contacts_total": scalar(conn, "SELECT COUNT(*) FROM contacts"),
        "meetings_total": scalar(conn, "SELECT COUNT(*) FROM meetings"),
    }


TASK_COLS = """t.id, t.title, t.description, t.assignee, t.status, t.priority,
               t.source, t.notes, t.output_path, t.project_id, t.goal_id,
               t.created_at, t.updated_at, t.completed_at, p.name AS project_name"""


def q_open_tasks(conn):
    return rows(conn, f"""
        SELECT {TASK_COLS}
        FROM tasks t
        LEFT JOIN projects p ON p.id = t.project_id
        WHERE t.status IN ('pending','in_progress','blocked')
        ORDER BY {PRIORITY_ORDER}, {STATUS_ORDER}, datetime(t.created_at)
    """)


def q_all_tasks(conn):
    # Full set; the client groups/filters instantly over local reads.
    return rows(conn, f"""
        SELECT {TASK_COLS}
        FROM tasks t
        LEFT JOIN projects p ON p.id = t.project_id
        ORDER BY {STATUS_ORDER}, {PRIORITY_ORDER}, datetime(t.created_at) DESC
    """)


def q_task_options(conn):
    """Lightweight lookup lists for the task create/edit form's project + goal
    pickers — deliberately thin (id/name only), not the full /api/goals payload."""
    return {
        "projects": rows(conn, "SELECT id, name FROM projects ORDER BY name"),
        "goals": rows(conn, "SELECT id, title FROM goals ORDER BY title"),
    }


# ---------------------------------------------------------------------------
# Write layer — task create / update / delete from the UI. Single-user, single
# writer: no CRDT, no queue, just a validated SQL statement + an activity_log
# row per change. Real writes only ever happen through the functions below.
# ---------------------------------------------------------------------------
TASK_STATUSES = {"pending", "in_progress", "blocked", "done", "cancelled"}
TASK_PRIORITIES = {"low", "normal", "high"}
CLOSED_STATUSES = {"done", "cancelled"}


def _task_row(conn, tid):
    r = conn.execute(f"""SELECT {TASK_COLS} FROM tasks t
        LEFT JOIN projects p ON p.id = t.project_id WHERE t.id = ?""", (tid,)).fetchone()
    return dict(r) if r else None


def create_task(conn, body):
    title = (body.get("title") or "").strip()
    if not title:
        raise ApiError(400, "Title is required.")
    status = body.get("status") or "pending"
    if status not in TASK_STATUSES:
        raise ApiError(400, f"Invalid status: {status}")
    priority = body.get("priority") or "normal"
    if priority not in TASK_PRIORITIES:
        raise ApiError(400, f"Invalid priority: {priority}")
    try:
        cur = conn.execute("""
            INSERT INTO tasks (title, description, assignee, status, priority, source, notes,
                                project_id, goal_id, completed_at)
            VALUES (?,?,?,?,?,?,?,?,?, CASE WHEN ? IN ('done','cancelled') THEN datetime('now','localtime') ELSE NULL END)
        """, (title, (body.get("description") or None), (body.get("assignee") or None),
              status, priority, (body.get("source") or "owner (app)"), (body.get("notes") or None),
              (body.get("project_id") or None), (body.get("goal_id") or None), status))
    except sqlite3.IntegrityError as e:
        raise ApiError(400, f"Couldn’t create task: {e}")
    tid = cur.lastrowid
    log_activity(conn, actor="owner", action="task.create", object_type="task",
                  object_id=tid, object_label=title, source="app:ui")
    return _task_row(conn, tid)


# Fields the UI is allowed to edit. Everything else (id, created_at, timestamps
# the trigger owns) is off-limits from this endpoint by construction.
EDITABLE_TASK_FIELDS = ("title", "description", "assignee", "status", "priority",
                        "notes", "project_id", "goal_id", "output_path")


def patch_task(conn, tid, body):
    existing = _task_row(conn, tid)
    if existing is None:
        raise ApiError(404, "Task not found.")
    if "status" in body and body["status"] not in TASK_STATUSES:
        raise ApiError(400, f"Invalid status: {body['status']}")
    if "priority" in body and body["priority"] not in TASK_PRIORITIES:
        raise ApiError(400, f"Invalid priority: {body['priority']}")
    if "title" in body and not (body["title"] or "").strip():
        raise ApiError(400, "Title can’t be empty.")

    sets, params, changes = [], [], {}
    for f in EDITABLE_TASK_FIELDS:
        if f not in body:
            continue
        new_val = body[f]
        if isinstance(new_val, str):
            new_val = new_val.strip() or None
        old_val = existing.get(f)
        if new_val != old_val:
            changes[f] = [old_val, new_val]
        sets.append(f"{f} = ?")
        params.append(new_val)

    # Reopening a done/cancelled task clears completed_at; closing one stamps it.
    if "status" in body:
        new_status, old_status = body["status"], existing["status"]
        if new_status in CLOSED_STATUSES and old_status not in CLOSED_STATUSES:
            sets.append("completed_at = datetime('now','localtime')")
        elif new_status not in CLOSED_STATUSES and old_status in CLOSED_STATUSES:
            sets.append("completed_at = NULL")

    if not sets:
        return existing  # nothing to do — not an error, just a no-op save

    try:
        conn.execute(f"UPDATE tasks SET {', '.join(sets)} WHERE id = ?", (*params, tid))
    except sqlite3.IntegrityError as e:
        raise ApiError(400, f"Couldn’t update task: {e}")
    if changes:
        log_activity(conn, actor="owner", action="task.update", object_type="task",
                      object_id=tid, object_label=body.get("title", existing["title"]),
                      source="app:ui", changes=changes)
    return _task_row(conn, tid)


def delete_task(conn, tid):
    existing = _task_row(conn, tid)
    if existing is None:
        raise ApiError(404, "Task not found.")
    conn.execute("DELETE FROM tasks WHERE id = ?", (tid,))
    log_activity(conn, actor="owner", action="task.delete", object_type="task",
                 object_id=tid, object_label=existing["title"], source="app:ui")
    return {"deleted": tid}


# ---------------------------------------------------------------------------
# Write layer — journal. Create only for now (the app's Journal page is a
# capture + browse surface, not an editor); the schema's own CHECK constraint
# on mood is the backstop, but we validate first for a clean 4xx instead of a
# raw IntegrityError string reaching the toast.
# ---------------------------------------------------------------------------
JOURNAL_MOODS = {"great", "good", "neutral", "low", "rough"}


def _journal_row(conn, jid):
    r = conn.execute(f"""
        SELECT {JOURNAL_COLS} FROM journal_entries j
        LEFT JOIN projects p ON p.id = j.project_id WHERE j.id = ?""", (jid,)).fetchone()
    return dict(r) if r else None


def create_journal_entry(conn, body):
    content = (body.get("content") or "").strip()
    if not content:
        raise ApiError(400, "Entry can’t be empty.")
    mood = (body.get("mood") or "").strip() or None
    if mood and mood not in JOURNAL_MOODS:
        raise ApiError(400, f"Invalid mood: {mood}")
    title = (body.get("title") or "").strip() or None
    tags = (body.get("tags") or "").strip() or None
    entry_date = (body.get("entry_date") or "").strip() or None
    raw_pid = body.get("project_id")
    project_id = int(raw_pid) if raw_pid else None
    try:
        if entry_date:
            cur = conn.execute("""
                INSERT INTO journal_entries (entry_date, title, content, mood, tags, project_id)
                VALUES (?,?,?,?,?,?)
            """, (entry_date, title, content, mood, tags, project_id))
        else:
            # Omit entirely so the column's own DEFAULT (date('now','localtime')) applies.
            cur = conn.execute("""
                INSERT INTO journal_entries (title, content, mood, tags, project_id)
                VALUES (?,?,?,?,?)
            """, (title, content, mood, tags, project_id))
    except sqlite3.IntegrityError as e:
        raise ApiError(400, f"Couldn’t save entry: {e}")
    jid = cur.lastrowid
    log_activity(conn, actor="owner", action="journal_entry.create", object_type="journal_entry",
                 object_id=jid, object_label=(title or content[:60]), source="app:ui")
    return _journal_row(conn, jid)


def q_recent_journal(conn, limit=4):
    return rows(conn, """
        SELECT id, entry_date, title, content, mood, tags
        FROM journal_entries
        ORDER BY date(entry_date) DESC, datetime(created_at) DESC
        LIMIT ?
    """, (limit,))


JOURNAL_COLS = """j.id, j.entry_date, j.title, j.content, j.mood, j.tags, j.project_id,
                   j.created_at, j.updated_at, p.name AS project_name"""


def q_journal(conn):
    # Full set, like q_all_tasks — the client filters by mood/tag/text and
    # switches view (River / Year in Pixels) instantly over local reads. No
    # server-side filtering to keep: single-user, a few hundred rows at most.
    return rows(conn, f"""
        SELECT {JOURNAL_COLS}
        FROM journal_entries j
        LEFT JOIN projects p ON p.id = j.project_id
        ORDER BY date(j.entry_date) DESC, datetime(j.created_at) DESC
    """)


def q_upcoming_meetings(conn, limit=5):
    today = date.today().isoformat()
    meetings = rows(conn, """
        SELECT m.id, m.meeting_date, m.title, m.notes, m.action_items, p.name AS project_name
        FROM meetings m
        LEFT JOIN projects p ON p.id = m.project_id
        WHERE date(m.meeting_date) >= date(?)
        ORDER BY date(m.meeting_date) ASC
        LIMIT ?
    """, (today, limit))
    for m in meetings:
        m["attendees"] = rows(conn, """
            SELECT c.id, c.name, c.organization, c.role
            FROM meeting_attendees ma JOIN contacts c ON c.id = ma.contact_id
            WHERE ma.meeting_id = ? ORDER BY c.name
        """, (m["id"],))
    return meetings


# --- FTS5 search -----------------------------------------------------------
# Sentinel markers wrap matched terms inside snippet(); the client HTML-escapes
# the text, then swaps these for <mark>…</mark> so highlights can't inject markup.
MARK_A, MARK_B = "\x02", "\x03"


def _fts_query(raw):
    """Turn free user text into a safe FTS5 MATCH expression (prefix AND).
    Tokenizing ourselves means arbitrary input can never throw a syntax error."""
    tokens = re.findall(r"[A-Za-z0-9]+", raw.lower())
    if not tokens:
        return None
    return " ".join(f"{t}*" for t in tokens)


def q_search(conn, raw, per_type=6):
    match = _fts_query(raw or "")
    if not match:
        return []
    results = []
    specs = [
        # type,     fts table,             source,           id/date/title columns
        ("journal", "journal_entries_fts", "journal_entries", "je.entry_date", "je.title", "Journal entry"),
        ("meeting", "meetings_fts",        "meetings",        "m.meeting_date", "m.title", "Meeting"),
        ("project", "projects_fts",        "projects",        "NULL",           "p.name",  "Project"),
    ]
    aliases = {"journal_entries": "je", "meetings": "m", "projects": "p"}
    for kind, fts, src, date_col, title_col, fallback in specs:
        a = aliases[src]
        sql = f"""
            SELECT {a}.id AS id, {date_col} AS date, {title_col} AS title,
                   snippet({fts}, -1, ?, ?, '…', 12) AS snippet,
                   bm25({fts}) AS score
            FROM {fts} JOIN {src} {a} ON {a}.id = {fts}.rowid
            WHERE {fts} MATCH ?
            ORDER BY rank
            LIMIT ?
        """
        for r in conn.execute(sql, (MARK_A, MARK_B, match, per_type)):
            d = dict(r)
            d["type"] = kind
            d["title"] = d["title"] or fallback
            results.append(d)
    # Merge types by bm25 score (lower = better match) for a single ranked list.
    results.sort(key=lambda r: r["score"])
    return results


# --- Activity feed ---------------------------------------------------------
# Append-only event log (activity_log). Read-only, reverse-chronological,
# server-side filtered, keyset-paginated on (occurred_at, id) so the index on
# occurred_at DESC does the work and paging stays stable while the log grows.
ACTIVITY_COLS = """id, occurred_at, actor, action, object_type, object_id,
                   object_label, source, summary, changes, metadata"""

ACTIVITY_PAGE = 60


def q_activity(conn, *, object_type=None, actor=None, source=None,
               date_from=None, date_to=None, cursor=None, limit=ACTIVITY_PAGE):
    where, params = [], []
    if object_type:
        where.append("object_type = ?"); params.append(object_type)
    if actor:
        where.append("actor = ?"); params.append(actor)
    if source:
        where.append("source = ?"); params.append(source)
    if date_from:
        where.append("date(occurred_at) >= date(?)"); params.append(date_from)
    if date_to:
        where.append("date(occurred_at) <= date(?)"); params.append(date_to)
    if cursor:
        # Keyset: strictly older than the last row seen (occurred_at, then id).
        ca, ci = cursor
        where.append("(occurred_at < ? OR (occurred_at = ? AND id < ?))")
        params += [ca, ca, ci]
    clause = ("WHERE " + " AND ".join(where)) if where else ""
    # Fetch one extra row to tell whether an older page exists.
    result = rows(conn, f"""
        SELECT {ACTIVITY_COLS} FROM activity_log
        {clause}
        ORDER BY occurred_at DESC, id DESC
        LIMIT ?
    """, params + [limit + 1])
    has_more = len(result) > limit
    result = result[:limit]
    next_cursor = None
    if has_more and result:
        last = result[-1]
        next_cursor = f"{last['occurred_at']},{last['id']}"
    return result, next_cursor


def q_activity_facets(conn):
    """Distinct filter values across the WHOLE log (unfiltered), so the filter
    controls always offer every real option regardless of the active filter."""
    col = lambda c, extra="": [r[c] for r in rows(
        conn, f"SELECT DISTINCT {c} AS {c} FROM activity_log {extra} ORDER BY {c}")]
    return {
        "actors": col("actor"),
        "object_types": col("object_type"),
        "sources": col("source", "WHERE source IS NOT NULL AND source <> ''"),
        "total": scalar(conn, "SELECT COUNT(*) FROM activity_log"),
    }


def q_record(conn, kind, rid):
    """Full single record for the read-only detail peek."""
    if kind == "task":
        r = conn.execute(f"""SELECT {TASK_COLS} FROM tasks t
            LEFT JOIN projects p ON p.id = t.project_id WHERE t.id = ?""", (rid,)).fetchone()
        return dict(r) if r else None
    if kind == "journal":
        r = conn.execute("SELECT * FROM journal_entries WHERE id = ?", (rid,)).fetchone()
        return dict(r) if r else None
    if kind == "project":
        r = conn.execute("SELECT * FROM projects WHERE id = ?", (rid,)).fetchone()
        return dict(r) if r else None
    if kind == "meeting":
        r = conn.execute("""SELECT m.*, p.name AS project_name FROM meetings m
            LEFT JOIN projects p ON p.id = m.project_id WHERE m.id = ?""", (rid,)).fetchone()
        if not r:
            return None
        m = dict(r)
        m["attendees"] = rows(conn, """SELECT c.id, c.name, c.organization, c.role
            FROM meeting_attendees ma JOIN contacts c ON c.id = ma.contact_id
            WHERE ma.meeting_id = ? ORDER BY c.name""", (rid,))
        return m
    return None


# --- Goals -----------------------------------------------------------------
# Adaptive, typed progress. A goal declares `progress_type`; the API returns the
# instrument that fits (milestone chain / metric gauges / practice ratings /
# narrative reflections). Narrative is deliberately number-free — reflections only.

def goal_progress(conn, goal):
    """The type-matched progress payload the card + detail header render from."""
    gid = goal["id"]
    ptype = goal.get("progress_type") or "milestone"
    prog = {"type": ptype}

    # Linked tasks apply to every type; the milestone widget leans on them most.
    t = conn.execute("""
        SELECT COUNT(*) AS total,
               SUM(CASE WHEN status IN ('pending','in_progress','blocked') THEN 1 ELSE 0 END) AS open,
               SUM(CASE WHEN status='done' THEN 1 ELSE 0 END) AS done
        FROM tasks WHERE goal_id=?""", (gid,)).fetchone()
    prog["tasks"] = {"total": t["total"] or 0, "open": t["open"] or 0, "done": t["done"] or 0}

    # Habit/streak rows ride alongside any progress_type (most naturally metric
    # goals today, but not exclusive to them) — fetched unconditionally, like tasks.
    prog["habits"] = rows(conn, """
        SELECT id, label, frequency_target, frequency_period, streak_count, last_logged_date
        FROM goal_habits WHERE goal_id=? ORDER BY id""", (gid,))

    if ptype == "milestone":
        prog["milestones"] = rows(conn, """
            SELECT id, title, status, sort_order, target_date, done_at
            FROM goal_milestones WHERE goal_id=? ORDER BY sort_order, id""", (gid,))
    elif ptype == "metric":
        prog["metrics"] = rows(conn, """
            SELECT id, label, unit, start_value, target_value, current_value, direction
            FROM goal_metrics WHERE goal_id=? ORDER BY id""", (gid,))
    elif ptype == "practice":
        # Quantitative: self-rating trend (only check-ins that carry a rating).
        prog["checkins"] = rows(conn, """
            SELECT checkin_date, rating, note FROM goal_checkins
            WHERE goal_id=? AND rating IS NOT NULL
            ORDER BY date(checkin_date), id""", (gid,))
    elif ptype == "narrative":
        # Purely qualitative — dated reflections only. No rating, no mood, no counts surfaced.
        prog["reflections"] = rows(conn, """
            SELECT checkin_date, note FROM goal_checkins
            WHERE goal_id=? AND note IS NOT NULL AND trim(note)<>''
            ORDER BY date(checkin_date) DESC, id DESC""", (gid,))
    return prog


def q_goal_daily_logs(conn, goal_id):
    """Full behavioral-log history for one goal (heatmap + last-7-days list both
    derive from this). Rows are few and cheap (8 small columns, one per day) —
    no windowing/pagination needed at single-goal, single-user scale."""
    return rows(conn, """
        SELECT log_date, gym, ran, distance_km, ate_clean, rest_day, note
        FROM goal_daily_logs WHERE goal_id=? ORDER BY date(log_date)""", (goal_id,))


def q_daily_log_goals(conn):
    """Goals eligible for the daily-log heatmap + mini-strip on Home. Generalized
    at the schema level — any active `metric`-type goal qualifies (that's the
    progress_type this behavioral log extends), not hardcoded to one goal id.
    Today that's exactly one goal; tomorrow it's whichever metric goals exist."""
    goals = rows(conn, """
        SELECT g.id, g.title, g.progress_type, g.status
        FROM goals g WHERE g.progress_type='metric' AND g.status='active'
        ORDER BY datetime(g.created_at)""")
    for g in goals:
        g["progress"] = goal_progress(conn, g)
        g["daily_logs"] = q_goal_daily_logs(conn, g["id"])
    return goals


def _doc_title(full, name):
    """A human title for one markdown file: first ATX heading, else the filename stem."""
    title = os.path.splitext(name)[0].replace("_", " ").replace("-", " ")
    try:
        with open(full, encoding="utf-8") as f:
            for line in f:
                s = line.strip()
                if s.startswith("#"):
                    title = s.lstrip("#").strip() or title
                    break
                if s:
                    break
    except OSError:
        pass
    return title


def _walk_goal_docs(folder, rel_prefix="", depth=0, max_depth=8):
    """Recursively collect the markdown doc tree under `folder` (already resolved
    + confirmed inside ROOT_DIR by the caller). Returns a list of nodes:
      {"type": "file", "file": <path relative to the goal folder, "/"-joined>, "title": ...}
      {"type": "folder", "name": ..., "path": <same>, "children": [...]}
    Nested subfolders are walked to arbitrary real depth (capped at max_depth as
    a sanity guard) — this is what makes a folder like "Prep Materials" and its
    own nested subfolders show up, not just the goal's top-level files. Every
    real subfolder is surfaced regardless of whether it (yet) contains any
    `.md` file — a folder created moments ago on disk, still empty, should
    still show up rather than waiting for content before it's visible.
    Hidden entries (dotfiles, .DS_Store, ...) are skipped, and symlinked
    directories aren't followed (loop/escape safety) — everything else, `.md`
    files are surfaced as leaves and non-.md files are otherwise ignored, same
    as the original top-level-only behavior."""
    if depth > max_depth:
        return []
    try:
        names = sorted(os.listdir(folder), key=str.lower)
    except OSError:
        return []
    files, subfolders = [], []
    for name in names:
        if name.startswith("."):
            continue
        full = os.path.join(folder, name)
        rel = f"{rel_prefix}{name}"
        if os.path.isdir(full):
            if os.path.islink(full):
                continue
            children = _walk_goal_docs(full, rel + "/", depth + 1, max_depth)
            # Surface every real subfolder, even one with no .md docs yet (or
            # none at all) — a folder the owner just created on disk should be
            # visible immediately, not hidden until it happens to contain a
            # markdown file. The frontend renders an empty-state row for one
            # with no children instead of pruning it here.
            subfolders.append({"type": "folder", "name": name, "path": rel, "children": children})
        elif name.lower().endswith(".md") and os.path.isfile(full):
            files.append({"type": "file", "file": rel, "title": _doc_title(full, name)})
    # README first at every level — it's that folder's front page — then the
    # rest of the files alphabetically, then subfolders alphabetically.
    files.sort(key=lambda d: (0 if d["file"].rsplit("/", 1)[-1].lower().startswith("readme") else 1,
                               d["file"].lower()))
    subfolders.sort(key=lambda d: d["name"].lower())
    return files + subfolders


def list_goal_docs(folder_path):
    """Full markdown doc tree inside a goal's on-disk folder (files AND nested
    subfolders, arbitrarily deep), resolved strictly under ROOT_DIR."""
    if not folder_path:
        return []
    folder = os.path.realpath(os.path.join(ROOT_DIR, folder_path))
    if folder != ROOT_DIR and not folder.startswith(ROOT_DIR + os.sep):
        return []
    if not os.path.isdir(folder):
        return []
    return _walk_goal_docs(folder)


def q_goals(conn):
    goals = rows(conn, """
        SELECT g.id, g.title, g.description, g.status, g.target_date,
               g.project_id, g.notes, g.progress_type, g.folder_path,
               p.name AS project_name
        FROM goals g LEFT JOIN projects p ON p.id = g.project_id
        ORDER BY CASE g.status WHEN 'active' THEN 0 WHEN 'achieved' THEN 1 ELSE 2 END,
                 datetime(g.created_at)""")
    for g in goals:
        g["progress"] = goal_progress(conn, g)
        # Rides alongside `progress` for the Goals-grid card's mini heatmap strip —
        # same eligibility rule as everywhere else this behavioral log surfaces
        # (any `metric`-type goal), not fetched for the other three types.
        if g["progress_type"] == "metric":
            g["daily_logs"] = q_goal_daily_logs(conn, g["id"])
    return goals


def goal_detail(conn, gid):
    r = conn.execute("""
        SELECT g.*, p.name AS project_name, p.status AS project_status,
               p.description AS project_description
        FROM goals g LEFT JOIN projects p ON p.id = g.project_id
        WHERE g.id=?""", (gid,)).fetchone()
    if not r:
        return None
    g = dict(r)
    g["progress"] = goal_progress(conn, g)
    # Rides alongside every progress_type like habits/tasks do — the frontend
    # decides eligibility for the heatmap + activity-list surface (today: any
    # `metric`-type goal), not this query.
    g["daily_logs"] = q_goal_daily_logs(conn, gid)
    g["tasks"] = rows(conn, f"""
        SELECT {TASK_COLS} FROM tasks t
        LEFT JOIN projects p ON p.id = t.project_id
        WHERE t.goal_id=?
        ORDER BY {STATUS_ORDER}, {PRIORITY_ORDER}, datetime(t.created_at)""", (gid,))
    g["docs"] = list_goal_docs(g.get("folder_path"))
    return g


def read_goal_doc(conn, gid, file):
    """Return the raw markdown of one file inside the goal's folder.
    Path-traversal guard: reject absolute paths and any '..'; the resolved real
    path must sit inside the goal's own folder and be a .md file."""
    row = conn.execute("SELECT folder_path FROM goals WHERE id=?", (gid,)).fetchone()
    if not row or not row[0]:
        return {"error": "not found"}
    if not file or file.startswith("/") or file.startswith("\\") or ".." in file.replace("\\", "/").split("/"):
        return {"error": "forbidden"}
    folder = os.path.realpath(os.path.join(ROOT_DIR, row[0]))
    if folder != ROOT_DIR and not folder.startswith(ROOT_DIR + os.sep):
        return {"error": "forbidden"}
    full = os.path.realpath(os.path.join(folder, file))
    inside = full == folder or full.startswith(folder + os.sep)
    if not inside or not full.lower().endswith(".md") or not os.path.isfile(full):
        return {"error": "forbidden"}
    try:
        with open(full, encoding="utf-8") as f:
            return {"file": file, "markdown": f.read()}
    except OSError as e:
        return {"error": str(e)}


def _resolve_goal_doc_path(conn, gid, file):
    """Shared traversal-guard used by both read and write paths: resolve `file`
    against the goal's own folder and confirm it's a real .md path that can't
    escape ROOT_DIR. Raises ApiError(...) instead of returning an {"error"}
    dict — the write path needs a clean 4xx, not a 200 with an error body."""
    row = conn.execute("SELECT folder_path FROM goals WHERE id=?", (gid,)).fetchone()
    if not row or not row[0]:
        raise ApiError(404, "Goal not found or has no folder.")
    if not file or file.startswith("/") or file.startswith("\\") or ".." in file.replace("\\", "/").split("/"):
        raise ApiError(400, "Invalid file name.")
    folder = os.path.realpath(os.path.join(ROOT_DIR, row[0]))
    if folder != ROOT_DIR and not folder.startswith(ROOT_DIR + os.sep):
        raise ApiError(400, "Goal folder is outside the workspace.")
    full = os.path.realpath(os.path.join(folder, file))
    inside = full == folder or full.startswith(folder + os.sep)
    if not inside or not full.lower().endswith(".md"):
        raise ApiError(400, "File must be a .md file inside the goal's folder.")
    return folder, full


def write_goal_doc(conn, gid, file, markdown):
    """Overwrite the content of an EXISTING markdown file inside a goal's folder.
    Creating brand-new files is out of scope for this endpoint — the file must
    already be one `list_goal_docs` would surface. Writes atomically (temp file
    + os.replace) so a crash mid-write can't corrupt the owner's real doc."""
    folder, full = _resolve_goal_doc_path(conn, gid, file)
    if not os.path.isfile(full):
        raise ApiError(404, "File not found.")
    if markdown is None:
        raise ApiError(400, "markdown is required (empty string is fine).")
    if not isinstance(markdown, str):
        raise ApiError(400, "markdown must be a string.")

    try:
        old_size = os.path.getsize(full)
    except OSError:
        old_size = None

    tmp_path = full + f".tmp-{os.getpid()}"
    try:
        with open(tmp_path, "w", encoding="utf-8") as f:
            f.write(markdown)
        os.replace(tmp_path, full)
    except OSError as e:
        try:
            if os.path.exists(tmp_path):
                os.remove(tmp_path)
        except OSError:
            pass
        raise ApiError(500, f"Couldn’t write file: {e}")

    new_size = len(markdown.encode("utf-8"))
    changes = {"bytes": [old_size, new_size]} if old_size is not None else None
    row = conn.execute("SELECT title FROM goals WHERE id=?", (gid,)).fetchone()
    goal_title = row[0] if row else None
    label = f"{file}" + (f" ({goal_title})" if goal_title else "")
    log_activity(conn, actor="owner", action="goal_doc.update", object_type="goal",
                 object_id=gid, object_label=label, source="app:ui", changes=changes)
    return {"file": file, "markdown": markdown}


# --- Projects (portfolio) --------------------------------------------------
# A project is the relational spine: goals/tasks/journal/meetings all carry an
# optional project_id. This reads that structured index (read-only) and joins it
# with per-project curation + narrative that live as markdown in
# Projects/<folder>/case-study.md (frontmatter + prose) — the same DB-canonical +
# folder-notes split the Goals section uses. Most projects are completed, so there
# is deliberately no progress metric: the gallery leads with outcome + story, the
# case study pulls real evidence (shipped work, collaborators, timeline) from the
# relations. Mapping is by the file's own `id:` field, so folders can be named
# anything and a rename on disk never breaks the link.

PROJECTS_DIR = os.path.join(ROOT_DIR, "Projects")
# Named cover palettes — mirrored in styles.css as .p-<name> gradient vars.
PROJECT_COVERS = ("teal", "indigo", "amber", "violet", "green", "rose")
PROJECT_COLS = ("id, name, status, description, start_date, target_date, end_date, "
                "notes, created_at, updated_at")


def _parse_frontmatter(text):
    """Split a leading ---\\n … \\n--- block into (meta, body). Tiny, forgiving,
    stdlib-only — not a full YAML parser: one `key: value` per line, first colon
    wins (so values may contain ':', '::', parens, commas). Missing/!malformed
    frontmatter just yields ({}, whole-text)."""
    if not text.startswith("---"):
        return {}, text
    end = text.find("\n---", 3)
    if end == -1:
        return {}, text
    head = text[3:end]
    body = text[end + 4:].lstrip("\n")
    meta = {}
    for line in head.split("\n"):
        s = line.strip()
        if not s or s.startswith("#") or ":" not in s:
            continue
        k, v = s.split(":", 1)
        meta[k.strip()] = v.strip()
    return meta, body


def _project_folders():
    """project_id -> {folder, meta, body}, by scanning Projects/*/case-study.md
    and reading each file's frontmatter `id`. A missing dir/file is fine."""
    out = {}
    try:
        names = os.listdir(PROJECTS_DIR)
    except OSError:
        return out
    for name in sorted(names):
        if name.startswith("."):
            continue
        cs = os.path.join(PROJECTS_DIR, name, "case-study.md")
        if not os.path.isfile(cs):
            continue
        try:
            with open(cs, encoding="utf-8") as f:
                meta, body = _parse_frontmatter(f.read())
            pid = int(meta.get("id"))
        except (OSError, TypeError, ValueError):
            continue
        out[pid] = {"folder": name, "meta": meta, "body": body}
    return out


def _split_list(v):
    return [x.strip() for x in (v or "").split(",") if x.strip()]


def _parse_people(v):
    """'Edith (orchestrator), Mira (design engineer)' -> [{name, role}]."""
    out = []
    for chunk in (v or "").split(","):
        chunk = chunk.strip()
        if not chunk:
            continue
        m = re.match(r"^(.*?)\s*\((.*)\)\s*$", chunk)
        out.append({"name": m.group(1).strip(), "role": m.group(2).strip()} if m
                   else {"name": chunk, "role": None})
    return out


def _parse_links(v):
    """'Label :: path ;; Label2 :: path2' -> [{label, path}]."""
    out = []
    for chunk in (v or "").split(";;"):
        chunk = chunk.strip()
        if not chunk:
            continue
        if "::" in chunk:
            label, path = chunk.split("::", 1)
            out.append({"label": label.strip(), "path": path.strip()})
        else:
            out.append({"label": chunk, "path": None})
    return out


def _project_year(p, meta):
    if meta.get("year"):
        return str(meta["year"]).strip()
    for d in (p.get("end_date"), p.get("target_date"), p.get("start_date"), p.get("created_at")):
        if d:
            return str(d)[:4]
    return ""


def _project_meta(fm, p):
    """The public curation payload for one project — from its case-study.md
    frontmatter when present, else honest derived defaults (no fabricated
    role/outcome; a stable cover keyed off the id so the gallery still looks
    designed even before the owner writes anything)."""
    pid = p["id"]
    meta = (fm or {}).get("meta") or {}
    cover = (meta.get("cover") or "").strip().lower()
    if cover not in PROJECT_COVERS:
        cover = PROJECT_COVERS[pid % len(PROJECT_COVERS)]
    return {
        "title": meta.get("title") or p["name"],
        "headline": meta.get("headline") or "",
        "kicker": meta.get("kicker") or "",
        "role": meta.get("role") or "",
        "timeframe": meta.get("timeframe") or "",
        "status_label": meta.get("status_label") or "",
        "stack": meta.get("stack") or "",
        "outcome": meta.get("outcome") or "",
        "tags": _split_list(meta.get("tags")),
        "cover": cover,
        "featured": str(meta.get("featured", "")).strip().lower() in ("true", "yes", "1"),
        "year": _project_year(p, meta),
        "has_case_study": bool(fm),
    }


def q_projects(conn):
    """Gallery payload — every project + its curation meta + a light task
    rollup (count only; shown as evidence, never as a progress bar)."""
    projects = rows(conn, f"SELECT {PROJECT_COLS} FROM projects ORDER BY datetime(created_at) DESC")
    folders = _project_folders()
    counts = {r["project_id"]: r for r in rows(conn, """
        SELECT project_id, COUNT(*) AS total, SUM(status='done') AS done
        FROM tasks WHERE project_id IS NOT NULL GROUP BY project_id""")}
    for p in projects:
        p["meta"] = _project_meta(folders.get(p["id"]), p)
        c = counts.get(p["id"]) or {}
        p["tasks_total"] = c.get("total") or 0
        p["tasks_done"] = c.get("done") or 0
    # Newest-first baseline (query already), then a stable pass so featured leads.
    projects.sort(key=lambda p: 0 if p["meta"]["featured"] else 1)
    return projects


def project_detail(conn, pid):
    """Case-study payload — the project, its narrative body, and evidence pulled
    from the relations: task rollup, collaborators, linked goal(s), and a
    'how it unfolded' slice of the activity log for this project's objects."""
    r = conn.execute(f"SELECT {PROJECT_COLS} FROM projects WHERE id=?", (pid,)).fetchone()
    if not r:
        return None
    p = dict(r)
    fm = _project_folders().get(pid)
    p["meta"] = _project_meta(fm, p)
    p["case_study"] = fm["body"] if fm else None

    tc = conn.execute(
        "SELECT COUNT(*) total, SUM(status='done') done FROM tasks WHERE project_id=?",
        (pid,)).fetchone()
    p["tasks_total"] = tc["total"] or 0
    p["tasks_done"] = tc["done"] or 0

    # Collaborators: curated list wins (the owner credits who built it); else the
    # honest derived set — distinct task assignees on this project.
    collab_raw = (fm or {}).get("meta", {}).get("collaborators") if fm else None
    if collab_raw:
        p["collaborators"] = _parse_people(collab_raw)
    else:
        p["collaborators"] = [{"name": x["assignee"], "role": None} for x in rows(conn,
            "SELECT DISTINCT assignee FROM tasks WHERE project_id=? AND assignee IS NOT NULL "
            "ORDER BY assignee", (pid,))]

    p["links"] = _parse_links((fm or {}).get("meta", {}).get("links")) if fm else []

    goals = rows(conn, "SELECT id, title, progress_type FROM goals WHERE project_id=?", (pid,))
    for g in goals:
        mc = conn.execute(
            "SELECT COUNT(*) total, SUM(status='done') done FROM goal_milestones WHERE goal_id=?",
            (g["id"],)).fetchone()
        g["milestones_total"] = mc["total"] or 0
        g["milestones_done"] = mc["done"] or 0
    p["goals"] = goals

    # Timeline: this project's own events + events for its linked tasks, newest first.
    task_ids = [x["id"] for x in rows(conn, "SELECT id FROM tasks WHERE project_id=?", (pid,))]
    events = rows(conn, """SELECT occurred_at, actor, action, object_type, object_label
        FROM activity_log WHERE object_type='project' AND object_id=?""", (pid,))
    if task_ids:
        ph = ",".join("?" * len(task_ids))
        events += rows(conn, f"""SELECT occurred_at, actor, action, object_type, object_label
            FROM activity_log WHERE object_type='task' AND object_id IN ({ph})""", task_ids)
    events.sort(key=lambda e: e["occurred_at"] or "", reverse=True)
    p["timeline"] = events[:8]
    return p


# --- View endpoints (each takes (conn, params)) ----------------------------

def dashboard(conn, params):
    return {
        "today": date.today().isoformat(),
        "counts": q_counts(conn),
        "open_tasks": q_open_tasks(conn),
        "recent_journal": q_recent_journal(conn),
        "upcoming_meetings": q_upcoming_meetings(conn),
        "daily_log_goals": q_daily_log_goals(conn),
    }


def tasks_view(conn, params):
    return {"tasks": q_all_tasks(conn)}


def journal_view(conn, params):
    return {"entries": q_journal(conn)}


def task_options_view(conn, params):
    return q_task_options(conn)


def search_view(conn, params):
    q = (params.get("q") or [""])[0]
    return {"query": q, "results": q_search(conn, q)}


def activity_view(conn, params):
    g = lambda k: (params.get(k) or [None])[0] or None
    cursor = None
    raw = g("cursor")
    if raw and "," in raw:
        ca, ci = raw.rsplit(",", 1)
        try:
            cursor = (ca, int(ci))
        except ValueError:
            cursor = None
    items, next_cursor = q_activity(
        conn, object_type=g("object_type"), actor=g("actor"), source=g("source"),
        date_from=g("from"), date_to=g("to"), cursor=cursor)
    out = {"items": items, "next_cursor": next_cursor}
    # Facets ride along only on the first page (no cursor) — they don't change.
    if not raw:
        out["facets"] = q_activity_facets(conn)
    return out


def projects_view(conn, params):
    return {"projects": q_projects(conn)}


def project_view(conn, params):
    try:
        pid = int((params.get("id") or ["0"])[0])
    except ValueError:
        pid = 0
    p = project_detail(conn, pid)
    if p is None:
        return {"error": "not found"}
    return {"project": p}


def goals_view(conn, params):
    return {"goals": q_goals(conn)}


def goal_view(conn, params):
    try:
        gid = int((params.get("id") or ["0"])[0])
    except ValueError:
        gid = 0
    g = goal_detail(conn, gid)
    if g is None:
        return {"error": "not found"}
    return {"goal": g}


def goal_doc_view(conn, params):
    try:
        gid = int((params.get("id") or ["0"])[0])
    except ValueError:
        gid = 0
    file = (params.get("file") or [""])[0]
    return read_goal_doc(conn, gid, file)


def record_view(conn, params):
    kind = (params.get("type") or [""])[0]
    try:
        rid = int((params.get("id") or ["0"])[0])
    except ValueError:
        rid = 0
    rec = q_record(conn, kind, rid)
    if rec is None:
        return {"error": "not found"}
    return {"type": kind, "record": rec}


# ROUTES: path -> view(conn, params). Future views register here.
ROUTES = {
    "/api/dashboard":     dashboard,
    "/api/tasks":         tasks_view,
    "/api/task_options":  task_options_view,  # project/goal id+name lists for the task form
    "/api/projects":      projects_view,  # portfolio gallery — projects + curation meta + task rollup
    "/api/project":       project_view,   # one project as a case study: narrative + derived evidence
    "/api/journal":       journal_view,  # full entry set — client filters/groups locally
    "/api/goals":         goals_view,    # adaptive typed progress per goal
    "/api/goal":          goal_view,     # one goal + milestones/checkins/tasks/project/docs
    "/api/goal/doc":      goal_doc_view, # markdown from the goal's folder (traversal-guarded)
    "/api/search":        search_view,   # FTS5: bm25() ranking + snippet() highlights
    "/api/activity":      activity_view, # append-only event log, keyset-paginated
    "/api/record":        record_view,
}

# WRITE_ROUTES: (METHOD, path) -> handler(conn, params, body) against a real
# read-write connection. Handlers raise ApiError for clean 4xx responses.
WRITE_ROUTES = {
    ("POST",   "/api/tasks"): lambda conn, params, body: create_task(conn, body),
    ("PATCH",  "/api/tasks"): lambda conn, params, body: patch_task(conn, _id_param(params), body),
    ("DELETE", "/api/tasks"): lambda conn, params, body: delete_task(conn, _id_param(params)),
    ("POST",   "/api/journal"): lambda conn, params, body: create_journal_entry(conn, body),
    ("PUT",    "/api/goal/doc"): lambda conn, params, body: write_goal_doc(
        conn, _id_param(params), (params.get("file") or [""])[0], body.get("markdown")),
}


def _id_param(params):
    raw = (params.get("id") or [None])[0]
    try:
        return int(raw)
    except (TypeError, ValueError):
        raise ApiError(400, "Missing or invalid ?id=")


# ---------------------------------------------------------------------------
# HTTP layer
# ---------------------------------------------------------------------------

MIME = {".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
        ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml",
        ".json": "application/json; charset=utf-8", ".png": "image/png",
        ".ico": "image/x-icon"}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass  # quiet

    def _send(self, code, body, ctype):
        if isinstance(body, str):
            body = body.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _json(self, obj, code=200):
        self._send(code, json.dumps(obj, ensure_ascii=False), MIME[".json"])

    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path

        if path in ROUTES:
            params = parse_qs(parsed.query)
            try:
                with connect() as conn:
                    self._json(ROUTES[path](conn, params))
            except Exception as e:  # never 500 silently — surface it to the UI
                self._json({"error": str(e)}, 500)
            return

        if path.startswith("/api/"):
            self._json({"error": "not found"}, 404)
            return

        self._serve_static(path)

    def _read_json_body(self):
        length = int(self.headers.get("Content-Length") or 0)
        if length == 0:
            return {}
        raw = self.rfile.read(length)
        try:
            data = json.loads(raw.decode("utf-8")) if raw else {}
        except (json.JSONDecodeError, UnicodeDecodeError):
            raise ApiError(400, "Malformed JSON body.")
        if not isinstance(data, dict):
            raise ApiError(400, "Expected a JSON object body.")
        return data

    def _handle_write(self):
        parsed = urlparse(self.path)
        key = (self.command, parsed.path)
        if key not in WRITE_ROUTES:
            if parsed.path.startswith("/api/"):
                self._json({"error": "not found"}, 404)
            else:
                self._send(404, "Not found", "text/plain; charset=utf-8")
            return
        params = parse_qs(parsed.query)
        conn = None
        try:
            body = self._read_json_body()
            conn = write_connect()
            with conn:  # commits on success, rolls back on exception (doesn't close)
                result = WRITE_ROUTES[key](conn, params, body)
            code = 201 if self.command == "POST" else 200
            self._json(result, code)
        except ApiError as e:
            self._json({"error": e.message}, e.code)
        except sqlite3.IntegrityError as e:
            self._json({"error": f"That write would break a foreign-key link: {e}"}, 400)
        except Exception as e:  # never 500 silently — surface it to the UI
            self._json({"error": str(e)}, 500)
        finally:
            if conn is not None:
                conn.close()

    def do_POST(self):
        self._handle_write()

    def do_PATCH(self):
        self._handle_write()

    def do_PUT(self):
        self._handle_write()

    def do_DELETE(self):
        self._handle_write()

    def _serve_static(self, path):
        rel = "index.html" if path == "/" else path.lstrip("/")
        full = os.path.normpath(os.path.join(WEB_DIR, rel))
        if not full.startswith(WEB_DIR) or not os.path.isfile(full):
            self._send(404, "Not found", "text/plain; charset=utf-8")
            return
        ext = os.path.splitext(full)[1]
        with open(full, "rb") as f:
            self._send(200, f.read(), MIME.get(ext, "application/octet-stream"))


def main():
    if not os.path.isfile(DB_PATH):
        raise SystemExit(f"brain.db not found at {DB_PATH}")
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    print("  Brain — knowledge base browser")
    print(f"  Reading (read-only): {DB_PATH}")
    print(f"  Open  ->  http://{HOST}:{PORT}\n  Ctrl-C to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n  Stopped.")
        server.server_close()


if __name__ == "__main__":
    main()
