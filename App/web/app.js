/* =========================================================================
   Brain — frontend shell, Home dashboard, Tasks browser, ⌘K search, detail peek
   (Increment 2, on the Linear-tuned token layer)

   Architecture: a view registry. Each destination is { render() }. New views
   register a server route (server.py ROUTES) + a VIEWS entry + a NAV item; they
   inherit the sidebar, ⌘K palette, tokens, and shared components automatically.
   ========================================================================= */

const $ = (s, r = document) => r.querySelector(s);
const el = (tag, cls, html) => { const n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; };
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

async function api(path) {
  const r = await fetch(path, { cache: "no-store" });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
  return data;
}

// Mutating calls (POST create / PATCH update / DELETE) — the app's one write
// path into brain.db. Every call lands on a validated server endpoint that
// logs to activity_log; nothing here writes SQL of its own.
async function apiWrite(path, method, body) {
  const r = await fetch(path, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
  return data;
}

/* ---- Toast — the app's one surface for "your write failed" (writes never
   fail silently) and quiet success confirmations. Auto-dismisses. ---- */
const toast = {
  root: null,
  init() { this.root = el("div", "toast-stack"); document.body.appendChild(this.root); },
  show(msg, kind = "info") {
    const t = el("div", `toast toast-${kind}`, esc(msg));
    this.root.appendChild(t);
    requestAnimationFrame(() => t.classList.add("in"));
    setTimeout(() => {
      t.classList.remove("in");
      setTimeout(() => t.remove(), 200);
    }, 3200);
  },
};

/* ---- Navigation registry ---------------------------------------------- */
const NAV = [
  { id: "home",     label: "Today",    icon: "home",     ready: true },
  { id: "tasks",    label: "Tasks",    icon: "check",    ready: true },
  { id: "activity", label: "Activity", icon: "activity", ready: true },
  { id: "journal",  label: "Journal",  icon: "journal",  ready: false },
  { id: "projects", label: "Projects", icon: "project", ready: false },
  { id: "goals",    label: "Goals",    icon: "goal",    ready: true },
  { id: "meetings", label: "Meetings", icon: "meeting", ready: false },
  { id: "contacts", label: "Contacts", icon: "contact", ready: false },
];

let current = "home";

function renderNav() {
  const nav = $("#nav");
  nav.innerHTML = `<div class="nav-label">Workspace</div>`;
  NAV.forEach(item => {
    const b = el("button", "nav-item");
    b.innerHTML = `${icon(item.icon)}<span>${esc(item.label)}</span>` +
      (item.ready ? "" : `<span class="soon">Soon</span>`);
    if (item.id === current) b.setAttribute("aria-current", "page");
    if (!item.ready) { b.disabled = true; b.title = "Coming in a later increment"; }
    else b.onclick = () => go(item.id);
    nav.appendChild(b);
  });
}

function go(id) {
  const item = NAV.find(n => n.id === id);
  if (!item || !item.ready) return;
  current = id;
  renderNav();
  if (VIEWS[id].onNav) VIEWS[id].onNav();
  VIEWS[id].render($("#view"));
}

// After any task write (create/edit/delete not handled by an in-place
// optimistic patch), re-query the current view. Local SQLite reads are fast
// enough that this reads as instant — no separate cache-patching machinery
// needed for a single-user app.
function refreshAfterTaskWrite() {
  if (current === "tasks" || current === "home") VIEWS[current].render($("#view"));
}

/* ---- Formatting helpers ------------------------------------------------ */
function longDate(iso) {
  return new Date(iso + "T00:00:00").toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
}
function relDay(iso) {
  if (!iso) return "";
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const d = new Date(iso + "T00:00:00");
  const diff = Math.round((d - today) / 864e5);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff === -1) return "Yesterday";
  if (diff > 1 && diff < 7) return d.toLocaleDateString(undefined, { weekday: "short" });
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
const TITLE_CASE = s => String(s).replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase());

// Relative time from a full UTC ISO timestamp (feed rows). Coarsens with age.
function relTime(iso) {
  const then = new Date(iso), now = new Date();
  const s = Math.round((now - then) / 1000);
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return m + "m ago";
  const h = Math.round(m / 60);
  if (h < 24) return h + "h ago";
  const d = Math.round(h / 24);
  if (d < 7) return d + "d ago";
  if (d < 30) return Math.round(d / 7) + "w ago";
  return then.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
// Absolute, human + the raw ISO — lives in the row's title tooltip.
function absTime(iso) {
  const d = new Date(iso);
  return d.toLocaleString(undefined, { weekday: "short", month: "long", day: "numeric",
    year: "numeric", hour: "numeric", minute: "2-digit" }) + "  ·  " + iso;
}
// Local YYYY-MM-DD key for day grouping (occurred_at is UTC; group by local day).
function localDayKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function avatar(name, cls = "") {
  const hues = [222, 265, 330, 18, 150, 190, 288];
  let h = 0; for (const c of name) h = (h + c.charCodeAt(0)) % hues.length;
  const initials = name.trim().split(/\s+/).slice(0, 2).map(w => w[0]).join("").toUpperCase();
  return `<span class="avatar ${cls}" style="background:hsl(${hues[h]} 52% 52%)">${esc(initials)}</span>`;
}

function emptyState(iconName, title, text) {
  return `<div class="empty">
    <div class="empty-ic">${icon(iconName)}</div>
    <div class="empty-title">${esc(title)}</div>
    <div class="empty-text">${esc(text)}</div>
  </div>`;
}

function pageHead({ eyebrow, title, date, right }) {
  const h = el("div", "page-head");
  h.innerHTML = `
    <div>
      <div class="eyebrow">${esc(eyebrow)}</div>
      <h1 class="page-title">${esc(title)}</h1>
      ${date ? `<div class="page-date">${esc(date)}</div>` : ""}
    </div>
    <div class="head-actions">
      ${right || ""}
      <button class="btn" id="btn-refresh">${icon("refresh")}Refresh</button>
    </div>`;
  h.querySelector("#btn-refresh").onclick = () => VIEWS[current].render($("#view"));
  return h;
}

/* ---- Shared: compact Linear-style task row ----------------------------
   A div (not a button) so a real, keyboard-accessible <button> can live
   inside it for the status toggle — a button-in-a-button is invalid HTML
   and breaks screen-reader semantics. The row itself is still a first-class
   keyboard target (role="button", Enter/Space opens the peek). */
function taskRow(t, { showStatus = true } = {}) {
  const row = el("div", "task-row");
  row.tabIndex = 0;
  row.setAttribute("role", "button");
  const paintRow = () => {
    const meta = [];
    if (t.project_name) meta.push(`<span class="chip">${icon("project")}${esc(t.project_name)}</span>`);
    if (t.assignee) meta.push(avatar(t.assignee));
    if (t.completed_at) meta.push(`<span class="task-row-date">${esc(relDay((t.completed_at || "").slice(0, 10)))}</span>`);
    row.innerHTML =
      (showStatus ? `<button class="st-toggle" aria-label="${t.status === "done" ? "Mark not done" : "Mark done"}" title="${t.status === "done" ? "Mark not done" : "Mark done"}">${statusIcon(t.status)}</button>` : "") +
      priorityIcon(t.priority) +
      `<span class="task-row-title${t.status === "done" ? " is-done" : ""}">${esc(t.title)}</span>` +
      `<span class="task-row-meta">${meta.join("")}</span>`;
    if (showStatus) {
      row.querySelector(".st-toggle").onclick = (e) => {
        e.stopPropagation();
        toggleTaskDone(t, paintRow);
      };
    }
  };
  paintRow();
  row.onclick = () => peek.openTask(t);
  row.onkeydown = (e) => {
    if (e.target !== row) return; // let the inner toggle button handle its own keys
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); peek.openTask(t); }
  };
  return row;
}

// Optimistic done/not-done toggle — the single fastest, most common task
// action. Flips the shared task object immediately, repaints just this row,
// and rolls back with a toast if the write fails (writes never fail silently).
async function toggleTaskDone(t, repaint) {
  const prevStatus = t.status, prevCompleted = t.completed_at;
  t.status = prevStatus === "done" ? "pending" : "done";
  repaint();
  try {
    const saved = await apiWrite(`/api/tasks?id=${t.id}`, "PATCH", { status: t.status });
    Object.assign(t, saved);
    repaint();
  } catch (e) {
    t.status = prevStatus; t.completed_at = prevCompleted;
    repaint();
    toast.show(e.message, "error");
  }
}

/* ======================================================================
   VIEW: Home / Today
   ====================================================================== */
const VIEWS = {
  home: {
    async render(root) {
      root.innerHTML = `<div class="skeleton" style="height:120px;border-radius:10px"></div>`;
      let d;
      try { d = await api("/api/dashboard"); }
      catch (e) {
        root.innerHTML = "";
        root.appendChild(pageHead({ eyebrow: "Today", title: "Home" }));
        root.appendChild(el("div", "card", emptyState("spark", "Couldn’t read the database", e.message)));
        return;
      }
      root.innerHTML = "";
      root.appendChild(pageHead({ eyebrow: greeting(), title: "Today", date: longDate(d.today) }));
      root.appendChild(statsRow(d.counts));
      const grid = el("div", "grid");
      grid.appendChild(tasksColumn(d.open_tasks));
      grid.appendChild(sideColumn(d.recent_journal, d.upcoming_meetings));
      root.appendChild(grid);
    },
  },

  tasks: {
    state: { group: "status", scope: "open", filter: "" },
    async render(root) {
      root.innerHTML = `<div class="skeleton" style="height:120px;border-radius:10px"></div>`;
      let data;
      try { data = await api("/api/tasks"); }
      catch (e) {
        root.innerHTML = "";
        root.appendChild(pageHead({ eyebrow: "Tasks", title: "Tasks" }));
        root.appendChild(el("div", "card", emptyState("spark", "Couldn’t read the database", e.message)));
        return;
      }
      this.all = data.tasks;
      root.innerHTML = "";
      const head = pageHead({
        eyebrow: "Workspace", title: "Tasks",
        right: `<button class="btn btn-primary" id="btn-new-task">${icon("plus")}New task</button>`,
      });
      head.querySelector("#btn-new-task").onclick = () => taskForm.open(null, {
        onSaved: (created) => { this.all.unshift(created); this.paint(); },
      });
      root.appendChild(head);
      root.appendChild(this.toolbar());
      this.body = el("div");
      root.appendChild(this.body);
      this.paint();
    },
    toolbar() {
      const bar = el("div", "toolbar");
      const seg = (label, key, opts) => {
        const wrap = el("div", "seg");
        opts.forEach(([val, txt]) => {
          const b = el("button", null, txt);
          b.setAttribute("aria-pressed", this.state[key] === val);
          b.onclick = () => { this.state[key] = val; this.paint(); this.syncToolbar(bar); };
          wrap.appendChild(b);
        });
        return wrap;
      };
      bar.appendChild(el("span", "toolbar-label", "Show"));
      bar.appendChild(seg("Scope", "scope", [["open", "Active"], ["all", "All"], ["done", "Completed"]]));
      bar.appendChild(el("span", "toolbar-label", "Group by"));
      bar.appendChild(seg("Group", "group", [["status", "Status"], ["priority", "Priority"], ["assignee", "Assignee"], ["none", "None"]]));
      const input = el("input", "filter-input");
      input.placeholder = "Filter by title…";
      input.value = this.state.filter;
      input.oninput = () => { this.state.filter = input.value; this.paint(); };
      bar.appendChild(input);
      return bar;
    },
    syncToolbar(bar) {
      bar.querySelectorAll(".seg").forEach((seg, i) => {
        const key = i === 0 ? "scope" : "group";
        [...seg.children].forEach(b => b.setAttribute("aria-pressed",
          b.textContent === segLabel(key, this.state[key])));
      });
    },
    paint() {
      const { group, scope, filter } = this.state;
      let rows = this.all;
      if (scope === "open") rows = rows.filter(t => ["pending", "in_progress", "blocked"].includes(t.status));
      else if (scope === "done") rows = rows.filter(t => ["done", "cancelled"].includes(t.status));
      const f = filter.trim().toLowerCase();
      if (f) rows = rows.filter(t => (t.title + " " + (t.description || "") + " " + (t.assignee || "")).toLowerCase().includes(f));

      this.body.innerHTML = "";
      if (!rows.length) {
        this.body.appendChild(el("div", "card", emptyState("check", "No matching tasks",
          "Nothing matches these filters. Adjust the scope or clear the filter.")));
        return;
      }
      const groups = groupTasks(rows, group);
      groups.forEach(g => {
        const section = el("div", "group");
        const head = el("div", "group-head");
        head.innerHTML = `${g.glyph || ""}<span class="group-title">${esc(g.label)}</span><span class="group-count">${g.items.length}</span>`;
        section.appendChild(head);
        const list = el("div", "group-rows");
        g.items.forEach(t => list.appendChild(taskRow(t, { showStatus: group !== "status" })));
        section.appendChild(list);
        this.body.appendChild(section);
      });
    },
  },

  /* ====================================================================
     VIEW: Activity — read-only, reverse-chronological event feed over
     activity_log. Frozen-sentence rows, day dividers, diff pills,
     burst-collapse, server-side filters + keyset "load older".
     ==================================================================== */
  activity: {
    state: { object_type: "", actor: "", source: "", from: "", to: "" },
    items: [], cursor: null, facets: null, expanded: new Set(),

    url(cursor) {
      const p = new URLSearchParams();
      for (const k of ["object_type", "actor", "source", "from", "to"]) {
        if (this.state[k]) p.set(k, this.state[k]);
      }
      if (cursor) p.set("cursor", cursor);
      const qs = p.toString();
      return "/api/activity" + (qs ? "?" + qs : "");
    },
    hasFilters() {
      return ["object_type", "actor", "source", "from", "to"].some(k => this.state[k]);
    },

    async render(root) {
      root.innerHTML = `<div class="skeleton" style="height:120px;border-radius:10px"></div>`;
      this.items = []; this.cursor = null; this.expanded = new Set();
      let data;
      try { data = await api(this.url()); }
      catch (e) {
        root.innerHTML = "";
        root.appendChild(pageHead({ eyebrow: "Workspace", title: "Activity" }));
        root.appendChild(el("div", "card", emptyState("spark", "Couldn’t read the activity log", e.message)));
        return;
      }
      if (data.facets) this.facets = data.facets;
      this.items = data.items; this.cursor = data.next_cursor;
      root.innerHTML = "";
      const total = (this.facets && this.facets.total) || 0;
      root.appendChild(pageHead({
        eyebrow: "Workspace", title: "Activity",
        date: total ? `${total} event${total === 1 ? "" : "s"} across the workspace` : "",
      }));
      root.appendChild(this.toolbar());
      this.body = el("div", "act-body");
      root.appendChild(this.body);
      this.paint();
    },

    toolbar() {
      const bar = el("div", "toolbar act-toolbar");
      const f = this.facets || { actors: [], object_types: [], sources: [] };
      const select = (key, allLabel, opts, fmt = TITLE_CASE) => {
        const wrap = el("label", "sel-wrap");
        const sel = el("select", "sel");
        sel.setAttribute("aria-label", allLabel);
        sel.appendChild(new Option(allLabel, ""));
        opts.forEach(o => sel.appendChild(new Option(fmt(o), o)));
        sel.value = this.state[key];
        if (this.state[key]) wrap.classList.add("active");
        sel.onchange = () => { this.state[key] = sel.value; this.render($("#view")); };
        wrap.appendChild(sel);
        wrap.appendChild(el("span", "sel-chev", icon("chevron", "ic")));
        return wrap;
      };
      bar.appendChild(select("object_type", "All types", f.object_types, s => TITLE_CASE(s)));
      bar.appendChild(select("actor", "All actors", f.actors, s => s));
      bar.appendChild(select("source", "All sources", f.sources, s => s));

      const dates = el("div", "date-range");
      const mkDate = key => {
        const inp = el("input", "date-input");
        inp.type = "date"; inp.value = this.state[key];
        inp.setAttribute("aria-label", key === "from" ? "From date" : "To date");
        if (this.state[key]) inp.classList.add("active");
        inp.onchange = () => { this.state[key] = inp.value; this.render($("#view")); };
        return inp;
      };
      dates.appendChild(mkDate("from"));
      dates.appendChild(el("span", "date-sep", "→"));
      dates.appendChild(mkDate("to"));
      bar.appendChild(dates);

      if (this.hasFilters()) {
        const clear = el("button", "btn clear-btn");
        clear.innerHTML = `${icon("close")}Clear`;
        clear.onclick = () => {
          this.state = { object_type: "", actor: "", source: "", from: "", to: "" };
          this.render($("#view"));
        };
        bar.appendChild(clear);
      }
      return bar;
    },

    paint() {
      this.body.innerHTML = "";
      if (!this.items.length) { this.body.appendChild(this.emptyCard()); return; }

      // 1) Burst-collapse: fold consecutive same-actor + same-second + same-action
      //    events into one entry (the #1 source of feed noise).
      const entries = [];
      for (const it of this.items) {
        const last = entries[entries.length - 1];
        if (last && last.actor === it.actor && last.occurred_at === it.occurred_at
            && last.action === it.action && !it.changes && !it.summary
            && !last.members[0].changes && !last.members[0].summary) {
          last.members.push(it);
        } else {
          entries.push({ actor: it.actor, occurred_at: it.occurred_at, action: it.action, members: [it] });
        }
      }
      // 2) Group entries by local day, newest first (source already sorted DESC).
      const days = [];
      for (const e of entries) {
        const key = localDayKey(new Date(e.occurred_at));
        let day = days[days.length - 1];
        if (!day || day.key !== key) { day = { key, entries: [] }; days.push(day); }
        day.entries.push(e);
      }
      days.forEach(day => {
        const wrap = el("div", "day");
        wrap.appendChild(dayDivider(day.key));
        const list = el("div", "act-list");
        day.entries.forEach(e => list.appendChild(
          e.members.length > 1 ? this.burstRow(e) : activityRow(e.members[0])));
        wrap.appendChild(list);
        this.body.appendChild(wrap);
      });

      if (this.cursor) {
        const more = el("button", "btn load-more");
        more.textContent = "Load older activity";
        more.onclick = async () => {
          more.disabled = true; more.textContent = "Loading…";
          try {
            const d = await api(this.url(this.cursor));
            this.items = this.items.concat(d.items);
            this.cursor = d.next_cursor;
            this.paint();
          } catch (e) { more.disabled = false; more.textContent = "Load older activity"; }
        };
        this.body.appendChild(more);
      }
    },

    burstRow(e) {
      const key = e.occurred_at + e.action;
      const open = this.expanded.has(key);
      const [obj, verb] = e.action.split(".");
      const noun = pluralize((e.members[0].object_type || obj || "").replace(/_/g, " "), e.members.length);
      const row = el("div", "act-row act-burst" + (open ? " open" : ""));
      row.innerHTML =
        `<span class="act-rail">${avatar(e.actor, "act-av")}</span>` +
        `<div class="act-main">
          <button class="act-sentence act-burst-toggle" aria-expanded="${open}">
            ${icon(OBJ_ICON[e.members[0].object_type] || "activity", "ic act-type-ic")}
            <span class="act-actor">${esc(e.actor)}</span>
            <span class="act-verb">${esc(ACT_VERB[verb] || verb)} ${e.members.length} ${esc(noun)}</span>
            ${icon("chevron", "ic act-disc")}
          </button>
          <div class="act-burst-list">${e.members.map(m =>
            `<div class="act-burst-item">${icon(OBJ_ICON[m.object_type] || "activity", "ic")}<span>${esc(m.object_label || "")}</span></div>`).join("")}</div>
        </div>
        <span class="act-time" title="${esc(absTime(e.occurred_at))}">${esc(relTime(e.occurred_at))}</span>`;
      const toggle = row.querySelector(".act-burst-toggle");
      toggle.onclick = () => {
        this.expanded.has(key) ? this.expanded.delete(key) : this.expanded.add(key);
        this.paint();
      };
      return row;
    },

    emptyCard() {
      const filtered = this.hasFilters();
      const total = (this.facets && this.facets.total) || 0;
      if (filtered || total > 0) {
        const bits = [];
        if (this.state.object_type) bits.push(TITLE_CASE(this.state.object_type));
        const scope = bits.length ? bits.join(" ") + " activity" : "activity";
        return el("div", "card", emptyState("activity", `No ${scope} in this range`,
          "Nothing matches these filters. Try a different type, actor, source, or widen the date range."));
      }
      return el("div", "card", emptyState("activity", "No activity yet",
        "As Edith and the team create, complete, and change things across the workspace, a timeline of those events will appear here — newest first."));
    },
  },
};

/* ======================================================================
   VIEW: Goals — adaptive typed progress (Model A). Each goal declares a
   progress_type; the card + detail render the instrument that fits (milestone
   chain / metric gauges / practice rating line / narrative reflections — no
   numbers). Grid ↔ two-pane rail-of-folders detail (Layout 2), browse-only.
   ====================================================================== */
const GOAL_META = {
  milestone: { label: "Pipeline",   icon: "milestone", cls: "gt-milestone" },
  metric:    { label: "Metric",     icon: "target",    cls: "gt-metric" },
  practice:  { label: "Practice",   icon: "trend",     cls: "gt-practice" },
  narrative: { label: "Narrative",  icon: "heart",     cls: "gt-narrative" },
};
// Badge text is type + a "+ Habit" modifier when the goal also carries streak
// data — generic to any progress_type, not hardcoded to a specific goal.
function goalTypeLabel(g) {
  const meta = GOAL_META[g.progress_type] || GOAL_META.milestone;
  const hasHabits = !!(g.progress && g.progress.habits && g.progress.habits.length);
  return meta.label + (hasHabits ? " + Habit" : "");
}
// The card subtitle — one honest, computed line under the title, never fabricated.
function goalSubtitle(g) {
  const p = g.progress || {};
  if (g.progress_type === "milestone") {
    const ms = p.milestones || [];
    if (!ms.length) return "";
    const done = ms.filter(m => m.status === "done").length;
    const due = g.target_date ? ` · due ${shortDate(g.target_date)}` : "";
    return `${done} of ${ms.length} milestone${ms.length === 1 ? "" : "s"}${due}`;
  }
  if (g.progress_type === "metric") {
    const mt = (p.metrics || []).filter(m => m.current_value != null);
    const hb = p.habits || [];
    if (mt.length && hb.length) return "two clocks: targets & consistency";
    if (hb.length) return "consistency, tracked as a streak";
    if (mt.length) return "targets you’re moving toward";
    return "";
  }
  if (g.progress_type === "practice") return "reps in · felt clarity over time";
  if (g.progress_type === "narrative") return "no bar · showing up + trajectory";
  return "";
}
const GOAL_STATUS = [
  { key: "active",    label: "Active" },
  { key: "achieved",  label: "Achieved" },
  { key: "abandoned", label: "Set aside" },
];

VIEWS.goals = {
  mode: "grid", detailId: null, all: null,
  onNav() { this.mode = "grid"; this.detailId = null; },

  async render(root) {
    if (this.mode === "detail" && this.detailId != null) return this.paintDetail(root, this.detailId);
    root.innerHTML = `<div class="skeleton" style="height:120px;border-radius:10px"></div>`;
    let data;
    try { data = await api("/api/goals"); }
    catch (e) {
      root.innerHTML = "";
      root.appendChild(pageHead({ eyebrow: "Workspace", title: "Goals" }));
      root.appendChild(el("div", "card", emptyState("spark", "Couldn’t read the database", e.message)));
      return;
    }
    this.all = data.goals;
    root.innerHTML = "";
    const active = this.all.filter(g => g.status === "active").length;
    root.appendChild(pageHead({
      eyebrow: "Workspace", title: "Goals",
      date: this.all.length ? `${active} active · the outcomes the work is aimed at` : "",
    }));
    if (!this.all.length) {
      root.appendChild(el("div", "card", emptyState("goal", "No goals yet",
        "Longer-horizon outcomes the owner sets will appear here, each with progress shaped to its kind.")));
      return;
    }
    GOAL_STATUS.forEach(s => {
      const items = this.all.filter(g => g.status === s.key);
      if (!items.length) return;
      const section = el("div", "group");
      const head = el("div", "group-head");
      head.innerHTML = `<span class="group-title">${esc(s.label)}</span><span class="group-count">${items.length}</span>`;
      section.appendChild(head);
      const grid = el("div", "goal-grid");
      items.forEach(g => grid.appendChild(this.card(g)));
      section.appendChild(grid);
      root.appendChild(section);
    });
  },

  card(g) {
    const meta = GOAL_META[g.progress_type] || GOAL_META.milestone;
    const card = el("button", `gcard ${meta.cls}`);
    const sub = goalSubtitle(g);
    card.innerHTML =
      `<div class="gcard-head">
         <div class="gtitle">${esc(g.title)}</div>
         <span class="gtype">${icon(meta.icon, "ic")}${esc(goalTypeLabel(g))}</span>
       </div>
       ${sub ? `<div class="gsub">${esc(sub)}</div>` : ""}
       <div class="gcard-body">${goalWidget(g, false)}</div>`;
    card.onclick = () => this.openDetail(g.id);
    return card;
  },

  openDetail(id) {
    this.mode = "detail"; this.detailId = id;
    this.section = "overview"; // every fresh open lands on the safe, always-present section
    this.paintDetail($("#view"), id);
  },
  back() {
    this.mode = "grid"; this.detailId = null;
    this.render($("#view"));
  },

  async paintDetail(root, id) {
    root.innerHTML = `<div class="skeleton" style="height:200px;border-radius:10px"></div>`;
    let g;
    try { g = (await api(`/api/goal?id=${id}`)).goal; }
    catch (e) {
      root.innerHTML = "";
      root.appendChild(this.detailHead({ title: "Goal" }));
      root.appendChild(el("div", "card", emptyState("spark", "Couldn’t load this goal", e.message)));
      return;
    }
    if (!g) {
      root.innerHTML = "";
      root.appendChild(this.detailHead({ title: "Goal" }));
      root.appendChild(el("div", "card", emptyState("goal", "Not found", "This goal no longer exists.")));
      return;
    }
    const meta = GOAL_META[g.progress_type] || GOAL_META.milestone;
    const sections = buildGoalSections(g);
    // Refreshing keeps whatever section was open; a section that disappeared
    // (e.g. the record changed) falls back to Overview rather than erroring.
    if (!this.section || !sections.some(s => s.key === this.section)) this.section = sections[0].key;

    root.innerHTML = "";
    root.appendChild(this.detailHead(g, meta));
    root.appendChild(this.paintSplit(g, meta, sections));
  },

  /* Layout 2 — two-pane "rail of folders" + content (Linear-style). The rail
     always carries Overview (so it's never empty even for a brand-new goal)
     plus every section that's either this goal's primary progress_type or
     already has real content. Clicking a rail item is a pure client-side
     repaint — the whole goal record is already in memory — so it's instant. */
  paintSplit(g, meta, sections) {
    const wrap = el("div", `goal-split ${meta.cls}`);
    const rail = el("div", "g-rail");
    rail.setAttribute("role", "tablist");
    rail.setAttribute("aria-label", "Goal sections");
    const pane = el("div", "g-pane");

    const paintPane = () => {
      const active = sections.find(s => s.key === this.section) || sections[0];
      pane.innerHTML = `<div class="g-pane-head">${icon(active.icon, "ic")}<span>${esc(active.label)}</span></div>
        <div class="g-pane-body" role="tabpanel"></div>`;
      const body = pane.querySelector(".g-pane-body");
      if (active.node) body.appendChild(active.node);
      else body.innerHTML = active.body || "";
      [...rail.children].forEach(b => {
        const sel = b.dataset.key === active.key;
        b.classList.toggle("sel", sel);
        b.setAttribute("aria-selected", String(sel));
        b.tabIndex = sel ? 0 : -1;
      });
    };

    sections.forEach(s => {
      const b = el("button", "g-rail-item");
      b.dataset.key = s.key;
      b.setAttribute("role", "tab");
      b.innerHTML = `${icon(s.icon, "ic")}<span>${esc(s.label)}</span>` +
        (s.count ? `<span class="g-rail-ct">${s.count}</span>` : "");
      b.onclick = () => { this.section = s.key; paintPane(); };
      rail.appendChild(b);
    });

    // Roving-tabindex arrow-key navigation (WAI-ARIA tablist pattern).
    rail.onkeydown = (e) => {
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
      e.preventDefault();
      const items = [...rail.children];
      const i = items.findIndex(b => b.dataset.key === this.section);
      let next;
      if (e.key === "ArrowDown") next = items[(i + 1) % items.length];
      else if (e.key === "ArrowUp") next = items[(i - 1 + items.length) % items.length];
      else if (e.key === "Home") next = items[0];
      else next = items[items.length - 1];
      this.section = next.dataset.key;
      paintPane();
      next.focus();
    };

    wrap.appendChild(rail);
    wrap.appendChild(pane);
    paintPane();
    return wrap;
  },

  detailHead(g, meta) {
    const h = el("div", "gd-head");
    const back = el("button", "gd-back");
    back.innerHTML = `${icon("chevronLeft", "ic")}<span>Goals</span>`;
    back.onclick = () => this.back();
    const chips = [];
    if (g.status) chips.push(`<span class="chip gs-${esc(g.status)}">${esc(TITLE_CASE(g.status))}</span>`);
    if (meta) chips.push(`<span class="chip">${icon(meta.icon, "ic")}${esc(goalTypeLabel(g))}</span>`);
    if (g.target_date) chips.push(`<span class="chip">${icon("clock", "ic")}${esc(longDate(g.target_date))}</span>`);
    const wrap = el("div");
    wrap.appendChild(back);
    const row = el("div", "gd-head-row");
    row.innerHTML = `<h1 class="gd-title">${esc(g.title || "Goal")}</h1>
      <button class="btn" id="gd-refresh">${icon("refresh")}Refresh</button>`;
    wrap.appendChild(row);
    if (chips.length) { const c = el("div", "gd-chips"); c.innerHTML = chips.join(""); wrap.appendChild(c); }
    h.appendChild(wrap);
    const btn = wrap.querySelector("#gd-refresh");
    if (btn && g.id != null) btn.onclick = () => this.paintDetail($("#view"), g.id);
    return h;
  },
};

/* ---- Goal widgets (shared by card + detail header) --------------------- */
function goalWidget(g, big) {
  const p = g.progress || {};
  switch (g.progress_type) {
    case "metric":    return metricWidget(p, big);
    case "practice":  return practiceWidget(p, big);
    case "narrative": return narrativeWidget(p, big);
    default:          return milestoneWidget(p, big);
  }
}

function milestoneWidget(p, big) {
  const ms = p.milestones || [];
  if (ms.length) {
    const nodes = ms.map((m, i) => {
      const state = m.status === "done" ? "done" : m.status === "doing" ? "now" : "";
      return `<div class="node ${state}"><span class="seg"></span>
        <span class="dot">${m.status === "done" ? "✓" : ""}</span>
        <span class="lab">${esc(m.title)}</span></div>`;
    }).join("");
    const now = ms.find(m => m.status === "doing");
    const t = p.tasks || { total: 0, open: 0, done: 0 };
    const pills = [];
    if (now) pills.push(`<span class="chip warn">now: ${esc(now.title)}</span>`);
    pills.push(`<span class="chip dueSoft">${t.open} open task${t.open === 1 ? "" : "s"}</span>`);
    return `<div class="chain">${nodes}</div>
      <div class="gfoot">${pills.join("")}</div>`;
  }
  // No milestones yet — lean on the honest signal the goal does have: linked tasks.
  const t = p.tasks || { total: 0, open: 0, done: 0 };
  if (t.total) {
    const pct = t.total ? (t.done / t.total) * 100 : 0;
    return `<div class="metric">
        <div class="mlab"><span>Next actions</span><span class="mval">${t.done}<span class="mtgt"> / ${t.total} done</span></span></div>
        <div class="track"><div class="fill" style="width:${pct.toFixed(0)}%"></div></div>
      </div>
      <div class="gfoot"><span class="chip">${t.open} open task${t.open === 1 ? "" : "s"}</span>${big ? "" : ` <span class="gfaint">milestones not set yet</span>`}</div>`;
  }
  return promptRow("No milestones yet", "Steps toward this outcome will appear here as they’re broken out.");
}

function metricWidget(p, big) {
  // Only show metrics with a real reading — a metric with no current_value yet
  // is a broken gauge, not a graceful empty state, so it's left out entirely.
  const ms = (p.metrics || []).filter(m => m.current_value != null);
  const habits = p.habits || [];
  if (!ms.length && !habits.length) return promptRow("No metrics tracked yet", "Targets you’re moving toward will show as gauges here.");
  const bars = ms.length ? `<div class="gd-metrics">${ms.map(m => {
    const pct = metricPct(m);
    const cur = fmtNum(m.current_value);
    const tgt = m.target_value != null ? fmtNum(m.target_value) : "";
    const unit = m.unit ? esc(m.unit) : "";
    // No target yet → show the reading with no arrow and skip the bar entirely
    // rather than render an empty/zero-width gauge that implies a fake target.
    return `<div class="metric">
      <div class="mlab"><span>${esc(m.label)}</span>
        <span class="mval">${cur}${unit ? " " + unit : ""}${tgt ? `<span class="mtgt"> → ${tgt}${unit ? " " + unit : ""}</span>` : ""}</span></div>
      ${tgt ? `<div class="track${m.direction === "down" ? " rev" : ""}">
        <div class="fill" style="width:${pct == null ? 0 : pct.toFixed(0)}%"></div></div>` : ""}
    </div>`;
  }).join("")}</div>` : "";
  const rings = habits.map(habitRing).join("");
  return `${bars}${rings}`;
}

/* Circular streak ring — day/period-count + "label · Nx/period held" caption.
   Fill is honestly derived from real data (recency since last_logged_date
   against the habit's own period, not a fabricated percentage): full when
   logged today, draining toward empty as the goal's own cadence lapses. */
const PERIOD_DAYS = { day: 1, week: 7, month: 30 };
function habitRing(h) {
  const periodDays = PERIOD_DAYS[h.frequency_period] || 7;
  let freshness = 0;
  if (h.last_logged_date) {
    const last = new Date(h.last_logged_date + "T00:00:00");
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const daysSince = Math.round((today - last) / 864e5);
    freshness = Math.max(0, Math.min(1, 1 - daysSince / periodDays));
  }
  const r = 19, C = 2 * Math.PI * r;
  const offset = C * (1 - freshness);
  const unit = h.streak_count === 1 ? h.frequency_period : `${h.frequency_period}s`;
  return `<div class="ringrow">
    <svg width="46" height="46" viewBox="0 0 46 46" aria-hidden="true" class="streak-ring">
      <circle cx="23" cy="23" r="${r}" fill="none" stroke="var(--surface-active)" stroke-width="5"/>
      <circle cx="23" cy="23" r="${r}" fill="none" stroke="var(--g-accent)" stroke-width="5" stroke-linecap="round"
        stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}" transform="rotate(-90 23 23)"/>
    </svg>
    <div><div class="ring-big">${h.streak_count}<span class="ring-unit"> ${esc(unit)}</span></div>
    <div class="ring-small">${esc(h.label.toLowerCase())} · ${h.frequency_target}×/${esc(h.frequency_period)} held</div></div>
  </div>`;
}

function practiceWidget(p, big) {
  const c = p.checkins || [];
  if (!c.length) return promptRow("No check-ins yet", "Your self-rated clarity will chart here as you log reps.");
  const latest = c[c.length - 1];
  const first = c[0];
  const spark = ratingSpark(c);
  const trend = c.length > 1 ? (latest.rating >= first.rating ? "▲" : "▼") : "";
  return `<div class="ratingrow">
      <div class="ratingnow"><div class="big">${latest.rating}<span class="rsmall">/10</span></div>
        <div class="rlabel">latest clarity</div></div>
      <div class="ratingchart">
        <div class="rmeta">Self-rated clarity${trend ? ` <span class="rtrend">${trend} from ${first.rating}</span>` : ""}</div>
        ${spark}
      </div>
    </div>
    <div class="gfoot"><span class="chip">${c.length} rep${c.length === 1 ? "" : "s"} logged</span>
      <span class="gfaint">last ${esc(relDay(latest.checkin_date))}</span></div>`;
}

function narrativeWidget(p, big) {
  // Purely qualitative — no rating, no chart, no counts. Dated reflections only.
  const r = p.reflections || [];
  if (!r.length) return promptRow("No reflections yet", "Dated reflections will appear here — showing up is the progress.");
  const shown = big ? r : r.slice(0, 2);
  return `<div class="gd-reflections">${shown.map(reflectionRow).join("")}</div>`;
}

/* widget atoms */
function milestoneRow(m) {
  const done = m.status === "done", doing = m.status === "doing";
  return `<div class="li ${done ? "done" : ""}">
    <span class="cb ${done ? "d" : doing ? "doing" : ""}">${done ? "✓" : ""}</span>
    <span class="li-title">${esc(m.title)}</span>
    ${doing ? `<span class="chip gd-now">In progress</span>` : ""}
    ${m.target_date ? `<span class="li-date">${esc(relDay(m.target_date))}</span>` : ""}</div>`;
}
function reflectionRow(r) {
  return `<div class="checkin"><span class="date">${esc(shortDate(r.checkin_date))}</span>
    <span class="txt">${esc(r.note || "")}</span></div>`;
}
function practiceRow(r) {
  return `<div class="checkin"><span class="date">${esc(shortDate(r.checkin_date))}</span>
    ${r.rating != null ? `<span class="rating-chip">${r.rating}/10</span>` : ""}
    <span class="txt">${esc(r.note || "")}</span></div>`;
}
function promptRow(title, text) {
  return `<div class="gprompt"><div class="gprompt-title">${esc(title)}</div>
    <div class="gprompt-text">${esc(text)}</div></div>`;
}
/* ---- Rail sections — the Layout 2 "folders" ----------------------------
   Overview is always present (the safe landing section, so the rail is
   never empty even for a brand-new goal). Every other folder shows up if
   it's this goal's primary progress_type — so the instrument the goal is
   *about* always has a home, even at zero content — or if it already has
   real data of its own (e.g. a milestone goal that's picked up a check-in). */
function buildGoalSections(g) {
  const p = g.progress || {};
  const sections = [];

  const ov = el("div", "gd-overview");
  ov.innerHTML = (g.description ? `<p class="gd-prose">${esc(g.description)}</p>` : "") +
    `<div class="gd-progress">${goalWidget(g, false)}</div>`;
  if (g.project_id) {
    const link = el("button", "gd-link");
    link.innerHTML = `${icon("project", "ic")}
      <div class="gd-link-main">
        <div class="gd-link-title">${esc(g.project_name || "Project")}</div>
        <div class="gd-link-sub">${esc(TITLE_CASE(g.project_status || "project"))}${g.project_description ? " · " + esc(g.project_description) : ""}</div>
      </div>${icon("chevron", "ic gd-link-chev")}`;
    link.onclick = () => peek.openRecord("project", g.project_id);
    ov.appendChild(link);
  }
  sections.push({ key: "overview", label: "Overview", icon: "overview", count: 0, node: ov });

  const ms = p.milestones || [];
  if (g.progress_type === "milestone" || ms.length) {
    sections.push({
      key: "milestones", label: "Milestones", icon: "milestone", count: ms.length,
      body: ms.length
        ? `<div class="gd-checklist">${ms.map(milestoneRow).join("")}</div>`
        : promptRow("Milestones not set yet", "As they’re broken out, each step shows here with its state."),
    });
  }

  if (g.tasks && g.tasks.length) {
    const list = el("div", "gd-tasks");
    g.tasks.forEach(t => list.appendChild(taskRow(t)));
    sections.push({ key: "tasks", label: "Tasks", icon: "check", count: g.tasks.length, node: list });
  }

  const mt = p.metrics || [];
  if (g.progress_type === "metric" || mt.length) {
    sections.push({ key: "metrics", label: "Metrics", icon: "target", count: mt.length, body: metricWidget(p, true) });
  }

  const refl = p.reflections || [];
  if (g.progress_type === "narrative" || refl.length) {
    sections.push({
      key: "reflections", label: "Reflections", icon: "heart", count: refl.length,
      body: refl.length
        ? `<div class="gd-reflections">${refl.map(reflectionRow).join("")}</div>`
        : promptRow("No reflections yet", "Dated reflections will appear here as they’re added — showing up is the progress."),
    });
  }

  const chk = p.checkins || [];
  if (g.progress_type === "practice" || chk.length) {
    const c = chk.slice().reverse();
    sections.push({
      key: "checkins", label: "Check-ins", icon: "trend", count: c.length,
      body: c.length
        ? `<div class="gd-reflections">${c.map(practiceRow).join("")}</div>`
        : promptRow("No check-ins yet", "Your self-rated clarity will appear here as you log reps."),
    });
  }

  if (g.docs && g.docs.length) {
    const wrap = el("div", "gd-docs");
    g.docs.forEach((d, i) => wrap.appendChild(docBlock(g.id, d, i === 0)));
    sections.push({ key: "folder", label: "Folder", icon: "folder", count: g.docs.length, node: wrap });
  }

  return sections;
}

function metricPct(m) {
  const c = m.current_value, t = m.target_value, s = m.start_value;
  if (c == null || t == null) return null;
  if (s != null && t !== s) return Math.max(0, Math.min(1, (c - s) / (t - s))) * 100;
  if (t) return Math.max(0, Math.min(1, c / t)) * 100;
  return null;
}
function fmtNum(n) {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);
}
function ratingSpark(checkins) {
  const vals = checkins.map(c => c.rating);
  const n = vals.length, W = 200, H = 40, pad = 4;
  const min = 1, max = 10;
  const x = i => n === 1 ? W : (i / (n - 1)) * W;
  const y = v => H - pad - ((v - min) / (max - min)) * (H - 2 * pad);
  const pts = vals.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const last = vals[n - 1];
  return `<svg class="spark" width="100%" height="${H}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
    <polyline points="${pts}" fill="none" stroke="var(--g-accent)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
    <circle cx="${x(n - 1).toFixed(1)}" cy="${y(last).toFixed(1)}" r="3.2" fill="var(--g-accent)"/>
  </svg>`;
}

/* short / mid date helpers for the goal widgets */
function shortDate(iso) {
  if (!iso) return "";
  return new Date(iso + "T00:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/* ---- Folder docs: tiny zero-dep markdown → HTML ------------------------ */
function docBlock(goalId, doc, open) {
  const block = el("div", "docitem" + (open ? " open" : ""));
  const head = el("button", "doc-head");
  head.innerHTML = `${icon("doc", "ic")}<span class="doc-title">${esc(doc.title)}</span>
    <span class="doc-file">${esc(doc.file)}</span>${icon("chevron", "ic doc-chev")}`;
  const body = el("div", "doc-body");
  let loaded = false;
  const load = async () => {
    if (loaded) return; loaded = true;
    body.innerHTML = `<div class="skeleton" style="height:60px"></div>`;
    try {
      const d = await api(`/api/goal/doc?id=${goalId}&file=${encodeURIComponent(doc.file)}`);
      if (d.error) throw new Error(d.error);
      body.innerHTML = `<div class="md">${mdToHtml(d.markdown)}</div>`;
    } catch (e) {
      body.innerHTML = `<div class="doc-err">Couldn’t load ${esc(doc.file)} — ${esc(e.message)}</div>`;
    }
  };
  head.onclick = () => {
    const isOpen = block.classList.toggle("open");
    if (isOpen) load();
  };
  block.appendChild(head);
  block.appendChild(body);
  if (open) load();
  return block;
}

// Minimal markdown renderer — headings, bold/italic/code, lists, quotes, fences,
// hr, links, paragraphs. Escapes first; only these constructs become markup.
function mdInline(text) {
  const codes = [], links = [];
  let s = esc(text);
  s = s.replace(/`([^`]+)`/g, (m, c) => { codes.push(c); return ` C${codes.length - 1} `; });
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, t, u) => { links.push([t, u]); return ` L${links.length - 1} `; });
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/(^|[\s(])\*([^*\n]+?)\*(?=[\s).,;:!?]|$)/g, "$1<em>$2</em>");
  s = s.replace(/(^|[\s(])_([^_\n]+?)_(?=[\s).,;:!?]|$)/g, "$1<em>$2</em>");
  s = s.replace(/ C(\d+) /g, (m, n) => `<code>${codes[+n]}</code>`);
  s = s.replace(/ L(\d+) /g, (m, n) => `<a href="${links[+n][1]}" target="_blank" rel="noopener">${links[+n][0]}</a>`);
  return s;
}
function mdToHtml(src) {
  const lines = String(src || "").replace(/\r\n?/g, "\n").split("\n");
  const out = [];
  let i = 0;
  const isHr = s => /^(-{3,}|\*{3,}|_{3,})$/.test(s.trim());
  while (i < lines.length) {
    let line = lines[i];
    const t = line.trim();
    if (t === "") { i++; continue; }
    // fenced code
    if (/^```/.test(t)) {
      const buf = []; i++;
      while (i < lines.length && !/^```/.test(lines[i].trim())) { buf.push(lines[i]); i++; }
      i++; // closing fence
      out.push(`<pre><code>${esc(buf.join("\n"))}</code></pre>`);
      continue;
    }
    if (isHr(t)) { out.push("<hr>"); i++; continue; }
    // heading
    const h = t.match(/^(#{1,6})\s+(.*)$/);
    if (h) { const lvl = Math.min(6, h[1].length + 2); out.push(`<h${lvl}>${mdInline(h[2].replace(/#+\s*$/, ""))}</h${lvl}>`); i++; continue; }
    // blockquote
    if (/^>\s?/.test(t)) {
      const buf = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) { buf.push(lines[i].trim().replace(/^>\s?/, "")); i++; }
      out.push(`<blockquote>${mdInline(buf.join(" "))}</blockquote>`);
      continue;
    }
    // unordered list
    if (/^[-*+]\s+/.test(t)) {
      const buf = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) { buf.push(lines[i].trim().replace(/^[-*+]\s+/, "")); i++; }
      out.push(`<ul>${buf.map(x => `<li>${mdInline(x)}</li>`).join("")}</ul>`);
      continue;
    }
    // ordered list
    if (/^\d+\.\s+/.test(t)) {
      const buf = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) { buf.push(lines[i].trim().replace(/^\d+\.\s+/, "")); i++; }
      out.push(`<ol>${buf.map(x => `<li>${mdInline(x)}</li>`).join("")}</ol>`);
      continue;
    }
    // paragraph (gather until blank / block boundary)
    const buf = [];
    while (i < lines.length) {
      const cur = lines[i], ct = cur.trim();
      if (ct === "" || /^```/.test(ct) || isHr(ct) || /^(#{1,6})\s/.test(ct) ||
          /^>\s?/.test(ct) || /^[-*+]\s+/.test(ct) || /^\d+\.\s+/.test(ct)) break;
      buf.push(ct); i++;
    }
    out.push(`<p>${mdInline(buf.join(" "))}</p>`);
  }
  return out.join("\n");
}

/* ---- Activity feed helpers -------------------------------------------- */
const OBJ_ICON = {
  task: "check", goal: "goal", project: "project", meeting: "meeting",
  journal_entry: "journal", contact: "contact", hire: "hire",
};
const ACT_VERB = {
  create: "created", complete: "completed", delete: "deleted", update: "updated",
  propose: "proposed", approve: "approved", reject: "rejected", archive: "archived",
  cancel: "cancelled", rename: "renamed", add: "added", remove: "removed",
};
// Which event objects have a read-only peek behind them (server /api/record).
// Deletes and hires/goals/contacts are intentionally not linkable.
const PEEKABLE = { task: "task", project: "project", meeting: "meeting", journal_entry: "journal" };

function pluralize(noun, n) {
  if (n === 1) return noun;
  if (/y$/.test(noun) && !/[aeiou]y$/.test(noun)) return noun.slice(0, -1) + "ies";
  if (/(s|x|z|ch|sh)$/.test(noun)) return noun + "es";
  return noun + "s";
}

function dayDivider(key) {
  const rel = relDay(key); // Today / Yesterday / weekday / Mon D
  const full = new Date(key + "T00:00:00").toLocaleDateString(undefined,
    { weekday: "long", month: "long", day: "numeric" });
  const primary = ["Today", "Yesterday", "Tomorrow"].includes(rel);
  const d = el("div", "day-divider");
  d.innerHTML = `<b>${esc(primary ? rel : full)}</b>` +
    (primary ? `<span>${esc(full)}</span>` : "");
  return d;
}

// Diff pills from a `changes` JSON string, e.g. {"status":["in_progress","done"]}
function diffPills(changesRaw) {
  if (!changesRaw) return "";
  let obj; try { obj = JSON.parse(changesRaw); } catch (_) { return ""; }
  const entries = Object.entries(obj || {});
  if (!entries.length) return "";
  const val = (field, v) => field === "status"
    ? ((STATUS_META[v] || {}).label || TITLE_CASE(v)) : TITLE_CASE(String(v));
  const pills = entries.map(([field, pair]) => {
    const [oldV, newV] = Array.isArray(pair) ? pair : [null, pair];
    const st = field === "status";
    const pill = (v, isNew) => v == null ? "" :
      `<span class="dpill${st ? " st-" + v : ""}${isNew ? " dpill-new" : ""}">${esc(val(field, v))}</span>`;
    return `<span class="diff"><span class="diff-field">${esc(field.replace(/_/g, " "))}</span>` +
      `${pill(oldV)}<span class="diff-arrow" aria-hidden="true">→</span>${pill(newV, true)}</span>`;
  });
  return `<div class="act-diff">${pills.join("")}</div>`;
}

// A single frozen-sentence feed row templated from the structured fields.
function activityRow(a) {
  const [objDot, verb] = (a.action || ".").split(".");
  const noun = (a.object_type || objDot || "").replace(/_/g, " ");
  const peekKind = PEEKABLE[a.object_type];
  const linkable = peekKind && a.object_id && verb !== "delete";
  const row = el(linkable ? "button" : "div", "act-row" + (linkable ? " linkable" : ""));
  if (linkable) {
    row.onclick = () => peek.openRecord(peekKind, a.object_id);
    row.title = "Open " + noun;
  }
  const label = a.object_label
    ? ` <span class="act-label">${esc(a.object_label)}</span>` : "";
  row.innerHTML =
    `<span class="act-rail">${avatar(a.actor, "act-av")}</span>` +
    `<div class="act-main">
      <div class="act-sentence">
        ${icon(OBJ_ICON[a.object_type] || "activity", "ic act-type-ic")}
        <span class="act-actor">${esc(a.actor)}</span>
        <span class="act-verb">${esc(ACT_VERB[verb] || verb)} ${esc(noun)}</span>${label}
      </div>
      ${a.summary ? `<div class="act-summary">${esc(a.summary)}</div>` : ""}
      ${diffPills(a.changes)}
      ${a.source ? `<span class="act-source">${icon("layers", "ic")}${esc(a.source)}</span>` : ""}
    </div>
    <span class="act-time" title="${esc(absTime(a.occurred_at))}">${esc(relTime(a.occurred_at))}</span>`;
  return row;
}

function segLabel(key, val) {
  const maps = {
    scope: { open: "Active", all: "All", done: "Completed" },
    group: { status: "Status", priority: "Priority", assignee: "Assignee", none: "None" },
  };
  return maps[key][val];
}

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? "Late night" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

/* group tasks into ordered sections with a header glyph */
function groupTasks(rows, group) {
  if (group === "none") return [{ label: "All tasks", items: rows }];
  if (group === "status") {
    const order = ["in_progress", "blocked", "pending", "done", "cancelled"];
    return order.map(s => ({
      key: s, label: (STATUS_META[s] || {}).label || TITLE_CASE(s),
      glyph: statusIcon(s), items: rows.filter(t => t.status === s),
    })).filter(g => g.items.length);
  }
  if (group === "priority") {
    const order = ["high", "normal", "low"];
    return order.map(p => ({
      key: p, label: TITLE_CASE(p) + " priority",
      glyph: priorityIcon(p), items: rows.filter(t => t.priority === p),
    })).filter(g => g.items.length);
  }
  if (group === "assignee") {
    const names = [...new Set(rows.map(t => t.assignee || "Unassigned"))].sort();
    return names.map(n => ({
      key: n, label: n,
      glyph: n === "Unassigned" ? icon("contact") : avatar(n),
      items: rows.filter(t => (t.assignee || "Unassigned") === n),
    }));
  }
  return [];
}

/* ---- Home columns ------------------------------------------------------ */
function statsRow(c) {
  const wrap = el("div", "stats");
  [
    { v: c.tasks_open, l: "Open tasks", sub: `<b>${c.tasks_in_progress}</b> in progress · <b>${c.tasks_blocked}</b> blocked` },
    { v: c.projects_active, l: "Active projects", sub: c.goals_active ? `<b>${c.goals_active}</b> active goals` : "No goals yet" },
    { v: c.journal_total, l: "Journal entries", sub: c.journal_total ? "Latest below" : "Start writing" },
    { v: c.meetings_total, l: "Meetings", sub: c.contacts_total ? `<b>${c.contacts_total}</b> contacts` : "No contacts yet" },
  ].forEach(t => {
    const n = el("div", "stat");
    n.innerHTML = `<div class="stat-value">${t.v}</div><div class="stat-label">${t.l}</div><div class="stat-sub">${t.sub}</div>`;
    wrap.appendChild(n);
  });
  return wrap;
}

function tasksColumn(tasks) {
  const sec = el("div", "section");
  sec.innerHTML = `<div class="section-head">
      <div class="section-title">In flight</div>
      <div class="section-count">${tasks.length ? tasks.length + " open" : ""}</div>
    </div>`;
  const card = el("div", "card");
  if (!tasks.length) {
    card.innerHTML = emptyState("check", "Nothing in flight",
      "Open tasks the owner hands to the team surface here, most urgent first.");
  } else {
    tasks.forEach(t => card.appendChild(taskRow(t)));
  }
  sec.appendChild(card);
  return sec;
}

function sideColumn(journal, meetings) {
  const col = el("div");

  const mSec = el("div", "section");
  mSec.innerHTML = `<div class="section-head"><div class="section-title">Upcoming meetings</div></div>`;
  const mCard = el("div", "card");
  if (!meetings.length) {
    mCard.innerHTML = emptyState("meeting", "No meetings scheduled",
      "Meetings you log with attendees appear here as they’re added.");
  } else {
    meetings.forEach(m => {
      const n = el("div", "meeting");
      const att = (m.attendees || []).map(a => `<span class="chip avatar-chip">${avatar(a.name)}${esc(a.name)}</span>`).join("");
      n.innerHTML = `<div class="meeting-date">${esc(relDay(m.meeting_date))}</div>
        <div class="meeting-title">${esc(m.title)}</div>
        ${att ? `<div class="meeting-att">${att}</div>` : ""}`;
      n.style.cursor = "default";
      n.onclick = () => peek.openRecord("meeting", m.id);
      mCard.appendChild(n);
    });
  }
  mSec.appendChild(mCard);
  col.appendChild(mSec);

  const jSec = el("div", "section");
  jSec.innerHTML = `<div class="section-head"><div class="section-title">Recent journal</div></div>`;
  const jCard = el("div", "card");
  if (!journal.length) {
    jCard.innerHTML = emptyState("journal", "No entries yet",
      "Daily reflections logged to the journal show here, newest first.");
  } else {
    journal.forEach(j => {
      const n = journalRow(j);
      n.onclick = () => peek.openRecord("journal", j.id);
      jCard.appendChild(n);
    });
  }
  jSec.appendChild(jCard);
  col.appendChild(jSec);
  return col;
}

function journalRow(j) {
  const n = el("div", "journal");
  const tags = (j.tags || "").split(",").map(s => s.trim()).filter(Boolean).slice(0, 5);
  n.innerHTML = `
    <div class="journal-top">
      <span class="journal-date">${esc(relDay(j.entry_date))}</span>
      ${j.mood ? `<span class="mood mood-${j.mood}">${TITLE_CASE(j.mood)}</span>` : ""}
    </div>
    ${j.title ? `<div class="journal-title">${esc(j.title)}</div>` : ""}
    <div class="journal-body">${esc(j.content)}</div>
    ${tags.length ? `<div class="journal-tags">${tags.map(t => `<span class="tag">${esc(t)}</span>`).join("")}</div>` : ""}`;
  return n;
}

/* ======================================================================
   Detail peek — read-only record viewer (task / journal / meeting / project)
   ====================================================================== */
const peek = {
  overlay: null, container: null, lastFocus: null,
  init() {
    this.overlay = $("#peek-overlay");
    this.container = $("#peek");
    this.overlay.addEventListener("mousedown", e => { if (e.target === this.overlay) this.close(); });
  },
  openTask(t) { this.render("task", t); },
  async openRecord(kind, id) {
    this.render(kind, null, true);
    try {
      const { record } = await api(`/api/record?type=${kind}&id=${id}`);
      this.render(kind, record);
    } catch (e) {
      this.container.innerHTML = `<div class="peek-body">${emptyState("spark", "Couldn’t load", e.message)}</div>`;
    }
  },
  render(kind, rec, loading) {
    this.lastFocus = document.activeElement;
    this.overlay.classList.add("open");
    this.container.innerHTML = loading
      ? `<div class="peek-body"><div class="skeleton" style="height:120px"></div></div>`
      : peekMarkup(kind, rec);
    const close = this.container.querySelector(".peek-close");
    if (close) close.onclick = () => this.close();
    this.container.querySelectorAll("[data-open]").forEach(node => {
      node.onclick = () => { const [k, id] = node.dataset.open.split(":"); this.openRecord(k, +id); };
    });
    if (kind === "task" && rec) {
      const editBtn = this.container.querySelector("#peek-edit-task");
      if (editBtn) editBtn.onclick = () => taskForm.open(rec, {
        onSaved: (updated) => { this.render("task", updated); refreshAfterTaskWrite(); },
      });
      const delBtn = this.container.querySelector("#peek-delete-task");
      if (delBtn) delBtn.onclick = () => taskForm.confirmDelete(rec, () => {
        this.close();
        refreshAfterTaskWrite();
      });
    }
    (close || this.container).focus?.();
  },
  close() { this.overlay.classList.remove("open"); this.lastFocus?.focus?.(); },
  isOpen() { return this.overlay.classList.contains("open"); },
};

function peekShell(kind, title, metaHtml, bodyHtml, actions = "") {
  return `
    <div class="peek-head">
      <div>
        <div class="peek-kind">${esc(kind)}</div>
        <div class="peek-title">${esc(title)}</div>
      </div>
      <div class="peek-head-actions">${actions}<button class="peek-close" aria-label="Close">${icon("close")}</button></div>
    </div>
    ${metaHtml ? `<div class="peek-meta">${metaHtml}</div>` : ""}
    <div class="peek-body">${bodyHtml}</div>`;
}

function proseBlock(label, text) {
  if (!text) return "";
  return `<div class="peek-section"><div class="peek-label">${esc(label)}</div>
    <div class="peek-prose">${esc(text)}</div></div>`;
}

function peekMarkup(kind, r) {
  if (!r) return `<div class="peek-body">${emptyState("spark", "Not found", "This record no longer exists.")}</div>`;
  if (kind === "task") {
    const meta = [
      `<span class="chip st-${r.status}">${statusIcon(r.status)}${(STATUS_META[r.status] || {}).label || TITLE_CASE(r.status)}</span>`,
      `<span class="chip">${priorityIcon(r.priority)}${TITLE_CASE(r.priority)}</span>`,
      r.assignee ? `<span class="chip avatar-chip">${avatar(r.assignee)}${esc(r.assignee)}</span>` : "",
      r.project_name ? `<span class="chip">${icon("project")}${esc(r.project_name)}</span>` : "",
    ].join("");
    const kv = `<dl class="peek-kv">
      ${r.source ? `<dt>Source</dt><dd>${esc(r.source)}</dd>` : ""}
      ${r.output_path ? `<dt>Output</dt><dd>${esc(r.output_path)}</dd>` : ""}
      <dt>Created</dt><dd>${esc((r.created_at || "").slice(0, 16))}</dd>
      ${r.completed_at ? `<dt>Completed</dt><dd>${esc(r.completed_at.slice(0, 16))}</dd>` : ""}
    </dl>`;
    const actions = `<button class="icon-btn" id="peek-edit-task" aria-label="Edit task" title="Edit task">${icon("edit")}</button>
      <button class="icon-btn danger" id="peek-delete-task" aria-label="Delete task" title="Delete task">${icon("trash")}</button>`;
    return peekShell("Task", r.title, meta,
      proseBlock("Description", r.description) + proseBlock("Notes", r.notes) +
      `<div class="peek-divider"></div>` + kv, actions);
  }
  if (kind === "journal") {
    const meta = [
      `<span class="chip">${icon("clock")}${esc(new Date(r.entry_date + "T00:00:00").toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" }))}</span>`,
      r.mood ? `<span class="mood mood-${r.mood}">${TITLE_CASE(r.mood)}</span>` : "",
    ].join("");
    const tags = (r.tags || "").split(",").map(s => s.trim()).filter(Boolean);
    return peekShell("Journal", r.title || "Journal entry", meta,
      `<div class="peek-prose">${esc(r.content)}</div>` +
      (tags.length ? `<div class="peek-divider"></div><div class="journal-tags">${tags.map(t => `<span class="tag">${esc(t)}</span>`).join("")}</div>` : ""));
  }
  if (kind === "meeting") {
    const att = (r.attendees || []).map(a =>
      `<span class="chip avatar-chip" data-open="contact:${a.id}">${avatar(a.name)}${esc(a.name)}${a.role ? " · " + esc(a.role) : ""}</span>`).join("");
    const meta = `<span class="chip">${icon("meeting")}${esc(new Date(r.meeting_date + "T00:00:00").toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" }))}</span>${r.project_name ? `<span class="chip">${icon("project")}${esc(r.project_name)}</span>` : ""}`;
    return peekShell("Meeting", r.title, meta,
      (att ? `<div class="peek-section"><div class="peek-label">Attendees</div><div class="meeting-att">${att}</div></div>` : "") +
      proseBlock("Notes", r.notes) + proseBlock("Action items", r.action_items));
  }
  if (kind === "project") {
    const meta = `<span class="chip st-${r.status === "active" ? "in_progress" : r.status === "completed" ? "done" : "pending"}">${esc(TITLE_CASE(r.status))}</span>`;
    const dates = [["Start", r.start_date], ["Target", r.target_date], ["End", r.end_date]].filter(d => d[1]);
    return peekShell("Project", r.name, meta,
      proseBlock("Description", r.description) + proseBlock("Notes", r.notes) +
      (dates.length ? `<div class="peek-divider"></div><dl class="peek-kv">${dates.map(d => `<dt>${d[0]}</dt><dd>${esc(d[1])}</dd>`).join("")}</dl>` : ""));
  }
  return `<div class="peek-body">${emptyState("spark", "Unsupported", "No viewer for this record type.")}</div>`;
}

/* ======================================================================
   Task form — the app's one write surface (create + edit), backed by
   POST/PATCH /api/tasks. Delete lives here too (with a confirm step) since
   it shares the same modal chrome. Read-only elsewhere in the app; this is
   the explicit, deliberate exception, and every write still goes through
   the server's validated endpoints — never ad-hoc SQL from the client.
   ====================================================================== */
const taskForm = {
  overlay: null, panel: null, editing: null, onSaved: null, opts: { projects: [], goals: [] },

  init() {
    this.overlay = el("div", "form-overlay");
    this.overlay.innerHTML = `<div class="form-panel" role="dialog" aria-modal="true" aria-label="Task form"></div>`;
    document.body.appendChild(this.overlay);
    this.panel = this.overlay.querySelector(".form-panel");
    this.overlay.addEventListener("mousedown", e => { if (e.target === this.overlay) this.close(); });
  },
  isOpen() { return this.overlay.classList.contains("open"); },

  async open(task = null, { onSaved } = {}) {
    this.editing = task;
    this.onSaved = onSaved || null;
    this.overlay.classList.add("open");
    this.paint();
    const first = this.panel.querySelector("input,textarea,select");
    first?.focus();
    try { this.opts = await api("/api/task_options"); } catch (_) { /* form still usable without link pickers */ }
    this.paint();
  },
  close() {
    this.overlay.classList.remove("open");
    this.editing = null;
  },

  paint(error) {
    const t = this.editing || {};
    const isEdit = !!this.editing;
    const statusOpts = Object.keys(STATUS_META).map(s =>
      `<option value="${s}" ${t.status === s ? "selected" : ""}>${esc(STATUS_META[s].label)}</option>`).join("");
    const priorityOpts = ["low", "normal", "high"].map(p =>
      `<option value="${p}" ${(t.priority || "normal") === p ? "selected" : ""}>${esc(TITLE_CASE(p))}</option>`).join("");
    const projectOpts = `<option value="">No project</option>` + this.opts.projects.map(p =>
      `<option value="${p.id}" ${t.project_id === p.id ? "selected" : ""}>${esc(p.name)}</option>`).join("");
    const goalOpts = `<option value="">No goal</option>` + this.opts.goals.map(g =>
      `<option value="${g.id}" ${t.goal_id === g.id ? "selected" : ""}>${esc(g.title)}</option>`).join("");

    this.panel.innerHTML = `
      <div class="form-head">
        <div class="form-title">${isEdit ? "Edit task" : "New task"}</div>
        <button class="peek-close" id="tf-close" aria-label="Close">${icon("close")}</button>
      </div>
      <form class="form-body" id="tf-form">
        ${error ? `<div class="form-error">${esc(error)}</div>` : ""}
        <label class="field">
          <span class="field-label">Title</span>
          <input class="field-input" id="tf-title" type="text" value="${esc(t.title || "")}" placeholder="What needs doing?" required>
        </label>
        <label class="field">
          <span class="field-label">Description</span>
          <textarea class="field-input field-textarea" id="tf-description" rows="2" placeholder="Optional detail…">${esc(t.description || "")}</textarea>
        </label>
        <div class="form-grid">
          <label class="field">
            <span class="field-label">Status</span>
            <select class="field-input field-select" id="tf-status">${statusOpts}</select>
          </label>
          <label class="field">
            <span class="field-label">Priority</span>
            <select class="field-input field-select" id="tf-priority">${priorityOpts}</select>
          </label>
          <label class="field">
            <span class="field-label">Assignee</span>
            <input class="field-input" id="tf-assignee" type="text" value="${esc(t.assignee || "")}" placeholder="Unassigned">
          </label>
          <label class="field">
            <span class="field-label">Project</span>
            <select class="field-input field-select" id="tf-project">${projectOpts}</select>
          </label>
          <label class="field">
            <span class="field-label">Goal</span>
            <select class="field-input field-select" id="tf-goal">${goalOpts}</select>
          </label>
        </div>
        <label class="field">
          <span class="field-label">Notes</span>
          <textarea class="field-input field-textarea" id="tf-notes" rows="2" placeholder="Optional notes…">${esc(t.notes || "")}</textarea>
        </label>
        <div class="form-actions">
          ${isEdit ? `<button type="button" class="btn form-delete" id="tf-delete">${icon("trash")}Delete</button>` : "<span></span>"}
          <div class="form-actions-right">
            <button type="button" class="btn" id="tf-cancel">Cancel</button>
            <button type="submit" class="btn btn-primary" id="tf-save">${isEdit ? "Save changes" : "Create task"}</button>
          </div>
        </div>
      </form>`;

    this.panel.querySelector("#tf-close").onclick = () => this.close();
    this.panel.querySelector("#tf-cancel").onclick = () => this.close();
    const delBtn = this.panel.querySelector("#tf-delete");
    if (delBtn) delBtn.onclick = () => this.confirmDelete(this.editing, () => { this.close(); refreshAfterTaskWrite(); });
    this.panel.querySelector("#tf-form").onsubmit = (e) => { e.preventDefault(); this.submit(); };
  },

  async submit() {
    const val = (id) => this.panel.querySelector(id).value;
    const title = val("#tf-title").trim();
    if (!title) { this.paint("Title is required."); this.panel.querySelector("#tf-title").focus(); return; }
    const body = {
      title,
      description: val("#tf-description").trim(),
      status: val("#tf-status"),
      priority: val("#tf-priority"),
      assignee: val("#tf-assignee").trim(),
      project_id: val("#tf-project") ? +val("#tf-project") : null,
      goal_id: val("#tf-goal") ? +val("#tf-goal") : null,
      notes: val("#tf-notes").trim(),
    };
    const saveBtn = this.panel.querySelector("#tf-save");
    saveBtn.disabled = true; saveBtn.textContent = "Saving…";
    try {
      const saved = this.editing
        ? await apiWrite(`/api/tasks?id=${this.editing.id}`, "PATCH", body)
        : await apiWrite("/api/tasks", "POST", body);
      this.close();
      toast.show(this.editing ? "Task updated" : "Task created", "success");
      // Callers that patch their own local state (e.g. the Tasks list splicing
      // in the new row) opt out of the blanket re-render to avoid a double-paint.
      if (this.onSaved) this.onSaved(saved);
      else refreshAfterTaskWrite();
    } catch (e) {
      this.paint(e.message);
    }
  },

  confirmDelete(task, onDeleted) {
    if (!task) return;
    if (!confirm(`Delete “${task.title}”? This can’t be undone.`)) return;
    apiWrite(`/api/tasks?id=${task.id}`, "DELETE")
      .then(() => { toast.show("Task deleted", "success"); onDeleted?.(); })
      .catch(e => toast.show(e.message, "error"));
  },
};

/* ======================================================================
   Command palette (⌘K) — navigation + FTS5 search across the local dataset
   ====================================================================== */
const KIND_ICON = { journal: "journal", meeting: "meeting", project: "project" };
const KIND_LABEL = { journal: "Journal", meeting: "Meeting", project: "Project" };

const palette = {
  overlay: null, input: null, list: null, items: [], sel: 0, seq: 0,
  init() {
    this.overlay = $("#palette-overlay");
    this.input = $("#palette-input");
    this.list = $("#palette-list");
    this.input.addEventListener("input", () => this.onInput());
    this.overlay.addEventListener("mousedown", e => { if (e.target === this.overlay) this.close(); });
    this.input.addEventListener("keydown", e => this.onKey(e));
  },
  open() {
    this.overlay.classList.add("open");
    this.input.value = ""; this.sel = 0;
    this.build([]);
    this.input.focus();
  },
  close() { this.overlay.classList.remove("open"); },
  isOpen() { return this.overlay.classList.contains("open"); },

  onInput() {
    const q = this.input.value.trim();
    if (!q) { this.build([]); return; }
    const seq = ++this.seq;
    clearTimeout(this._t);
    this._t = setTimeout(async () => {
      let results = [];
      try { results = (await api(`/api/search?q=${encodeURIComponent(q)}`)).results; }
      catch (_) { results = []; }
      if (seq !== this.seq) return; // stale response, a newer query is in flight
      this.build(results, q);
    }, 170);
  },

  // Build a flat, keyboard-navigable list of {section, action} items.
  build(results, q = "") {
    this.list.innerHTML = "";
    this.items = [];
    const navMatches = NAV.filter(n => n.ready && (!q || n.label.toLowerCase().includes(q.toLowerCase())));

    if (!q) {
      this.addGroup("Jump to", navMatches.map(n => ({
        html: `${icon(n.icon)}<div class="result-body"><div class="result-title">Go to ${esc(n.label)}</div></div>`,
        run: () => { this.close(); go(n.id); },
      })));
    } else {
      if (navMatches.length) this.addGroup("Navigate", navMatches.map(n => ({
        html: `${icon(n.icon)}<div class="result-body"><div class="result-title">Go to ${esc(n.label)}</div></div>`,
        run: () => { this.close(); go(n.id); },
      })));
      if (results.length) this.addGroup("Results", results.map(r => ({
        html: `${icon(KIND_ICON[r.type] || "search")}
          <div class="result-body">
            <div class="result-title">${esc(r.title)}</div>
            <div class="result-snippet">${highlight(r.snippet)}</div>
          </div>
          ${r.date ? `<span class="result-date">${esc(relDay(r.date))}</span>` : ""}
          <span class="kind">${esc(KIND_LABEL[r.type] || r.type)}</span>`,
        run: () => { this.close(); peek.openRecord(r.type, r.id); },
      })));
      if (!navMatches.length && !results.length) {
        this.list.innerHTML = `<div class="palette-empty">No matches for “${esc(q)}”</div>`;
      }
    }
    this.sel = 0; this.paint();
  },

  addGroup(label, entries) {
    if (!entries.length) return;
    this.list.appendChild(el("div", "palette-group-label", esc(label)));
    entries.forEach(entry => {
      const row = el("div", "palette-item");
      row.setAttribute("role", "option");
      row.innerHTML = entry.html;
      const idx = this.items.length;
      row.onmouseenter = () => { this.sel = idx; this.paint(); };
      row.onclick = entry.run;
      this.list.appendChild(row);
      this.items.push({ node: row, run: entry.run });
    });
  },

  paint() {
    this.items.forEach((it, i) => it.node.setAttribute("aria-selected", i === this.sel ? "true" : "false"));
    this.items[this.sel]?.node.scrollIntoView({ block: "nearest" });
  },
  onKey(e) {
    if (e.key === "ArrowDown") { e.preventDefault(); this.sel = Math.min(this.sel + 1, this.items.length - 1); this.paint(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); this.sel = Math.max(this.sel - 1, 0); this.paint(); }
    else if (e.key === "Enter") { e.preventDefault(); this.items[this.sel]?.run(); }
    else if (e.key === "Escape") { e.preventDefault(); this.close(); }
  },
};

// Server wraps matches in \x02…\x03 sentinels; escape first, then swap for <mark>.
function highlight(snippet) {
  return esc(snippet || "").replaceAll("\u0002", "<mark>").replaceAll("\u0003", "</mark>");
}

/* ---- Boot -------------------------------------------------------------- */
document.addEventListener("keydown", e => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    palette.isOpen() ? palette.close() : palette.open();
  } else if (e.key === "Escape" && peek.isOpen()) {
    peek.close();
  }
});
// We don't own the DB — refresh the active view when the window regains focus.
window.addEventListener("focus", () => { if (!palette.isOpen() && !peek.isOpen() && VIEWS[current]) VIEWS[current].render($("#view")); });

renderNav();
palette.init();
peek.init();
taskForm.init();
toast.init();
go("home");

// __DEMO_HOOK__ (temporary, removed after screenshots)
(function () {
  const p = new URLSearchParams(location.search).get("demo");
  if (!p) return;
  const [a, b, c] = p.split(":");
  setTimeout(() => {
    if (a === "tasks") go("tasks");
    else if (a === "activity") go("activity");
    else if (a === "goals") go("goals");
    else if (a === "goal") { current = "goals"; renderNav(); VIEWS.goals.openDetail(+b); if (c) VIEWS.goals.section = c; }
    else if (a === "peek") peek.openRecord(b, +c);
    else if (a === "newtask") { go("tasks"); setTimeout(() => taskForm.open(), 120); }
    else if (a === "edittask") { api(`/api/record?type=task&id=${b}`).then(r => taskForm.open(r.record)); }
    else if (a === "palette") {
      api("/api/search?q=" + encodeURIComponent(b)).then(r => {
        palette.open(); palette.input.value = b; palette.build(r.results, b);
      });
    }
  }, 300);
})();
