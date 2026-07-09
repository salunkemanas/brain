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
  { id: "journal",  label: "Journal",  icon: "journal",  ready: true },
  { id: "projects", label: "Projects", icon: "project", ready: true },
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
    b.innerHTML = `${icon(item.icon)}<span class="nav-item-label">${esc(item.label)}</span>` +
      (item.ready ? "" : `<span class="soon">Soon</span>`);
    // Native title tooltip — the collapsed rail's only visible content is the
    // icon, so this is the discoverability affordance (the label span is
    // still in the DOM for screen readers regardless of collapse state).
    b.title = item.ready ? item.label : "Coming in a later increment";
    if (item.id === current) b.setAttribute("aria-current", "page");
    if (!item.ready) b.disabled = true;
    else b.onclick = () => go(item.id);
    nav.appendChild(b);
  });
}

/* ---- Root sidebar collapse --------------------------------------------
   State lives on the persistent .app shell element (never re-rendered by
   go()), so it automatically survives client-side navigation between Home
   and a goal's detail page — no per-view sync needed. Only a hard reload
   requires re-reading the flag, from localStorage — same persistence
   mechanism as the nav-navigation mockup's resizable rail width. */
const SIDEBAR_COLLAPSE_KEY = "brain.sidebarCollapsed";
// Separate key for the in-goal-detail rail (VIEWS.goals.paintSplit below) —
// independent of the root sidebar so either can be collapsed on its own.
const GOAL_RAIL_COLLAPSE_KEY = "brain.goalRailCollapsed";
function initSidebarCollapse() {
  const app = $(".app");
  const btn = $("#sidebar-toggle");
  const setCollapsed = (collapsed) => {
    app.classList.toggle("nav-collapsed", collapsed);
    btn.setAttribute("aria-expanded", String(!collapsed));
    btn.title = collapsed ? "Expand sidebar" : "Collapse sidebar";
    btn.setAttribute("aria-label", collapsed ? "Expand sidebar" : "Collapse sidebar");
  };
  setCollapsed(localStorage.getItem(SIDEBAR_COLLAPSE_KEY) === "1");
  btn.onclick = () => {
    const collapsed = !app.classList.contains("nav-collapsed");
    setCollapsed(collapsed);
    localStorage.setItem(SIDEBAR_COLLAPSE_KEY, collapsed ? "1" : "0");
  };
}

function go(id) {
  const item = NAV.find(n => n.id === id);
  if (!item || !item.ready) return;
  current = id;
  fileFullPageRefresh = null; // leaving any file full page that might have been open
  renderNav();
  // Leaving whatever was on screen — if it was a goal detail with its own
  // rail collapsed, that no longer applies to .main's width once we're not
  // rendering that rail at all. paintSplit re-adds this immediately if the
  // destination is (still) a goal detail with a collapsed rail.
  $(".app").classList.remove("goal-rail-collapsed");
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
      const dailySec = homeGoalsSection(d.daily_log_goals);
      if (dailySec) root.appendChild(dailySec);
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
       <div class="gcard-body">${goalWidget(g, false)}${miniHeatmapBlock(g)}</div>`;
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
    $(".app").classList.remove("goal-rail-collapsed"); // leaving the rail behind — see go()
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
    const tablist = el("div", "g-rail-tablist");
    tablist.setAttribute("role", "tablist");
    tablist.setAttribute("aria-label", "Goal sections");
    const pane = el("div", "g-pane");

    // Independent of the root sidebar's collapse (own localStorage key) —
    // rebuilt fresh every paintSplit call (this whole pane is, unlike the
    // root shell), so the saved state is re-applied each render rather than
    // wired once at boot.
    const railToggle = el("button", "sidebar-toggle");
    railToggle.innerHTML = icon("sidebar");
    const setRailCollapsed = (collapsed) => {
      wrap.classList.toggle("rail-collapsed", collapsed);
      // .goal-split's own 1fr track already reflows correctly on its own —
      // but .main (the shell element wrapping this whole view) has its own
      // outer width cap that only knows about the root sidebar by default.
      // Bubble this rail's state up to .app too, so .main's cap can react
      // to *either* nav being collapsed (see styles.css's .main rule).
      $(".app").classList.toggle("goal-rail-collapsed", collapsed);
      railToggle.setAttribute("aria-expanded", String(!collapsed));
      const label = collapsed ? "Expand section list" : "Collapse section list";
      railToggle.title = label;
      railToggle.setAttribute("aria-label", label);
    };
    setRailCollapsed(localStorage.getItem(GOAL_RAIL_COLLAPSE_KEY) === "1");
    railToggle.onclick = () => {
      const collapsed = !wrap.classList.contains("rail-collapsed");
      setRailCollapsed(collapsed);
      localStorage.setItem(GOAL_RAIL_COLLAPSE_KEY, collapsed ? "1" : "0");
    };
    rail.appendChild(railToggle);
    rail.appendChild(tablist);

    const paintPane = () => {
      const active = sections.find(s => s.key === this.section) || sections[0];
      // Sections can either hand back static content (node/body, the common
      // case) or fully own their pane via mount() — the folder browser needs
      // the latter so its breadcrumb head can repaint itself in place as the
      // owner navigates, without re-running the tablist's own paint cycle.
      if (active.mount) {
        pane.innerHTML = "";
        active.mount(pane);
      } else {
        pane.innerHTML = `<div class="g-pane-head">${icon(active.icon, "ic")}<span>${esc(active.label)}</span></div>
          <div class="g-pane-body" role="tabpanel"></div>`;
        const body = pane.querySelector(".g-pane-body");
        if (active.node) body.appendChild(active.node);
        else body.innerHTML = active.body || "";
      }
      [...tablist.children].forEach(b => {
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
      // Native tooltip carries the count too — the collapsed rail hides the
      // count badge (no room at 56px), same discoverability pattern as the
      // root nav's collapsed icons.
      b.title = s.count ? `${s.label} · ${s.count}` : s.label;
      b.innerHTML = `${icon(s.icon, "ic")}<span class="g-rail-item-label">${esc(s.label)}</span>` +
        (s.count ? `<span class="g-rail-ct">${s.count}</span>` : "");
      b.onclick = () => { this.section = s.key; paintPane(); };
      tablist.appendChild(b);
    });

    // Roving-tabindex arrow-key navigation (WAI-ARIA tablist pattern).
    tablist.onkeydown = (e) => {
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
      e.preventDefault();
      const items = [...tablist.children];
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

/* ======================================================================
   VIEW: Projects — a portfolio. A gallery of (mostly completed) work over
   a case-study detail view. No progress bars: projects own an outcome + a
   story, not a gauge (that's Goals). Curation + narrative come from
   Projects/<folder>/case-study.md; evidence is pulled from the relations.
   Grid ↔ case-study detail, mirroring the Goals view's shape, browse-only.
   ====================================================================== */
// Monogram for a generated cover: the first token, kept whole if it's a short
// acronym ("AI"), else its initial ("B" for "Brain — …").
function projMonogram(name) {
  const first = (name || "?").trim().split(/[\s—–-]+/)[0] || "?";
  return first.length <= 2 ? first.toUpperCase() : first[0].toUpperCase();
}
// A status *marker*, not a progress bar. Curated label wins; else derived.
function projStatus(p) {
  const lbl = (p.meta && p.meta.status_label || "").trim();
  const shipped = /ship|launch|complete|done|deliver/i.test(lbl) ||
    (!lbl && (p.status === "completed"));
  if (lbl) return { label: lbl, kind: shipped ? "shipped" : "ongoing" };
  const map = { active: "Ongoing", completed: "Shipped", on_hold: "On hold", cancelled: "Shelved" };
  return { label: map[p.status] || "Ongoing", kind: p.status === "completed" ? "shipped" : "ongoing" };
}
// Generated cover — accent gradient + type kicker + big translucent monogram.
function projCover(p, { badge } = {}) {
  const m = p.meta || {};
  return `<div class="pf-cover">
    ${m.kicker ? `<span class="cover-kick">${esc(m.kicker)}</span>` : ""}
    ${badge ? `<span class="cover-badge">${esc(badge)}</span>` : ""}
    <span class="cover-mono" aria-hidden="true">${esc(projMonogram(p.name))}</span>
  </div>`;
}

VIEWS.projects = {
  mode: "grid", detailId: null, all: null, tag: "",
  onNav() { this.mode = "grid"; this.detailId = null; this.tag = ""; },

  async render(root) {
    if (this.mode === "detail" && this.detailId != null) return this.paintDetail(root, this.detailId);
    root.innerHTML = `<div class="skeleton" style="height:120px;border-radius:10px"></div>`;
    let data;
    try { data = await api("/api/projects"); }
    catch (e) {
      root.innerHTML = "";
      root.appendChild(pageHead({ eyebrow: "Portfolio", title: "Projects" }));
      root.appendChild(el("div", "card", emptyState("spark", "Couldn’t read the database", e.message)));
      return;
    }
    this.all = data.projects;
    root.innerHTML = "";
    root.appendChild(pageHead({
      eyebrow: "Portfolio", title: "Projects",
      date: this.all.length ? `${this.all.length} ${this.all.length === 1 ? "project" : "projects"} · your work, worth showing` : "",
    }));
    if (!this.all.length) {
      root.appendChild(el("div", "card", emptyState("project", "No projects yet",
        "Bodies of work — the things you build and ship — will show here as a portfolio gallery, each opening as a case study.")));
      return;
    }
    const bar = this.filterBar();
    if (bar) root.appendChild(bar);
    this.body = el("div");
    root.appendChild(this.body);
    this.paint();
  },

  filterBar() {
    const tags = [...new Set(this.all.flatMap(p => p.meta.tags || []))];
    if (!tags.length) return null;
    const bar = el("div", "pf-filters");
    const mk = (label, val) => {
      const b = el("button", "pf-filt" + (this.tag === val ? " on" : ""), esc(label));
      b.setAttribute("aria-pressed", this.tag === val);
      b.onclick = () => { this.tag = val; this.paint(); this.syncFilters(bar); };
      return b;
    };
    bar.appendChild(mk(`All · ${this.all.length}`, ""));
    tags.forEach(t => bar.appendChild(mk(t, t)));
    return bar;
  },
  syncFilters(bar) {
    [...bar.children].forEach(b => {
      const on = (b.textContent.startsWith("All") ? "" : b.textContent) === this.tag;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on);
    });
  },

  paint() {
    const list = this.tag ? this.all.filter(p => (p.meta.tags || []).includes(this.tag)) : this.all;
    this.body.innerHTML = "";
    if (!list.length) {
      this.body.appendChild(el("div", "card", emptyState("project", "Nothing tagged that",
        "No project carries this tag yet. Clear the filter to see everything.")));
      return;
    }
    const featured = list.filter(p => p.meta.featured);
    const rest = list.filter(p => !p.meta.featured);
    featured.forEach(p => this.body.appendChild(this.featureCard(p)));
    if (rest.length) {
      const grid = el("div", "pf-gal");
      rest.forEach(p => grid.appendChild(this.galCard(p)));
      this.body.appendChild(grid);
    }
  },

  featureCard(p) {
    const m = p.meta, s = projStatus(p);
    const card = el("button", `pf-feature p-${m.cover}`);
    card.innerHTML =
      projCover(p, { badge: "Featured" }) +
      `<div class="pf-fbody">
         <span class="pf-fkick">Case study</span>
         <div class="pf-ftitle">${esc(m.title || p.name)}</div>
         <p class="pf-fpitch">${esc(m.headline || p.description || "")}</p>
         ${m.outcome ? `<div class="pf-outcome"><b>Outcome</b> — ${esc(m.outcome)}</div>` : ""}
         <div class="pf-fmeta">
           <span class="smk ${s.kind}">${esc(s.label)}</span>
           ${m.role ? `<span class="pf-dot">·</span><span>${esc(m.role)}</span>` : ""}
           ${m.year ? `<span class="pf-dot">·</span><span>${esc(m.year)}</span>` : ""}
         </div>
       </div>`;
    card.onclick = () => this.openDetail(p.id);
    return card;
  },

  galCard(p) {
    const m = p.meta, s = projStatus(p);
    const card = el("button", `pf-card p-${m.cover}`);
    card.innerHTML =
      projCover(p, { badge: s.kind === "shipped" ? "Shipped" : null }) +
      `<div class="pf-body">
         <div class="pf-title">${esc(m.title || p.name)}</div>
         <p class="pf-pitch">${esc(m.headline || p.description || "")}</p>
         ${(m.tags || []).length ? `<div class="pf-tags">${m.tags.slice(0, 3).map(t => `<span class="pf-tag">${esc(t)}</span>`).join("")}</div>` : ""}
         <div class="pf-foot">
           <span class="smk ${s.kind}">${esc(s.label)}</span>
           ${m.year ? `<span class="pf-year">${esc(m.year)}</span>` : ""}
         </div>
       </div>`;
    card.onclick = () => this.openDetail(p.id);
    return card;
  },

  openDetail(id) { this.mode = "detail"; this.detailId = id; this.paintDetail($("#view"), id); },
  back() { this.mode = "grid"; this.detailId = null; this.render($("#view")); },

  async paintDetail(root, id) {
    root.innerHTML = `<div class="skeleton" style="height:220px;border-radius:10px"></div>`;
    let p;
    try { p = (await api(`/api/project?id=${id}`)).project; }
    catch (e) {
      root.innerHTML = ""; root.appendChild(this.backHead("Project"));
      root.appendChild(el("div", "card", emptyState("spark", "Couldn’t load this project", e.message)));
      return;
    }
    if (!p) {
      root.innerHTML = ""; root.appendChild(this.backHead("Project"));
      root.appendChild(el("div", "card", emptyState("project", "Not found", "This project no longer exists.")));
      return;
    }
    const m = p.meta, s = projStatus(p);
    root.innerHTML = "";
    root.appendChild(this.backHead(m.title || p.name, id));

    const page = el("div", `pf-case p-${m.cover}`);

    // Hero — cover band + title + tagline + meta strip.
    const hero = el("div", "pf-hero");
    hero.innerHTML =
      `<div class="pf-cover pf-hero-cover">
         ${m.kicker ? `<span class="cover-kick">${esc(m.kicker)}</span>` : ""}
         <span class="cover-mono" aria-hidden="true">${esc(projMonogram(p.name))}</span>
       </div>
       <div class="pf-hero-head">
         <div class="pf-hero-titlerow">
           <h2 class="pf-hero-title">${esc(m.title || p.name)}</h2>
           <span class="smk ${s.kind}">${esc(s.label)}</span>
         </div>
         ${m.headline ? `<p class="pf-hero-tag">${esc(m.headline)}</p>` : ""}
         <div class="pf-metastrip">
           ${pfMetaItem("Role", m.role)}
           ${pfMetaItem("Timeframe", m.timeframe)}
           ${pfMetaItem("Stack", m.stack)}
           ${pfMetaItem("Year", m.year)}
         </div>
       </div>`;
    page.appendChild(hero);

    // Body — story left, evidence rail right.
    const body = el("div", "pf-body2");
    body.appendChild(this.caseMain(p, m));
    body.appendChild(this.caseRail(p, m));
    page.appendChild(body);
    root.appendChild(page);
    window.scrollTo(0, 0);
  },

  backHead(title, id) {
    const h = el("div", "gd-head");
    const back = el("button", "gd-back");
    back.innerHTML = `${icon("chevronLeft", "ic")}<span>Projects</span>`;
    back.onclick = () => this.back();
    const wrap = el("div");
    wrap.appendChild(back);
    const row = el("div", "gd-head-row");
    row.innerHTML = `<h1 class="gd-title">${esc(title)}</h1>` +
      (id != null ? `<button class="btn" id="pf-refresh">${icon("refresh")}Refresh</button>` : "");
    wrap.appendChild(row);
    h.appendChild(wrap);
    const rb = wrap.querySelector("#pf-refresh");
    if (rb) rb.onclick = () => this.paintDetail($("#view"), id);
    return h;
  },

  caseMain(p, m) {
    const main = el("div", "pf-main");
    let html = "";
    // The authored case study leads with its own Overview; only fall back to the
    // DB description when there's no write-up yet (so it's never shown twice).
    if (p.case_study) html += `<div class="pf-sec"><div class="md pf-story">${mdToHtml(p.case_study)}</div></div>`;
    else {
      if (p.description) html += `<div class="pf-sec"><h4 class="pf-h4">Overview</h4><p class="pf-lede">${esc(p.description)}</p></div>`;
      html += `<div class="pf-sec">${emptyState("doc", "No write-up yet",
        "Add a case study at Projects/<folder>/case-study.md to tell this project's story — it renders here as prose.")}</div>`;
    }
    if ((p.links || []).length) {
      html += `<div class="pf-sec"><h4 class="pf-h4">Artifacts</h4><div class="pf-arts">` +
        p.links.map(l => `<div class="pf-art">${icon("doc", "ic")}<span class="pf-art-l">${esc(l.label)}</span>${l.path ? `<span class="pf-art-p">${esc(l.path)}</span>` : ""}</div>`).join("") +
        `</div></div>`;
    }
    main.innerHTML = html;
    return main;
  },

  caseRail(p, m) {
    const rail = el("div", "pf-rail");

    // At a glance
    const glance = [];
    if (p.tasks_total) glance.push(pfKv("Work", `${p.tasks_done} of ${p.tasks_total} tasks done`));
    if (p.start_date) glance.push(pfKv("Started", longDate(p.start_date)));
    if ((p.collaborators || []).length) glance.push(pfKv("Collaborators", String(p.collaborators.length)));
    const goalKvs = (p.goals || []).map(g =>
      `<div class="pf-kv"><span class="pf-k">Serves goal</span><button class="pf-goallink" data-gid="${g.id}">${esc(truncate(g.title, 30))} ${icon("arrow", "ic")}</button></div>`).join("");
    if (glance.length || goalKvs) {
      const c = el("div", "pf-railcard");
      c.innerHTML = `<h4 class="pf-h4">At a glance</h4>${glance.join("")}${goalKvs}`;
      c.querySelectorAll(".pf-goallink").forEach(b => b.onclick = () => {
        current = "goals"; renderNav();
        VIEWS.goals.openDetail(+b.dataset.gid);
      });
      rail.appendChild(c);
    }

    // Built with
    if ((p.collaborators || []).length) {
      const c = el("div", "pf-railcard");
      c.innerHTML = `<h4 class="pf-h4">Built with</h4><div class="pf-people">` +
        p.collaborators.map(person =>
          `<div class="pf-person">${avatar(person.name)}<span class="pf-who">${esc(person.name)}</span>${person.role ? `<span class="pf-role">${esc(person.role)}</span>` : ""}</div>`).join("") +
        `</div>`;
      rail.appendChild(c);
    }

    // How it unfolded
    if ((p.timeline || []).length) {
      const c = el("div", "pf-railcard");
      const items = p.timeline.map(e => {
        const [obj, verb] = (e.action || ".").split(".");
        const noun = (e.object_type || obj || "").replace(/_/g, " ");
        const when = new Date(e.occurred_at).toLocaleDateString(undefined, { month: "short", day: "numeric" });
        return `<div class="pf-tl-item"><span class="pf-tl-node"></span>
          <div class="pf-tl-body"><b>${esc(e.actor)}</b> ${esc(ACT_VERB[verb] || verb)} ${esc(noun)}${e.object_label ? ` — ${esc(truncate(e.object_label, 40))}` : ""}
          <span class="pf-tl-ts">${esc(when)}</span></div></div>`;
      }).join("");
      c.innerHTML = `<h4 class="pf-h4">How it unfolded</h4><div class="pf-tl">${items}</div>`;
      rail.appendChild(c);
    }

    return rail;
  },
};
function pfMetaItem(k, v) {
  return v ? `<div class="pf-m"><span class="pf-mk">${esc(k)}</span><span class="pf-mv">${esc(v)}</span></div>` : "";
}
function pfKv(k, v) {
  return `<div class="pf-kv"><span class="pf-k">${esc(k)}</span><span class="pf-v">${esc(v)}</span></div>`;
}

/* ======================================================================
   VIEW: Journal — an always-on composer + a River (month-grouped timeline)
   / Year in Pixels (mood calendar) switcher over one dataset. Ships from
   Owner's Inbox/Journal-Page-Design-Options.html — River is the default,
   recommended primary view; the calendar is the glance layer.
   ====================================================================== */
const JOURNAL_MOODS = ["great", "good", "neutral", "low", "rough"];
const MOOD_LABEL = { great: "Great", good: "Good", neutral: "Neutral", low: "Low", rough: "Rough" };
function moodDotStyle(mood) {
  return mood ? `background:var(--mood-${mood})` : "background:none;border:1.5px dashed var(--border-strong)";
}
function journalMonthLabel(iso) {
  return new Date(iso + "T00:00:00").toLocaleDateString(undefined, { month: "long", year: "numeric" }).toUpperCase();
}

VIEWS.journal = {
  state: { view: "river", mood: "", filter: "" },
  draft: { mood: null, text: "", tags: "" },
  all: [], projects: [], _optsLoaded: false,

  async render(root) {
    root.innerHTML = `<div class="skeleton" style="height:120px;border-radius:10px"></div>`;
    let data;
    try { data = await api("/api/journal"); }
    catch (e) {
      root.innerHTML = "";
      root.appendChild(pageHead({ eyebrow: "Workspace", title: "Journal" }));
      root.appendChild(el("div", "card", emptyState("spark", "Couldn’t read the database", e.message)));
      return;
    }
    this.all = data.entries;
    root.innerHTML = "";
    root.appendChild(pageHead({
      eyebrow: "Workspace", title: "Journal",
      date: this.all.length ? `${this.all.length} entr${this.all.length === 1 ? "y" : "ies"}` : "Daily reflections, at a glance and in the moment",
    }));
    root.appendChild(this.composer());
    this.toolbarSlot = el("div");
    root.appendChild(this.toolbarSlot);
    this.repaintToolbar();
    this.body = el("div");
    root.appendChild(this.body);
    this.paint();
    // Best-effort project list for the composer's optional link picker — the
    // composer still works fine (minus that one field) if this fails.
    if (!this._optsLoaded) {
      api("/api/task_options")
        .then(o => { this.projects = o.projects || []; this._optsLoaded = true; this.refreshComposerProjects(); })
        .catch(() => {});
    } else {
      this.refreshComposerProjects();
    }
  },

  /* ---- Composer: writing starts where you're already looking, Craft/
     Notion's daily-note move — not a "New Entry" modal. Draft state lives
     on the view object (not just the DOM) so a window-focus refresh or the
     page's own Refresh button never silently discards in-progress text. ---- */
  composer() {
    const wrap = el("div", "composer");
    const moodBtns = JOURNAL_MOODS.map(m =>
      `<button type="button" class="mood-pick${this.draft.mood === m ? " sel" : ""}" data-mood="${m}"
        style="background:var(--mood-${m})" title="${MOOD_LABEL[m]}" aria-label="${MOOD_LABEL[m]}"
        aria-pressed="${this.draft.mood === m}"></button>`).join("");
    const noMoodBtn = `<button type="button" class="mood-pick${this.draft.mood == null ? " sel" : ""}" data-mood=""
      title="No mood" aria-label="No mood" aria-pressed="${this.draft.mood == null}"
      style="background:none;border:1.5px dashed var(--border-strong);"></button>`;
    wrap.innerHTML = `
      <div class="composer-moods">
        <span class="composer-moods-label">Mood</span>${moodBtns}${noMoodBtn}
      </div>
      <textarea class="composer-input" placeholder="What’s going on today? (⌘⏎ to save)" rows="2"></textarea>
      <div class="composer-foot">
        <input class="composer-tags" placeholder="tags, comma-separated">
        <select class="composer-proj"><option value="">No project</option></select>
        <button class="btn btn-primary" id="jr-save" style="margin-left:auto;">${icon("send")}Save entry</button>
      </div>`;
    const ta = wrap.querySelector(".composer-input");
    const tagsInp = wrap.querySelector(".composer-tags");
    ta.value = this.draft.text;
    tagsInp.value = this.draft.tags;
    ta.oninput = () => { this.draft.text = ta.value; };
    tagsInp.oninput = () => { this.draft.tags = tagsInp.value; };
    wrap.querySelectorAll(".mood-pick").forEach(b => {
      b.onclick = () => {
        this.draft.mood = b.dataset.mood || null;
        wrap.querySelectorAll(".mood-pick").forEach(x => {
          const sel = x === b;
          x.classList.toggle("sel", sel);
          x.setAttribute("aria-pressed", String(sel));
        });
      };
    });
    this._projSelect = wrap.querySelector(".composer-proj");
    ta.addEventListener("keydown", (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); this.save(wrap); }
    });
    wrap.querySelector("#jr-save").onclick = () => this.save(wrap);
    return wrap;
  },
  refreshComposerProjects() {
    if (!this._projSelect) return;
    this._projSelect.innerHTML = `<option value="">No project</option>` +
      this.projects.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join("");
  },
  async save(wrap) {
    const ta = wrap.querySelector(".composer-input");
    const tagsInp = wrap.querySelector(".composer-tags");
    const text = ta.value.trim();
    if (!text) { ta.focus(); return; }
    const body = {
      content: text,
      mood: this.draft.mood || "",
      tags: tagsInp.value.trim(),
      project_id: this._projSelect && this._projSelect.value ? +this._projSelect.value : null,
    };
    const btn = wrap.querySelector("#jr-save");
    btn.disabled = true; btn.textContent = "Saving…";
    try {
      const saved = await apiWrite("/api/journal", "POST", body);
      this.all.unshift(saved);
      // Reset in place — no re-fetch, no lost scroll position, no lost focus.
      this.draft = { mood: null, text: "", tags: "" };
      ta.value = ""; tagsInp.value = "";
      wrap.querySelectorAll(".mood-pick").forEach(x => { x.classList.remove("sel"); x.setAttribute("aria-pressed", "false"); });
      if (this._projSelect) this._projSelect.value = "";
      btn.disabled = false; btn.innerHTML = `${icon("send")}Save entry`;
      this.paint();
      toast.show("Entry saved", "success");
    } catch (e) {
      btn.disabled = false; btn.innerHTML = `${icon("send")}Save entry`;
      toast.show(e.message, "error");
    }
  },

  repaintToolbar() {
    this.toolbarSlot.innerHTML = "";
    this.toolbarSlot.appendChild(this.toolbar());
  },
  toolbar() {
    const bar = el("div", "toolbar");
    const viewSeg = el("div", "seg");
    [["river", "River"], ["calendar", "Year in Pixels"]].forEach(([val, label]) => {
      const b = el("button", null, label);
      b.setAttribute("aria-pressed", String(this.state.view === val));
      b.onclick = () => { this.state.view = val; this.repaintToolbar(); this.paint(); };
      viewSeg.appendChild(b);
    });
    bar.appendChild(viewSeg);

    if (this.state.view === "river") {
      const moodSeg = el("div", "seg");
      [["", "All moods"], ...JOURNAL_MOODS.map(m => [m, MOOD_LABEL[m]])].forEach(([val, label]) => {
        const b = el("button", null, label);
        b.setAttribute("aria-pressed", String(this.state.mood === val));
        b.onclick = () => { this.state.mood = val; this.repaintToolbar(); this.paint(); };
        moodSeg.appendChild(b);
      });
      bar.appendChild(moodSeg);

      const input = el("input", "filter-input");
      input.placeholder = "Filter by text or tag…";
      input.value = this.state.filter;
      input.oninput = () => { this.state.filter = input.value; this.paint(); };
      bar.appendChild(input);
    }
    return bar;
  },

  paint() {
    this.body.innerHTML = "";
    if (!this.all.length) {
      this.body.appendChild(el("div", "card", emptyState("journal", "No entries yet",
        "Write your first entry above — it’ll show up here immediately.")));
      return;
    }
    if (this.state.view === "calendar") {
      this.body.appendChild(this.calendarView());
      return;
    }
    let rows = this.all;
    if (this.state.mood) rows = rows.filter(e => e.mood === this.state.mood);
    const f = this.state.filter.trim().toLowerCase();
    if (f) rows = rows.filter(e => (e.title || "").toLowerCase().includes(f) ||
      (e.content || "").toLowerCase().includes(f) || (e.tags || "").toLowerCase().includes(f));
    if (!rows.length) {
      this.body.appendChild(el("div", "card", emptyState("journal", "No matching entries",
        "Nothing matches this filter. Try a different mood, or clear the filter.")));
      return;
    }
    this.body.appendChild(this.river(rows));
  },

  /* ---- River: month-grouped timeline, mood-colored rail dot standing in
     for the Activity feed's actor avatar. Content is the headline when
     there's no title (most real entries have none) — never "Untitled." ---- */
  river(rows) {
    const card = el("div", "river");
    let lastMonth = null, bodyEl = null;
    rows.forEach(e => {
      const m = journalMonthLabel(e.entry_date);
      if (m !== lastMonth) {
        card.appendChild(el("div", "river-month", esc(m)));
        bodyEl = el("div", "river-body");
        card.appendChild(bodyEl);
        lastMonth = m;
      }
      bodyEl.appendChild(this.riverRow(e));
    });
    return card;
  },
  riverRow(e) {
    const row = el("div", "river-row");
    row.tabIndex = 0;
    row.setAttribute("role", "button");
    row.title = "Open entry";
    const tags = (e.tags || "").split(",").map(s => s.trim()).filter(Boolean);
    const heading = e.title
      ? `<div class="river-top"><span class="river-date">${esc(shortDate(e.entry_date))}</span><span class="river-title">${esc(e.title)}</span></div>
         <div class="river-quote">${esc(e.content)}</div>`
      : `<div class="river-top"><span class="river-date">${esc(shortDate(e.entry_date))}</span></div>
         <div class="river-quote as-title">${esc(e.content)}</div>`;
    row.innerHTML =
      `<span class="river-rail"><span class="river-dot" style="${moodDotStyle(e.mood)}"></span></span>
       <span class="river-main">${heading}
         <div class="river-tagrow">
           ${e.project_id ? `<button class="jr-projchip" data-pid="${e.project_id}">${icon("project", "ic")}${esc(e.project_name || "Project")}</button>` : ""}
           ${tags.map(t => `<span class="tag">${esc(t)}</span>`).join("")}
         </div>
       </span>`;
    row.onclick = () => peek.openRecord("journal", e.id);
    row.onkeydown = (ev) => {
      if (ev.target !== row) return; // let the nested project-chip button handle its own keys
      if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); peek.openRecord("journal", e.id); }
    };
    const projBtn = row.querySelector(".jr-projchip");
    if (projBtn) projBtn.onclick = (ev) => { ev.stopPropagation(); peek.openRecord("project", +projBtn.dataset.pid); };
    return row;
  },

  /* ---- Year in Pixels: a full-year mood grid, 12 month-rows × up to 31
     days — Daylio's move, drawn with the app's own 5-step mood ramp. Real
     entries only; a day with no logged mood reads as the same quiet
     "nothing" as a not-yet-arrived future day, by design. ---- */
  calendarView() {
    const wrap = el("div", "yip-wrap");
    const year = new Date().getFullYear();
    const dayMood = this.moodByDate();
    const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    let html = "";
    for (let m = 0; m < 12; m++) {
      const dim = new Date(year, m + 1, 0).getDate();
      html += `<div class="yip-row"><span class="yip-mlabel">${MONTHS[m]}</span>`;
      for (let d = 1; d <= 31; d++) {
        if (d > dim) { html += `<span class="yip-cell blank"></span>`; continue; }
        const key = `${year}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
        const mood = dayMood.get(key);
        const style = mood ? `background:var(--mood-${mood})` : "";
        html += `<button type="button" class="yip-cell" style="${style}" data-date="${key}"
          aria-label="${key}${mood ? ", " + MOOD_LABEL[mood] : ", not logged"}"></button>`;
      }
      html += `</div>`;
    }
    const grid = el("div", null, html);
    wrap.appendChild(grid);
    const legend = el("div", "yip-legend");
    legend.innerHTML = JOURNAL_MOODS.map(m => `<span><i class="sw" style="background:var(--mood-${m})"></i>${MOOD_LABEL[m]}</span>`).join("") +
      `<span><i class="sw" style="background:var(--surface-active);border:1px solid var(--border);"></i>Not logged</span>`;
    wrap.appendChild(legend);
    const detail = el("div", "yip-detail", "Click a day to see what’s logged.");
    wrap.appendChild(detail);

    // Hover popup — a quick glance at the day's entries (mood + a truncated
    // line each, e.g. "Ran 3 kms in ~30 mins but also ate unhealthy") without
    // needing a click. Click still drives the persistent, clickable-into-peek
    // panel below; this is the fast, ephemeral read on top of it. Wired on
    // focus too (not just mouse), same content — cheap, and it means keyboard
    // tabbing gets the same glance a hovering mouse does, not just click.
    const tip = el("div", "yip-tip");
    tip.setAttribute("aria-hidden", "true");
    wrap.appendChild(tip);
    grid.querySelectorAll(".yip-cell:not(.blank)").forEach(cell => {
      cell.onclick = () => this.showDayDetail(cell.dataset.date, detail);
      cell.addEventListener("mouseenter", () => this.showDayTip(cell, tip));
      cell.addEventListener("mouseleave", () => tip.classList.remove("show"));
      cell.addEventListener("focus", () => this.showDayTip(cell, tip));
      cell.addEventListener("blur", () => tip.classList.remove("show"));
    });
    return wrap;
  },
  // Popup content + position for one cell — entries regardless of whether the
  // cell itself carries a color (a moodless-only day still has real content
  // worth surfacing on hover, it just doesn't tint the cell — see moodByDate).
  showDayTip(cell, tip) {
    const date = cell.dataset.date;
    const entries = this.all.filter(e => e.entry_date === date);
    if (!entries.length) { tip.classList.remove("show"); return; }
    const nice = new Date(date + "T00:00:00").toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
    const rows = entries.map(e => {
      const moodBit = e.mood ? `<span class="yip-tip-mood" style="color:var(--mood-${e.mood})">${esc(MOOD_LABEL[e.mood])}</span>` : "";
      return `<div class="yip-tip-row">${moodBit}<span class="yip-tip-txt">${esc(truncate(e.title || e.content, 72))}</span></div>`;
    }).join("");
    tip.innerHTML = `<div class="yip-tip-date">${esc(nice)}</div>${rows}`;
    tip.classList.add("show");
    // Fixed positioning off the cell's own viewport rect — centered above by
    // default, flipped below if that would run off the top of the window.
    const r = cell.getBoundingClientRect();
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    let left = r.left + r.width / 2 - tw / 2;
    left = Math.max(8, Math.min(left, window.innerWidth - tw - 8));
    let top = r.top - th - 8;
    if (top < 8) top = r.bottom + 8;
    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(top)}px`;
  },
  // Last-entry-with-a-mood wins per day (ascending by created_at), so a
  // same-day entry logged with no mood never blanks out an earlier one that
  // had a real mood — matches the real Jul 5 case (two entries, one moodless).
  moodByDate() {
    const map = new Map();
    this.all.slice()
      .sort((a, b) => (a.created_at || "").localeCompare(b.created_at || ""))
      .forEach(e => { if (e.mood) map.set(e.entry_date, e.mood); });
    return map;
  },
  showDayDetail(date, detail) {
    const entries = this.all.filter(e => e.entry_date === date);
    const nice = new Date(date + "T00:00:00").toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
    if (!entries.length) { detail.innerHTML = `<b>${esc(nice)}</b> — not logged.`; return; }
    detail.innerHTML = `<b>${esc(nice)}</b>` + entries.map(e =>
      `<button type="button" class="yip-entry" data-id="${e.id}">${esc(truncate(e.title || e.content, 90))}</button>`).join("");
    detail.querySelectorAll(".yip-entry").forEach(b => {
      b.onclick = () => peek.openRecord("journal", +b.dataset.id);
    });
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
  // Daily-log heatmap + activity list — general capability on any metric-type
  // goal (the progress_type this behavioral log extends), not one goal id.
  if (g.progress_type === "metric") {
    const yearWrap = el("div");
    yearWrap.innerHTML = `<div class="gd-daily-head">Daily signal</div>`;
    yearWrap.appendChild(ghYearCard(g.daily_logs));
    ov.appendChild(yearWrap);

    const listWrap = el("div", "gd-daily-list");
    listWrap.innerHTML = `<div class="gd-daily-head">Last 7 days</div>${dailyLogList(g.daily_logs)}`;
    ov.appendChild(listWrap);
  }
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
    sections.push({ key: "metrics", label: "Metrics", icon: "target", count: mt.length, node: metricsTabNode(g, p) });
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
    const browser = buildFolderBrowser(g.id, g.docs, g.title);
    sections.push({ key: "folder", label: "Folder", icon: "folder", count: countDocFiles(g.docs), mount: browser.mount });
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

/* ======================================================================
   Daily-log heatmap + last-7-days activity list — a general capability on
   any `metric`-type goal (the progress_type this behavioral log extends),
   not hardcoded to one goal id. Both views read `goal.daily_logs` (the
   goal's full goal_daily_logs history, however sparse) and derive a 0–4
   "signal strength" per day: how many of {gym, ran, ate_clean, rest_day}
   were true. A rest day counts as a pass, exactly like a workout — one of
   four signals, not a miss. No row, and a row where every signal is false,
   both render as level 0: GitHub's own rule is color marks positive signal
   only, so "no data yet" and "a quiet day" read as the same shade of
   nothing at this glance layer. "Grey reads as early, never broken."
   ====================================================================== */
function dailyLogMap(logs) {
  const m = new Map();
  (logs || []).forEach(r => m.set(r.log_date, r));
  return m;
}
function dayLevel(row) {
  if (!row) return 0;
  return [row.gym, row.ran, row.ate_clean, row.rest_day].filter(v => v === 1).length;
}
function isoDaysAgo(n) {
  const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - n);
  return localDayKey(d);
}
function truncate(s, n) {
  s = String(s || "").trim();
  return s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s;
}
function ghCellHtml(level, dateIso) {
  const lvl = Math.min(4, level || 0);
  const title = dateIso ? `${lvl ? lvl + " of 4 signals" : "No signal logged"} · ${esc(shortDate(dateIso))}` : "";
  return `<span class="gh-cell"${lvl ? ` data-lvl="${lvl}"` : ""}${title ? ` title="${title}"` : ""}></span>`;
}

// Compact strip — Home's mini widget. Oldest on the left, today on the
// right, matching GitHub's own read direction. Reports its own total so the
// caller can show an honest "nothing logged yet" caption instead of a mute
// strip with no explanation.
function ghStrip(logs, days) {
  const map = dailyLogMap(logs);
  let total = 0;
  const cells = [];
  for (let i = days - 1; i >= 0; i--) {
    const iso = isoDaysAgo(i);
    const lvl = dayLevel(map.get(iso));
    if (lvl) total++;
    cells.push(ghCellHtml(lvl, iso));
  }
  return { html: `<div class="gh-strip">${cells.join("")}</div>`, total };
}

// Full calendar-year grid — GitHub's own contribution-graph treatment:
// Sunday-start weeks, a month label on the week containing that month's
// 1st, sparse Mon/Wed/Fri day labels, cells invisible until real signal.
function ghYearCard(logs, year) {
  year = year || new Date().getFullYear();
  const map = dailyLogMap(logs);
  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const cur = new Date(year, 0, 1);
  cur.setDate(cur.getDate() - cur.getDay()); // back up to the Sunday on/before Jan 1
  const todayKey = localDayKey(new Date());
  let total = 0, weekIndex = 0, todayWeek = -1;
  const weekCols = [], monthLabels = [];
  while (true) {
    const cellsHtml = [];
    let monthAt = null;
    for (let d = 0; d < 7; d++) {
      const inYear = cur.getFullYear() === year;
      if (inYear) {
        const iso = localDayKey(cur);
        const lvl = dayLevel(map.get(iso));
        if (lvl) total++;
        if (cur.getDate() === 1) monthAt = monthNames[cur.getMonth()];
        if (iso === todayKey) todayWeek = weekIndex;
        cellsHtml.push(ghCellHtml(lvl, iso));
      } else {
        cellsHtml.push(`<span class="gh-cell" style="visibility:hidden"></span>`);
      }
      cur.setDate(cur.getDate() + 1);
    }
    weekCols.push(`<div class="gh-week">${cellsHtml.join("")}</div>`);
    if (monthAt) monthLabels.push({ i: weekIndex, text: monthAt });
    weekIndex++;
    if (cur.getFullYear() > year) break;
  }
  const monthsHtml = Array.from({ length: weekIndex }, (_, i) =>
    `<span>${esc((monthLabels.find(ml => ml.i === i) || {}).text || "")}</span>`).join("");

  const card = el("div", "ghcard");
  card.innerHTML = `
    <div class="ghcard-head">
      <div class="ghcard-title">${total} day${total === 1 ? "" : "s"} tracked in ${year}</div>
    </div>
    <div class="gh-scroll">
      <div class="gh-months">${monthsHtml}</div>
      <div class="gh-body">
        <div class="gh-daylabels"><span></span><span>Mon</span><span></span><span>Wed</span><span></span><span>Fri</span><span></span></div>
        <div class="gh-weeks">${weekCols.join("")}</div>
      </div>
    </div>
    <div class="ghcard-foot">
      <span class="gh-help">Each cell is a day — it lights up once gym, a run, clean eating, or a rest day is logged.</span>
      <div class="gh-legend">Less
        <span class="gh-cell" data-lvl="1"></span><span class="gh-cell" data-lvl="2"></span>
        <span class="gh-cell" data-lvl="3"></span><span class="gh-cell" data-lvl="4"></span>
      More</div>
    </div>`;
  // Open scrolled to "today" (with a little empty future in view) rather
  // than defaulting to the far edge, which for a Jan–Dec grid would be a
  // wall of hidden/blank December.
  requestAnimationFrame(() => {
    const scroller = card.querySelector(".gh-scroll");
    if (scroller && todayWeek >= 0) {
      const cellStep = 14; // 11px cell + 3px gap — matches .gh-weeks/.gh-months
      scroller.scrollLeft = Math.max(0, todayWeek * cellStep - scroller.clientWidth + 160);
    }
  });
  return card;
}

// Last-7-days activity list — most recent day first, one row per day.
function dailyLogRowHtml(iso, row, isToday) {
  const lvl = dayLevel(row);
  const parts = [];
  if (row) {
    if (row.gym) parts.push("Gym");
    if (row.ran) parts.push(row.distance_km != null ? `Ran ${fmtNum(row.distance_km)} km` : "Ran");
    if (row.rest_day) parts.push("Rest day");
    if (row.ate_clean === 1) parts.push("Ate clean");
    else if (row.ate_clean === 0) parts.push("Off plan");
  }
  const text = parts.length ? parts.join(" · ")
    : row ? (row.note ? truncate(row.note, 64) : "Logged · no signal")
    : (isToday ? "Not logged yet" : "Not logged");
  const muted = !parts.length;
  const title = row && row.note ? esc(row.note) : "";
  return `<div class="act7-row"${title ? ` title="${title}"` : ""}>
    ${ghCellHtml(lvl, row ? iso : null)}
    <span class="act7-date">${esc(relDay(iso))}</span>
    <span class="act7-text${muted ? " muted" : ""}">${esc(text)}</span></div>`;
}
// mode: "days" (default) — a fixed calendar-day window, one row per day
// including "Not logged" placeholders for days with no goal_daily_logs row.
// This is Overview's 7-day-glance shape and its Home-card caller; unchanged.
// mode: "activities" — the N most recently *logged* rows only (real
// goal_daily_logs entries, however sparse the signal), no calendar padding
// and no placeholder rows. Used by the Metrics tab's "last 7 activities" list.
function dailyLogList(logs, count = 7, mode = "days") {
  const todayKey = localDayKey(new Date());
  if (mode === "activities") {
    const rows = (logs || [])
      .filter(r => r && r.log_date)
      .slice()
      .sort((a, b) => (a.log_date < b.log_date ? 1 : a.log_date > b.log_date ? -1 : 0))
      .slice(0, count);
    if (!rows.length) {
      return promptRow("No activity logged yet", "Once a day is logged here, the most recent ones show up in this list.");
    }
    const rowsHtml = rows.map(r => dailyLogRowHtml(r.log_date, r, r.log_date === todayKey));
    return `<div class="act7-list">${rowsHtml.join("")}</div>`;
  }
  const map = dailyLogMap(logs);
  const rowsHtml = [];
  for (let i = 0; i < count; i++) {
    const iso = isoDaysAgo(i);
    rowsHtml.push(dailyLogRowHtml(iso, map.get(iso), iso === todayKey));
  }
  return `<div class="act7-list">${rowsHtml.join("")}</div>`;
}

/* ======================================================================
   Weekly mileage — Strava-style line chart, Metrics-tab hero. Sums
   goal_daily_logs.distance_km by Sunday-start week (matching the heatmap's
   own week convention) over the last 12 weeks. Sparse-by-construction: with
   one real logged run, 11 of 12 points sit at the zero baseline and the
   current week's point is the only one with signal — that's the honest
   read, not a bug (see the "don't fabricate history" note this shipped with).
   ====================================================================== */
function isoWeekStart(d) {
  const s = new Date(d); s.setHours(0, 0, 0, 0); s.setDate(s.getDate() - s.getDay());
  return s;
}
// Weekly (gym-style) rollup for the last N Sunday-start weeks, oldest first,
// current (still-counting) week last — same read direction as the heatmap.
function weeklyMileage(logs, weeksCount) {
  const map = dailyLogMap(logs);
  const curWeekStart = isoWeekStart(new Date());
  const out = [];
  for (let w = weeksCount - 1; w >= 0; w--) {
    const start = new Date(curWeekStart); start.setDate(start.getDate() - w * 7);
    let km = 0, sessions = 0;
    for (let d = 0; d < 7; d++) {
      const day = new Date(start); day.setDate(day.getDate() + d);
      const row = map.get(localDayKey(day));
      if (row && row.ran === 1) { sessions++; if (row.distance_km != null) km += row.distance_km; }
    }
    out.push({ start, km, sessions });
  }
  return out;
}
// Short month label if this week's span crosses a month's 1st — used both as
// a subtle gridline anchor and the x-axis tick, same convention as the
// full-year heatmap's own month labels.
function weekMonthLabel(weekStart) {
  for (let i = 0; i < 7; i++) {
    const d = new Date(weekStart); d.setDate(d.getDate() + i);
    if (d.getDate() === 1) return d.toLocaleDateString(undefined, { month: "short" }).toUpperCase();
  }
  return null;
}
function weekRangeLabel(start) {
  const end = new Date(start); end.setDate(end.getDate() + 6);
  const fmt = d => d.toLocaleDateString(undefined, { month: "short", day: "numeric" }).toUpperCase();
  return `${fmt(start)} – ${fmt(end)}`;
}
// Round a chart max up to a clean 1/2/5/10× step — never a jagged axis top.
function niceMax(v) {
  if (!v || v <= 0) return 5;
  const magnitude = Math.pow(10, Math.floor(Math.log10(v)));
  const residual = v / magnitude;
  const step = residual <= 1 ? 1 : residual <= 2 ? 2 : residual <= 5 ? 5 : 10;
  return step * magnitude;
}
function mileageSvg(weeks) {
  const VBW = 600, VBH = 140, padTop = 14, padBottom = 10;
  const n = weeks.length;
  const vals = weeks.map(w => w.km);
  const max = niceMax(Math.max(...vals, 0) * 1.15);
  const stepX = n > 1 ? VBW / (n - 1) : 0;
  const plotH = VBH - padTop - padBottom;
  const pts = vals.map((v, i) => ({ x: i * stepX, y: padTop + (1 - v / max) * plotH }));
  let grid = "";
  weeks.forEach((w, i) => {
    if (!weekMonthLabel(w.start)) return;
    const p = pts[i];
    grid += `<line x1="${p.x.toFixed(1)}" y1="${padTop}" x2="${p.x.toFixed(1)}" y2="${(VBH - padBottom).toFixed(1)}" stroke="var(--border)" stroke-width="1" opacity=".5"/>`;
  });
  const polyStr = pts.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const areaPath = `M${pts[0].x.toFixed(1)},${(VBH - padBottom).toFixed(1)} L${pts.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" L")} L${pts[pts.length - 1].x.toFixed(1)},${(VBH - padBottom).toFixed(1)} Z`;
  // Three separate layers per point, in paint order: a hover "halo" (the same
  // solid+glow language the current week gets permanently, replayed transiently
  // on hover), the small visible dot, then an oversized invisible hit-target on
  // top — hovering anywhere near a point (not just its 3px dot) fires the tip.
  let halos = "", dots = "", hits = "";
  pts.forEach((p, i) => {
    const w = weeks[i];
    const isCur = i === pts.length - 1;
    const cx = p.x.toFixed(1), cy = p.y.toFixed(1);
    const label = `${weekRangeLabel(w.start)} · ${fmtNum(w.km)} km${w.sessions ? " · " + w.sessions + " session" + (w.sessions === 1 ? "" : "s") : ""}${isCur ? " · still counting" : ""}`;
    if (isCur) {
      halos += `<circle cx="${cx}" cy="${cy}" r="13" fill="var(--mileage-orange)" opacity=".22"/>`;
      halos += `<circle class="mg-halo" data-i="${i}" cx="${cx}" cy="${cy}" r="13" fill="var(--mileage-orange)"/>`;
      dots += `<circle class="mg-dot" data-i="${i}" cx="${cx}" cy="${cy}" r="4.5" fill="var(--mileage-orange)"/>`;
    } else {
      halos += `<circle class="mg-halo" data-i="${i}" cx="${cx}" cy="${cy}" r="13" fill="var(--mileage-orange)"/>`;
      dots += `<circle class="mg-dot" data-i="${i}" cx="${cx}" cy="${cy}" r="3" fill="var(--surface)" stroke="var(--mileage-orange)" stroke-width="1.6"/>`;
    }
    hits += `<circle class="mg-hit" data-i="${i}" data-range="${esc(weekRangeLabel(w.start))}" data-km="${esc(fmtNum(w.km))}" cx="${cx}" cy="${cy}" r="15" fill="transparent"><title>${esc(label)}</title></circle>`;
  });
  const gradId = "mg-mileage-" + Math.random().toString(36).slice(2, 8);
  return `<svg viewBox="0 0 ${VBW} ${VBH}" role="img" aria-label="Weekly running mileage, last ${n} weeks">
    <defs><linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="var(--mileage-orange)" stop-opacity=".30"/>
      <stop offset="1" stop-color="var(--mileage-orange)" stop-opacity="0"/>
    </linearGradient></defs>
    ${grid}
    <path d="${areaPath}" fill="url(#${gradId})"/>
    <polyline points="${polyStr}" fill="none" stroke="var(--mileage-orange)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
    ${halos}
    ${dots}
    ${hits}
  </svg>`;
}
// Wires per-point hover interaction onto a rendered mileageSvg(): shows a
// positioned tooltip (date range + distance, same framing as the card's own
// stat row) and toggles the "on" state that re-triggers the current-week
// point's own solid+glow treatment for whichever point is under the cursor.
// Mouse-only (mouseenter/mouseleave) by design — matches the Activity feed's
// own hover-tooltip pattern (native title + no keyboard path) rather than
// inventing a richer a11y contract for one chart.
function wireMileageHover(card) {
  const plot = card.querySelector(".stravacard-plot");
  const svg = plot && plot.querySelector("svg");
  if (!plot || !svg) return;
  const VBW = 600, VBH = 140;
  const tip = el("div", "chart-tip");
  tip.setAttribute("aria-hidden", "true");
  plot.appendChild(tip);
  const setOn = (i) => {
    svg.querySelectorAll(".mg-halo, .mg-dot").forEach(node => {
      node.classList.toggle("on", node.dataset.i === i);
    });
  };
  const show = (hit) => {
    setOn(hit.dataset.i);
    tip.innerHTML = `<span class="chart-tip-range">${esc(hit.dataset.range)}</span><span class="chart-tip-dot">·</span><span class="chart-tip-val">${esc(hit.dataset.km)} km</span>`;
    tip.classList.add("show");
    const cx = parseFloat(hit.getAttribute("cx")), cy = parseFloat(hit.getAttribute("cy"));
    const pw = plot.clientWidth || VBW, ph = plot.clientHeight || VBH;
    const px = (cx / VBW) * pw, py = (cy / VBH) * ph;
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    let left = Math.max(6, Math.min(px - tw / 2, pw - tw - 6));
    let top = py - th - 12;
    if (top < 2) top = py + 16; // flip below if the card's too short above (rare)
    tip.style.left = left + "px";
    tip.style.top = top + "px";
  };
  const hide = () => { tip.classList.remove("show"); setOn(null); };
  svg.querySelectorAll(".mg-hit").forEach(hit => {
    hit.addEventListener("mouseenter", () => show(hit));
    hit.addEventListener("mouseleave", hide);
  });
  plot.addEventListener("mouseleave", hide);
}
function mileageXLabels(weeks) {
  const n = weeks.length;
  const labels = [];
  weeks.forEach((w, i) => { const m = weekMonthLabel(w.start); if (m) labels.push({ i, text: m }); });
  return labels.map(l => `<span style="left:${n <= 1 ? 0 : (l.i / (n - 1)) * 100}%">${esc(l.text)}</span>`).join("");
}
// The Strava-style card itself — a DOM node (not a string) since it composes
// a chart + stat row, matching ghYearCard's own return convention. Falls back
// to the same honest "no runs yet" prompt as every other ungraphable metric
// rather than rendering a flat, meaningless line at zero.
function mileageCard(logs) {
  const hasAnyRun = (logs || []).some(r => r.ran === 1 || r.distance_km != null);
  if (!hasAnyRun) {
    return el("div", null, promptRow("No runs logged yet", "Weekly distance will chart here once you log a few runs."));
  }
  const weeks = weeklyMileage(logs, 12);
  const cur = weeks[weeks.length - 1];
  const avg = cur.sessions ? cur.km / cur.sessions : 0;
  const card = el("div", "stravacard");
  card.innerHTML = `
    <div class="stravacard-eyebrow">This week</div>
    <div class="stravacard-head">${esc(weekRangeLabel(cur.start))}</div>
    <div class="stravacard-stats">
      <div class="stravacard-stat"><span class="k">Distance</span><span class="v">${fmtNum(cur.km)} km</span></div>
      <div class="stravacard-stat"><span class="k">Sessions</span><span class="v">${cur.sessions}</span></div>
      <div class="stravacard-stat"><span class="k">Avg / run</span><span class="v">${cur.sessions ? fmtNum(avg) + " km" : "—"}</span></div>
    </div>
    <div class="stravacard-section">Last ${weeks.length} weeks</div>
    <div class="stravacard-plot" style="height:140px;">${mileageSvg(weeks)}</div>
    <div class="stravacard-xlabels">${mileageXLabels(weeks)}</div>`;
  wireMileageHover(card);
  return card;
}

/* Metrics tab — two-column layout (mileage chart left, Activity feed right),
   with the existing target-metric bars + habit rings kept as a "vitals" strip
   up top. General on any metric-type goal (distance_km/ran/gym/etc are all
   schema-generic goal_daily_logs columns), not hardcoded to one goal id. */
function metricsTabNode(g, p) {
  const wrap = el("div", "gd-metrics-tab");
  wrap.innerHTML = `<div class="gd-metrics-top">${metricWidget(p, true)}</div>`;
  const cols = el("div", "gd-metrics-cols");
  const activity = el("div", "gd-metrics-activity");
  activity.innerHTML = `<div class="gd-daily-head">Last 7 activities</div>
    <div class="gd-metrics-activity-scroll">${dailyLogList(g.daily_logs, 7, "activities")}</div>`;
  const chart = el("div", "gd-metrics-chart");
  chart.appendChild(mileageCard(g.daily_logs));
  cols.appendChild(chart);
  cols.appendChild(activity);
  wrap.appendChild(cols);
  return wrap;
}

// Mini 14-day heatmap strip appended to the Goals-grid card and the Home
// card (only) — same eligibility rule (metric-type goals) and same .gh-cell
// language as everywhere else this behavioral log shows up. Deliberately NOT
// folded into goalWidget()/metricWidget() itself: that shared widget also
// renders inside the goal detail page's Overview compact-progress block,
// which already carries its own full-year heatmap + 7-day list — stacking
// a second, redundant strip in there would be noise, not signal.
function miniHeatmapBlock(g) {
  if (g.progress_type !== "metric") return "";
  const strip = ghStrip(g.daily_logs, 14);
  return `<div class="gh-mini">
    <div class="gh-mini-label">Last 14 days</div>
    ${strip.html}
    ${strip.total === 0 ? `<div class="gh-mini-empty">No days logged yet</div>` : ""}
  </div>`;
}

/* ---- Folder docs: breadcrumb drill-down browser + tiny zero-dep
   markdown → HTML renderer -------------------------------------------------
   `g.docs` is a tree (server.py's list_goal_docs walks the goal's on-disk
   folder to arbitrary depth): each node is {type:"file", file, title} or
   {type:"folder", name, path, children}. `file`/`path` are "/"-joined paths
   relative to the goal's folder (e.g. "Prep Materials/Notes/Product Design.md"),
   which the existing GET/PUT /api/goal/doc?file= endpoints already accept as-is.

   buildFolderBrowser renders one level of the tree at a time — a Finder-style
   drill-down, not an ever-expanding accordion: folder rows navigate *into*
   the folder (breadcrumb grows) instead of unfolding their children inline.
   File rows still render via the unchanged docBlock (inline expand + Edit —
   editing a file is a leaf action, not a navigation). The current path lives
   in this closure, so it survives switching to another rail tab and back for
   as long as this goal detail stays open; a fresh paintDetail (goal switch /
   Refresh) rebuilds the browser fresh at the root. A folder shows up as soon
   as it exists on disk, even before it has any .md content — stepping into
   an empty one shows a prompt instead of nothing, rather than the folder
   itself being hidden until it's populated. */
function countDocFiles(nodes) {
  let n = 0;
  for (const node of nodes || []) n += node.type === "folder" ? countDocFiles(node.children) : 1;
  return n;
}
function buildFolderBrowser(goalId, docs, goalTitle) {
  let path = [];   // folder names from root, in navigation order
  let paneEl = null;

  // Resolve the current path against the (possibly stale, if the tree
  // changed underneath) tree — falls back to root rather than throwing.
  function levelAt(p) {
    let level = docs;
    for (const name of p) {
      const found = level.find(n => n.type === "folder" && n.name === name);
      if (!found) return docs;
      level = found.children;
    }
    return level;
  }
  function go(next) { path = next; render(); }

  function crumbs() {
    const head = el("div", "g-pane-head folder-crumbs");
    const atRoot = path.length === 0;
    const home = el(atRoot ? "span" : "button", "crumb crumb-home" + (atRoot ? " is-current" : ""));
    home.innerHTML = `${icon("home", "ic")}<span>Root</span>`;
    if (atRoot) home.setAttribute("aria-current", "page");
    else home.onclick = () => go([]);
    head.appendChild(home);
    path.forEach((name, i) => {
      head.appendChild(el("span", "crumb-sep", "/"));
      const isLast = i === path.length - 1;
      const seg = el(isLast ? "span" : "button", "crumb" + (isLast ? " is-current" : ""), esc(name));
      if (isLast) seg.setAttribute("aria-current", "page");
      else seg.onclick = () => go(path.slice(0, i + 1));
      head.appendChild(seg);
    });
    return head;
  }

  // Folder rows navigate (no inline expand, no Edit — only files are
  // editable); file rows are the existing, unchanged docBlock.
  function row(node) {
    if (node.type !== "folder") return docBlock(goalId, node, false, goalTitle);
    const r = el("div", "folder-row");
    r.tabIndex = 0;
    r.setAttribute("role", "button");
    const count = countDocFiles(node.children);
    r.innerHTML = `${icon("folder", "ic")}<span class="doc-title">${esc(node.name)}</span>
      <span class="docfolder-count">${count ? `${count} file${count === 1 ? "" : "s"}` : "Empty"}</span>
      ${icon("chevron", "ic doc-chev")}`;
    const enter = () => go([...path, node.name]);
    r.onclick = enter;
    r.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); enter(); } };
    return r;
  }

  function render() {
    if (!paneEl) return;
    paneEl.innerHTML = "";
    paneEl.appendChild(crumbs());
    const body = el("div", "g-pane-body");
    body.setAttribute("role", "tabpanel");
    const items = levelAt(path);
    if (!items.length) {
      body.innerHTML = promptRow("Nothing here yet", "Add a .md file to this folder on disk, then refresh — it'll show up here.");
    } else {
      const list = el("div", "gd-docs");
      items.forEach(n => list.appendChild(row(n)));
      body.appendChild(list);
    }
    paneEl.appendChild(body);
  }

  return { mount(pane) { paneEl = pane; render(); } };
}

/* Read + edit a single markdown file. The raw markdown fetched once from
   GET /api/goal/doc is cached in `raw` (this closure) so Edit can seed a
   <textarea> without a second round-trip, and Cancel can revert to it
   without re-fetching. */
function docBlock(goalId, doc, open, goalTitle) {
  const block = el("div", "docitem" + (open ? " open" : ""));
  // A div (not a button) so a real nested <button> (Edit) stays valid HTML —
  // same reasoning as taskRow's status toggle.
  const head = el("div", "doc-head");
  head.tabIndex = 0;
  head.setAttribute("role", "button");
  head.innerHTML = `${icon("doc", "ic")}<span class="doc-title">${esc(doc.title)}</span>
    <span class="doc-file">${esc(doc.file)}</span>
    <button class="icon-btn doc-edit-btn" title="Edit" aria-label="Edit ${esc(doc.file)}">${icon("edit", "ic")}</button>
    <button class="icon-btn doc-more-btn" title="More options" aria-haspopup="menu" aria-label="More options for ${esc(doc.file)}">${icon("moreH", "ic")}</button>
    ${icon("chevron", "ic doc-chev")}`;
  const body = el("div", "doc-body");
  const editBtn = head.querySelector(".doc-edit-btn");
  const moreBtn = head.querySelector(".doc-more-btn");
  // "…" menu — Notion-style side/center/full peek + open-in-new-tab. Stops
  // propagation so it doesn't also toggle the row's inline expand, same
  // pattern as the Edit button just above.
  moreBtn.onclick = (e) => {
    e.stopPropagation();
    fileMenu.open(moreBtn, docMenuItems(goalId, doc, goalTitle));
  };

  let loaded = false;
  let raw = null;       // last-known-saved markdown, from the server
  let editing = false;

  const renderView = () => {
    body.innerHTML = `<div class="md">${mdToHtml(raw)}</div>`;
  };

  const renderEdit = () => {
    body.innerHTML = "";
    const wrap = el("div", "doc-edit");
    const ta = el("textarea", "field-input field-textarea doc-textarea");
    ta.value = raw;
    ta.rows = 14;
    const actions = el("div", "doc-edit-actions");
    const err = el("div", "form-error doc-edit-err");
    err.style.display = "none";
    const saveBtn = el("button", "btn btn-primary", "Save");
    const cancelBtn = el("button", "btn", "Cancel");
    actions.appendChild(saveBtn);
    actions.appendChild(cancelBtn);
    wrap.appendChild(ta);
    wrap.appendChild(err);
    wrap.appendChild(actions);
    body.appendChild(wrap);
    ta.focus();

    cancelBtn.onclick = () => {
      // Discard edits — revert to the last-saved content, not the abandoned draft.
      editing = false;
      renderView();
    };
    saveBtn.onclick = async () => {
      saveBtn.disabled = true; saveBtn.textContent = "Saving…";
      err.style.display = "none";
      try {
        const d = await apiWrite(
          `/api/goal/doc?id=${goalId}&file=${encodeURIComponent(doc.file)}`,
          "PUT", { markdown: ta.value });
        raw = d.markdown;
        editing = false;
        renderView();
        toast.show("Saved", "success");
      } catch (e) {
        // Stay in edit mode — the owner's edits aren't lost on a failed save.
        saveBtn.disabled = false; saveBtn.textContent = "Save";
        err.textContent = e.message;
        err.style.display = "";
        toast.show(e.message, "error");
      }
    };
  };

  const load = async () => {
    if (loaded) return; loaded = true;
    body.innerHTML = `<div class="skeleton" style="height:60px"></div>`;
    try {
      const d = await api(`/api/goal/doc?id=${goalId}&file=${encodeURIComponent(doc.file)}`);
      if (d.error) throw new Error(d.error);
      raw = d.markdown;
      renderView();
    } catch (e) {
      body.innerHTML = `<div class="doc-err">Couldn’t load ${esc(doc.file)} — ${esc(e.message)}</div>`;
    }
  };

  const toggle = () => {
    const isOpen = block.classList.toggle("open");
    if (isOpen) load();
  };
  head.onclick = () => toggle();
  head.onkeydown = (e) => {
    if (e.target !== head) return; // let the inner Edit button handle its own keys
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); }
  };
  editBtn.onclick = (e) => {
    e.stopPropagation();
    if (!block.classList.contains("open")) { block.classList.add("open"); }
    if (!loaded) { load().then(() => { if (raw != null && !editing) { editing = true; renderEdit(); } }); return; }
    if (raw == null) return; // still loading
    editing = true;
    renderEdit();
  };

  block.appendChild(head);
  block.appendChild(body);
  if (open) load();
  return block;
}

/* ======================================================================
   File "…" menu — Notion-style per-file options (side peek / center peek /
   full page / open in new tab). One popover instance, reused for every
   file row's "…" button — same singleton-overlay shape as `peek`/`palette`
   below, just anchored to a button instead of centered.
   ====================================================================== */
const fileMenu = {
  root: null, anchor: null,
  init() {
    this.root = el("div", "filemenu");
    this.root.setAttribute("role", "menu");
    document.body.appendChild(this.root);
    document.addEventListener("mousedown", (e) => {
      if (!this.isOpen()) return;
      if (this.root.contains(e.target) || (this.anchor && this.anchor.contains(e.target))) return;
      this.close();
    });
    window.addEventListener("resize", () => this.close());
    window.addEventListener("scroll", () => this.close(), true);
  },
  isOpen() { return this.root.classList.contains("open"); },
  open(anchorBtn, items) {
    if (this.anchor) this.anchor.classList.remove("menu-open");
    this.anchor = anchorBtn;
    anchorBtn.classList.add("menu-open");
    this.root.innerHTML = items.map((it, i) => it.divider
      ? `<div class="filemenu-sep" role="separator"></div>`
      : `<button class="filemenu-item" role="menuitem" data-i="${i}">${icon(it.icon, "ic")}<span>${esc(it.label)}</span></button>`
    ).join("");
    this.root.querySelectorAll(".filemenu-item").forEach(b => {
      b.onclick = () => { const it = items[+b.dataset.i]; this.close(); it.run(); };
    });
    this.root.classList.add("open");
    this.position(anchorBtn);
  },
  position(anchorBtn) {
    const r = anchorBtn.getBoundingClientRect();
    const mr = this.root.getBoundingClientRect();
    const gap = 4;
    let left = r.right - mr.width;
    left = Math.max(8, Math.min(left, window.innerWidth - mr.width - 8));
    let top = r.bottom + gap;
    if (top + mr.height > window.innerHeight - 8) top = r.top - mr.height - gap;
    this.root.style.left = `${Math.round(left)}px`;
    this.root.style.top = `${Math.round(Math.max(8, top))}px`;
  },
  close() {
    if (!this.isOpen()) return;
    this.root.classList.remove("open");
    if (this.anchor) this.anchor.classList.remove("menu-open");
    this.anchor = null;
  },
};

// Builds a URL hash the app can read on load — this SPA has no per-file
// route otherwise, so this is the "best available equivalent" of a
// file-level URL: what Full page pushes and Open-in-new-tab opens.
function docHash(goalId, file) {
  return `#/goal/${goalId}/doc/${encodeURIComponent(file)}`;
}
function docMenuItems(goalId, doc, goalTitle) {
  return [
    { icon: "peekSide", label: "Side peek", run: () => sidePeek.open(goalId, doc) },
    { icon: "peekCenter", label: "Center peek", run: () => peek.openDoc(goalId, doc) },
    { icon: "peekFull", label: "Full page", run: () => openFilePage(goalId, { ...doc, goalTitle }) },
    { divider: true },
    { icon: "extLink", label: "Open in new tab", run: () => window.open(docHash(goalId, doc.file), "_blank", "noopener") },
  ];
}

/* ---- Side peek — quick-reference drawer for one file. Deliberately a
   separate overlay from `peek` (not another `kind`): it's a different
   product (right-anchored, light scrim, background stays visible/in-place)
   and this keeps the two independently open-able rather than sharing state. ---- */
const sidePeek = {
  overlay: null, container: null, lastFocus: null,
  init() {
    this.overlay = $("#side-peek-overlay");
    this.container = $("#side-peek");
    this.overlay.addEventListener("mousedown", e => { if (e.target === this.overlay) this.close(); });
  },
  async open(goalId, doc) {
    this.lastFocus = document.activeElement;
    this.overlay.classList.add("open");
    this.paint(doc, `<div class="skeleton" style="height:120px"></div>`);
    this.container.focus();
    try {
      const d = await api(`/api/goal/doc?id=${goalId}&file=${encodeURIComponent(doc.file)}`);
      if (d.error) throw new Error(d.error);
      this.paint(doc, `<div class="md">${mdToHtml(d.markdown)}</div>`);
    } catch (e) {
      this.paint(doc, emptyState("spark", "Couldn’t load", e.message));
    }
  },
  paint(doc, bodyHtml) {
    this.container.innerHTML = `
      <div class="side-peek-head">
        <div>
          <div class="side-peek-kind">File</div>
          <div class="side-peek-title">${esc(doc.title || doc.file)}</div>
          <div class="side-peek-file">${esc(doc.file)}</div>
        </div>
        <button class="peek-close" aria-label="Close">${icon("close")}</button>
      </div>
      <div class="side-peek-body">${bodyHtml}</div>`;
    this.container.querySelector(".peek-close").onclick = () => this.close();
  },
  close() { this.overlay.classList.remove("open"); this.lastFocus?.focus?.(); },
  isOpen() { return this.overlay.classList.contains("open"); },
};

/* ---- Full page — true navigation, the file takes over `#view` (the same
   move the goal detail page makes), with the usual Back affordance rather
   than a close button. Pushes a `#/goal/:id/doc/:file` URL so this state
   is what Open-in-new-tab opens and what a reload/back lands back on. ---- */
let fileFullPageRefresh = null;
function openFilePage(goalId, doc) {
  history.pushState(null, "", docHash(goalId, doc.file));
  renderFilePage(goalId, doc);
}
async function renderFilePage(goalId, doc, { silent = false } = {}) {
  fileFullPageRefresh = () => renderFilePage(goalId, doc, { silent: true });
  current = "goals";
  renderNav();
  const root = $("#view");
  if (!silent) root.innerHTML = `<div class="skeleton" style="height:220px;border-radius:10px"></div>`;

  let markdown = null, error = null;
  try {
    const d = await api(`/api/goal/doc?id=${goalId}&file=${encodeURIComponent(doc.file)}`);
    if (d.error) throw new Error(d.error);
    markdown = d.markdown;
  } catch (e) { error = e; }

  root.innerHTML = "";
  const head = el("div", "gd-head");
  const back = el("button", "gd-back");
  back.innerHTML = `${icon("chevronLeft", "ic")}<span>Back to ${esc(doc.goalTitle || "goal")}</span>`;
  back.onclick = () => {
    fileFullPageRefresh = null;
    history.pushState(null, "", location.pathname + location.search);
    VIEWS.goals.mode = "detail"; VIEWS.goals.detailId = goalId; VIEWS.goals.section = "folder";
    VIEWS.goals.render($("#view"));
  };
  head.appendChild(back);
  root.appendChild(head);

  const page = el("div", "filepage");
  if (error) {
    page.appendChild(el("div", "card", emptyState("doc", "Couldn’t load this file", error.message)));
  } else {
    page.innerHTML = `
      <div class="filepage-eyebrow">${icon("doc", "ic")}<span>${esc(doc.file)}</span></div>
      <h1 class="filepage-title">${esc(doc.title || doc.file)}</h1>
      <div class="md filepage-md">${mdToHtml(markdown)}</div>`;
  }
  root.appendChild(page);
  if (!silent) window.scrollTo(0, 0);
}

// Resolves a {goalId, file} hash route to the doc node (for its title) by
// walking the goal's doc tree — falls back to a filename-derived title if
// the file no longer exists there, rather than failing the whole route.
function findDocNode(nodes, file) {
  for (const n of nodes || []) {
    if (n.type === "file" && n.file === file) return n;
    if (n.type === "folder") { const f = findDocNode(n.children, file); if (f) return f; }
  }
  return null;
}
function parseDocHash(hash) {
  const m = /^#\/goal\/(\d+)\/doc\/(.+)$/.exec(hash || "");
  return m ? { goalId: +m[1], file: decodeURIComponent(m[2]) } : null;
}
async function routeToDocHash(route) {
  let doc = null, goalTitle = null;
  try {
    const { goal } = await api(`/api/goal?id=${route.goalId}`);
    if (goal) { doc = findDocNode(goal.docs, route.file); goalTitle = goal.title; }
  } catch { /* fall through to the filename fallback below */ }
  if (!doc) doc = { file: route.file, title: route.file.split("/").pop().replace(/\.md$/i, "") };
  doc.goalTitle = goalTitle;
  current = "goals"; renderNav();
  renderFilePage(route.goalId, doc);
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

// "Daily tracking" — Home's card for any active metric-type goal (see
// q_daily_log_goals in server.py). Reuses the exact .gcard/goalWidget from
// the Goals grid, with the mini 14-day heatmap strip appended at the
// bottom — additive, never a fork of the shared card template.
function homeGoalsSection(goals) {
  if (!goals || !goals.length) return null;
  const sec = el("div", "section");
  sec.innerHTML = `<div class="section-head"><div class="section-title">Daily tracking</div></div>`;
  const grid = el("div", "goal-grid home-goal-grid");
  goals.forEach(g => grid.appendChild(homeGoalCard(g)));
  sec.appendChild(grid);
  return sec;
}
function homeGoalCard(g) {
  const meta = GOAL_META[g.progress_type] || GOAL_META.milestone;
  const card = el("button", `gcard ${meta.cls}`);
  const sub = goalSubtitle(g);
  card.innerHTML = `
    <div class="gcard-head">
      <div class="gtitle">${esc(g.title)}</div>
      <span class="gtype">${icon(meta.icon, "ic")}${esc(goalTypeLabel(g))}</span>
    </div>
    ${sub ? `<div class="gsub">${esc(sub)}</div>` : ""}
    <div class="gcard-body">${goalWidget(g, false)}${miniHeatmapBlock(g)}</div>`;
  card.onclick = () => { current = "goals"; renderNav(); VIEWS.goals.openDetail(g.id); };
  return card;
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
  // Center peek for a file — the "…" menu's focused-reading option. Shares
  // this same overlay/CSS as record peeks (it's the same product: a
  // focused, still-modal quick look), just fetched from the goal-doc
  // endpoint instead of /api/record.
  async openDoc(goalId, doc) {
    this.render("doc", { title: doc.title, file: doc.file }, true);
    try {
      const d = await api(`/api/goal/doc?id=${goalId}&file=${encodeURIComponent(doc.file)}`);
      if (d.error) throw new Error(d.error);
      this.render("doc", { title: doc.title, file: doc.file, markdown: d.markdown });
    } catch (e) {
      this.container.innerHTML = `<div class="peek-body">${emptyState("spark", "Couldn’t load", e.message)}</div>`;
    }
  },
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
  if (kind === "doc") {
    const meta = `<span class="chip">${icon("doc")}${esc(r.file)}</span>`;
    const body = r.markdown == null
      ? `<div class="skeleton" style="height:120px"></div>`
      : `<div class="md">${mdToHtml(r.markdown)}</div>`;
    return peekShell("File", r.title || r.file, meta, body);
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
        // Projects open as a full case study (their own view); everything else
        // is a quick read-only peek.
        run: () => {
          this.close();
          if (r.type === "project") { current = "projects"; renderNav(); VIEWS.projects.openDetail(r.id); }
          else peek.openRecord(r.type, r.id);
        },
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
  } else if (e.key === "Escape" && fileMenu.isOpen()) {
    fileMenu.close();
  } else if (e.key === "Escape" && sidePeek.isOpen()) {
    sidePeek.close();
  } else if (e.key === "Escape" && peek.isOpen()) {
    peek.close();
  }
});
// We don't own the DB — refresh the active view when the window regains focus.
// A file full page isn't in the VIEWS registry (it replaces #view directly,
// like a goal detail does), so it gets its own quiet re-fetch instead of
// falling through to VIEWS[current].render — which would blow it away and
// silently drop the owner back on the goal page underneath.
window.addEventListener("focus", () => {
  if (palette.isOpen() || peek.isOpen() || sidePeek.isOpen()) return;
  if (fileFullPageRefresh) { fileFullPageRefresh(); return; }
  if (VIEWS[current]) VIEWS[current].render($("#view"));
});
// Browser back/forward after a Full page navigation (pushState doesn't fire
// hashchange, so this is the event that actually fires).
window.addEventListener("popstate", () => {
  const route = parseDocHash(location.hash);
  if (route) routeToDocHash(route);
});

renderNav();
initSidebarCollapse();
palette.init();
peek.init();
sidePeek.init();
fileMenu.init();
taskForm.init();
toast.init();

// Boot into a file's full page if the URL asks for one (Open-in-new-tab /
// a reload of a Full page / browser back-forward into one) — otherwise the
// normal Home landing.
const bootRoute = parseDocHash(location.hash);
if (bootRoute) routeToDocHash(bootRoute);
else go("home");

// __DEMO_HOOK__ (temporary, removed after screenshots)
(function () {
  const p = new URLSearchParams(location.search).get("demo");
  if (!p) return;
  const [a, b, c] = p.split(":");
  setTimeout(() => {
    if (a === "tasks") go("tasks");
    else if (a === "activity") go("activity");
    else if (a === "goals") go("goals");
    else if (a === "projects") go("projects");
    else if (a === "project") { current = "projects"; renderNav(); VIEWS.projects.openDetail(+b); }
    else if (a === "journal") {
      go("journal");
      if (b === "calendar") setTimeout(() => {
        VIEWS.journal.state.view = "calendar"; VIEWS.journal.repaintToolbar(); VIEWS.journal.paint();
        // Optional 3rd segment: a YYYY-MM-DD to simulate hovering that cell
        // (real mouseenter dispatch — exercises the actual hover code path).
        if (c) setTimeout(() => {
          const cell = document.querySelector(`.yip-cell[data-date="${c}"]`);
          if (cell) cell.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }));
        }, 80);
      }, 150);
    }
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
