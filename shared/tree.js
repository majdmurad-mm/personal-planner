/* PPTree (V2.9.2): the one tree, built once and used by Work (the Work tree), Admin › Projects and Admin › Everything.
   Model: PPWork.tree(raw, today, opts) (supabase/functions/_shared/work.js): pillars → goals → projects → tasks, each
   goal and project with its own colour (a shade of its pillar's) and the text colour that reads on it.
   Card size by level: goals are very big cards (progress, projects open and done, tasks due this week, next deadline,
   last activity; a Google goal shows status and dates only), projects are medium cards (status, open tasks, next due,
   progress, next task), tasks are plain text lines on the project's branch, each with a tick box and its due date.
   Tapping a project drops its tasks down underneath as new branches (open first, then done, tickable in place, and a
   small "+ task" branch); tapping again folds them. Nothing opens a window: a small [Open] on the card goes to the
   project (or goal) page.
   Modes
   - "flow": goals side by side as columns on the page (wrapping), projects under each goal. Goals start open.
   - "canvas": pillars side by side; everything starts folded (pillars only); tap a pillar for its goals, a goal for its
     projects, a project for its tasks. Drag to move, wheel or pinch to zoom, [Fit to screen] and [Back to pillars].
   What is open (and, on the canvas, where it was moved) is remembered on this device (opts.storeKey).
   V2.9.3: a goal or project card's width can be changed by dragging its right edge (or with ← → on the edge, Home for
   the normal width, a double click resets); the tree reflows. The width is the node's .width (px, null = normal),
   saved by the page through onCardWidth(kind, id, px | null) (goals.card_width / projects.card_width).
   The Everything canvas has an eighth branch "No pillar" (key none): faint with "none" when it is empty.
   Callbacks (all optional): onTick(id, done), onAddTask({ kind: "project" | "goal", id }, title), onOpenTask(id),
   onOpenProject(id), onOpenGoal(id), onCardWidth(kind, id, width). Colour is never the only cue: names, status words and dates go with it. */
(function () {
  var T = window.PPTree = {};
  T.MIN_K = 0.5;   // V2.9.9: zoomed out no further than half size, so the cards stay readable (Fit to screen too)
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var dm = function (s) { return s ? new Date(s + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : ""; };
  var ST = { active: "Active", waiting: "Waiting", paused: "Paused", done: "Done", empty: "No projects yet" };
  var rel = function (d, today) { if (!d || !today) return ""; var n = Math.round((new Date(d + "T12:00:00Z") - new Date(today + "T12:00:00Z")) / 864e5); return n === 0 ? "today" : n === 1 ? "tomorrow" : n === -1 ? "yesterday" : n < 0 ? -n + " days ago" : n < 7 ? "in " + n + " days" : ""; };
  var DONE_SHOW = 5, WMIN = 160, WMAX = 1200, WNORM = { goal: 340, project: 300 };
  var clampW = function (w) { return Math.max(WMIN, Math.min(WMAX, Math.round(w))); };

  T.mount = function (el, o) {
    o = o || {};
    var canvas = o.mode === "canvas", key = o.storeKey || null;
    var S = { model: null, theme: o.theme || "light", open: {}, adding: null, moreDone: {}, k: 1, tx: 0, ty: 0, fitted: false };
    try { var saved = key && JSON.parse(localStorage.getItem(key) || "null"); if (saved) { S.open = saved.open || {}; if (canvas && saved.view) { S.k = saved.view.k || 1; S.tx = saved.view.tx || 0; S.ty = saved.view.ty || 0; S.fitted = true; } } } catch (e) { /* no storage */ }
    function store() { if (!key) return; try { localStorage.setItem(key, JSON.stringify({ open: S.open, view: canvas ? { k: S.k, tx: S.tx, ty: S.ty } : null })); } catch (e) { /* full or blocked */ } }
    el.innerHTML = '<div class="ptr ' + (canvas ? "canvas" : "flow") + '" data-theme="' + esc(S.theme) + '">' +
      (canvas ? '<div class="ptr-tools" role="group" aria-label="Tree view"><button type="button" class="pp-btn br sm" data-tr="fit">Fit to screen</button><button type="button" class="pp-btn br sm" data-tr="pillars">Back to pillars</button><button type="button" class="pp-btn br sm" data-tr="zout" aria-label="Zoom out">−</button><button type="button" class="pp-btn br sm" data-tr="zin" aria-label="Zoom in">+</button><span class="ptr-hint">Drag to move · wheel scrolls the page · Ctrl/⌘ + wheel, pinch or + − to zoom</span></div>' : "") +
      '<div class="ptr-view"' + (canvas ? ' tabindex="0" aria-label="Everything: pillars, goals, projects and tasks. Drag to move; Ctrl or Command with the wheel, a pinch, or plus and minus to zoom."' : "") + '><div class="ptr-world"></div></div></div>';
    var root = el.querySelector(".ptr"), view = el.querySelector(".ptr-view"), world = el.querySelector(".ptr-world");

    /* open by default: flow → goals open; canvas → nothing */
    function isOpen(kind, id) { var k = kind + ":" + id; if (S.open[k] != null) return !!S.open[k]; return !canvas && kind === "goal"; }
    function toggle(kind, id) { var k = kind + ":" + id; S.open[k] = !isOpen(kind, id); store(); draw(); }
    var paint = function (n) { return "--c:" + n.colour + ";--ct:" + n.text; };
    /* V2.9.3: each goal and project card shows its icon again (map_icon: a key from work/icons.js, or an uploaded image
       through o.iconUrls()), else the default: a goal's monogram, a project's briefcase */
    var ico = function (kind, n) {
      var I = window.PPWorkIcons; if (!I || n.virtual) return "";
      var urls = typeof o.iconUrls === "function" ? o.iconUrls() : o.iconUrls, row = { map_icon: n.map_icon || "", title: n.title };
      return '<span class="ptr-ico ptr-ico-' + (kind === "goal" ? "g" : "p") + '" aria-hidden="true">' + (kind === "goal" ? I.badge(row, urls) : I.projectIcon(row, urls)) + "</span>";
    };
    /* V2.9.3: the edge you drag to make a card wider or narrower */
    var grip = function (kind, n) { return o.onCardWidth && !n.virtual ? '<span class="ptr-rs" role="separator" aria-orientation="vertical" tabindex="0" data-rs="' + kind + '" data-id="' + esc(n.id) + '" aria-valuemin="' + WMIN + '" aria-valuemax="' + WMAX + '" aria-valuenow="' + (n.width || WNORM[kind]) + '" aria-label="' + esc("Width of " + n.title + (n.width ? ", " + n.width + " px" : ", normal") + ". Drag, or use the arrow keys; Home for the normal width") + '" title="Drag to make it wider or narrower · double-click for the normal width"></span>' : ""; };

    function taskHTML(t, parent, c) {
      var when = t.date ? dm(t.date) + (t.time ? " " + t.time : "") : t.someday ? "someday" : "no date";
      return '<li class="ptr-t' + (t.done ? " done" : "") + (t.overdue ? " ptr-late" : "") + '" style="--c:' + c + '"><label class="ptr-tick"><input type="checkbox" data-tick="' + esc(t.id) + '"' + (t.done ? " checked" : "") + ' aria-label="' + esc((t.done ? "Done: " : "Mark done: ") + t.title) + '"><i aria-hidden="true"></i></label>' +
        '<button type="button" class="ptr-tt" data-otask="' + esc(t.id) + '">' + (t.p0 && !t.done ? '<b class="ptr-p0">P0</b> ' : "") + esc(t.title) + (t.status === "waiting" ? ' <em class="ptr-w">waiting</em>' : "") + "</button>" +
        '<time class="ptr-due">' + esc(t.done ? (t.done_at ? "done " + dm(String(t.done_at).slice(0, 10)) : "done") : when) + (t.overdue ? '<span class="ptr-sr"> overdue</span>' : "") + "</time></li>";
    }
    function tasksHTML(open, done, parentKind, parentId, c, label, bare, noAdd) {
      var pk = parentKind + ":" + parentId, more = !!S.moreDone[pk], shownDone = more ? done : done.slice(0, DONE_SHOW);
      var h = '<ul class="ptr-tasks" style="--c:' + c + '" aria-label="' + esc(label) + '">' + open.map(function (t) { return taskHTML(t, pk, c); }).join("") + shownDone.map(function (t) { return taskHTML(t, pk, c); }).join("");
      if (done.length > DONE_SHOW) h += '<li class="ptr-more"><button type="button" data-moredone="' + esc(pk) + '">' + (more ? "fewer done" : "+ " + (done.length - DONE_SHOW) + " more done") + "</button></li>";
      if (!open.length && !done.length && !bare) h += '<li class="ptr-none">No tasks yet.</li>';
      if (o.onAddTask && !noAdd) h += S.adding === pk ? '<li class="ptr-add"><form data-addto="' + esc(pk) + '"><input name="t" maxlength="200" required placeholder="New task" aria-label="New task"><button class="pp-btn br sm primary">Add</button><button type="button" class="pp-btn br sm" data-addcancel="1">Cancel</button></form></li>'
        : '<li class="ptr-add"><button type="button" data-add="' + esc(pk) + '">' + (bare ? "+ task under the goal" : "+ task") + "</button></li>";
      return h + "</ul>";
    }
    function projectHTML(p, today) {
      var op = isOpen("project", p.id), quiet = p.status !== "active";
      var due = p.next_due ? dm(p.next_due) + (rel(p.next_due, today) ? " · " + rel(p.next_due, today) : "") : quiet ? ST[p.status] : "no date";
      var lab = "Project " + p.title + ", " + ST[p.status] + ", " + p.open_count + " open" + (p.next_due ? ", next " + dm(p.next_due) : "") + (p.overdue ? ", overdue" : "") + ". " + (op ? "Fold its tasks" : "Show its tasks");
      var h = '<li class="ptr-pn' + (op ? " open" : "") + '"><div class="ptr-p ' + esc(p.status) + (p.overdue ? " ptr-late" : "") + (p.width ? " ptr-w-set" : "") + '" data-card="project:' + esc(p.id) + '" style="' + paint(p) + (p.width ? ";width:" + p.width + "px" : "") + '">' +
        '<button type="button" class="ptr-pb" data-toggle="project" data-id="' + esc(p.id) + '" aria-expanded="' + op + '" aria-label="' + esc(lab) + '">' +
        '<span class="ptr-ph">' + ico("project", p) + '<b class="ptr-pt">' + esc(p.title) + "</b>" + (p.p0 ? '<span class="ptr-flag">P0</span>' : "") + (p.overdue ? '<span class="ptr-flag bad">overdue</span>' : "") + (p.also ? '<span class="ptr-flag soft">also ' + esc(p.pillar_name || "") + "</span>" : "") + '<span class="ptr-chev" aria-hidden="true">' + (op ? "▾" : "▸") + "</span></span>" +
        '<span class="ptr-pm"><span>' + esc(ST[p.status] || p.status) + "</span><span>" + p.open_count + " open</span><span>" + esc(p.next_due ? "next " + due : due) + "</span></span>" +
        (p.progress_pct != null && !p.google ? '<span class="ptr-bar" aria-hidden="true"><i style="width:' + p.progress_pct + '%"></i></span>' : "") +
        (o.nextTask && p.next_task ? '<span class="ptr-next">Next: ' + esc(p.next_task.title) + (p.next_task.date ? " · " + esc(dm(p.next_task.date)) : "") + "</span>" : "") + "</button>" +
        (o.onOpenProject ? '<button type="button" class="ptr-open" data-oproject="' + esc(p.id) + '" aria-label="' + esc("Open the project page: " + p.title) + '">Open</button>' : "") + grip("project", p) + "</div>";
      if (op) h += tasksHTML(p.tasks, p.done, "project", p.id, p.colour, "Tasks of " + p.title);
      return h + "</li>";
    }
    function goalStats(g, today) {
      if (g.google) return '<span class="ptr-gs"><span><small>Status</small><b>' + esc(ST[g.status] || g.status) + "</b></span><span><small>Due</small><b>" + esc(g.ongoing ? "Ongoing" : g.due ? dm(g.due) : "—") + "</b></span><span><small>Next deadline</small><b>" + esc(g.next_deadline ? dm(g.next_deadline.date) : "—") + "</b></span></span>";
      var cell = function (l, v, s) { return "<span><small>" + l + "</small><b>" + esc(v) + "</b>" + (s ? "<em>" + esc(s) + "</em>" : "") + "</span>"; };
      return '<span class="ptr-gprog"><span class="ptr-bar ptr-big" aria-hidden="true"><i style="width:' + (g.progress_pct || 0) + '%"></i></span><b>' + (g.progress_pct == null ? "no tasks yet" : g.progress_pct + " %") + "</b>" + (g.all_tasks ? "<small>" + g.done_tasks + " of " + g.all_tasks + " tasks done</small>" : "") + "</span>" +
        '<span class="ptr-gs">' + cell("Projects", g.projects_open + " open", g.projects_done ? g.projects_done + " done" : "none done") + cell("This week", (g.tasks_week || 0) + (g.tasks_week === 1 ? " task due" : " tasks due"), g.overdue ? g.overdue + " overdue" : "") +
        cell("Next deadline", g.next_deadline ? dm(g.next_deadline.date) : "—", g.next_deadline ? g.next_deadline.title : "") + cell("Last activity", g.last_activity ? dm(g.last_activity) : "—", g.last_activity ? rel(g.last_activity, today) : "") + "</span>";
    }
    function goalHTML(g, today, inCanvas) {
      var op = isOpen("goal", g.id), n = g.projects.length, wide = 0;
      if (op) g.projects.concat(isOpen("donep", g.id) ? g.doneProjects : []).forEach(function (p) { if (p.width) wide = Math.max(wide, p.width + 20); });   // a project wider than its goal widens the column
      var cs = (g.width ? "flex:0 0 " + g.width + "px;width:" + g.width + "px;" : "") + (wide && wide > (g.width || 0) ? "min-width:" + wide + "px;" : "");
      var lab = (g.virtual ? "Projects with no goal" : "Goal " + g.title) + ", " + n + (n === 1 ? " project" : " projects") + (g.overdue ? ", " + g.overdue + " overdue" : "") + ". " + (op ? "Fold" : "Show its projects");
      var h = '<div class="ptr-gcol' + (op ? " open" : "") + (inCanvas ? " ptr-sub" : "") + (g.width ? " ptr-w-set" : "") + '" data-gcol="' + esc(g.id) + '"' + (cs ? ' style="' + cs + '"' : "") + '><div class="ptr-g' + (g.virtual ? " virtual" : "") + (g.overdue ? " ptr-late" : "") + '" data-card="goal:' + esc(g.id) + '" style="' + paint(g) + '">' +
        '<button type="button" class="ptr-gb" data-toggle="goal" data-id="' + esc(g.id) + '" aria-expanded="' + op + '" aria-label="' + esc(lab) + '">' +
        '<span class="ptr-gh"><span class="ptr-lab">' + (g.virtual ? "No goal" : "Goal") + (g.google ? " · Google" : "") + '</span>' + ico("goal", g) + '<b class="ptr-gt">' + esc(g.virtual ? "Projects with no goal" : g.title) + "</b>" + (g.p0 ? '<span class="ptr-flag">P0</span>' : "") + (g.overdue ? '<span class="ptr-flag bad">' + g.overdue + " overdue</span>" : "") + '<span class="ptr-chev" aria-hidden="true">' + (op ? "▾" : "▸") + "</span></span>" +
        (g.virtual ? '<span class="ptr-gs"><span><small>Projects</small><b>' + n + " open</b></span></span>" : goalStats(g, today)) + "</button>" +
        (o.onOpenGoal && !g.virtual ? '<button type="button" class="ptr-open" data-ogoal="' + esc(g.id) + '" aria-label="' + esc("Open the goal page: " + g.title) + '">Open</button>' : "") + grip("goal", g) + "</div>";
      if (op) {
        h += '<ul class="ptr-projects" style="--c:' + g.colour + '">' + g.projects.map(function (p) { return projectHTML(p, today); }).join("");
        if (g.virtual && (g.loose.length || g.looseDone.length)) h += '<li class="ptr-pn loose"><span class="ptr-lab ptr-ll">Tasks with no pillar and no project · ' + g.loose.length + " open</span>" + tasksHTML(g.loose, g.looseDone, "goal", g.id, g.colour, "Tasks with no pillar and no project", false, true) + "</li>";
        else if (!g.virtual && (g.loose.length || g.looseDone.length)) h += '<li class="ptr-pn loose"><span class="ptr-lab ptr-ll">Under the goal, no project · ' + g.loose.length + " open</span>" + tasksHTML(g.loose, g.looseDone, "goal", g.id, g.colour, "Tasks under " + g.title + " with no project") + "</li>";
        else if (!g.virtual && o.onAddTask && g.mine !== false) h += '<li class="ptr-pn loose bare">' + tasksHTML([], [], "goal", g.id, g.colour, "Add a task under " + g.title, true) + "</li>";
        if (g.doneProjects.length) {
          var dk = "done:" + g.id, dop = isOpen("donep", g.id);
          h += '<li class="ptr-pn ptr-dn"><button type="button" class="ptr-doneb" data-toggle="donep" data-id="' + esc(g.id) + '" aria-expanded="' + dop + '">' + (dop ? "▾" : "▸") + " done (" + g.doneProjects.length + ")</button>" + (dop ? '<ul class="ptr-projects ptr-faded">' + g.doneProjects.map(function (p) { return projectHTML(p, today); }).join("") + "</ul>" : "") + "</li>";
          void dk;
        }
        if (!n && !g.loose.length && !g.doneProjects.length && !o.onAddTask) h += '<li class="ptr-none">Nothing here yet.</li>';
        h += "</ul>";
      }
      return h + "</div>";
    }
    function pillarHTML(P, today) {
      var op = isOpen("pillar", P.key), c = P.counts || {}, none = P.key === "none", empty = !P.goals.length, pw = 0;
      // V2.9.3: a goal (or a project) made wider widens its pillar's column on the canvas
      if (op) P.goals.forEach(function (g) { if (g.width) pw = Math.max(pw, g.width + 20); if (isOpen("goal", g.id)) g.projects.forEach(function (p) { if (p.width) pw = Math.max(pw, p.width + 40); }); });
      var what = (c.goals || 0) + (c.goals === 1 ? " goal" : " goals") + " · " + (c.projects || 0) + (c.projects === 1 ? " project" : " projects") + (c.loose ? " · " + c.loose + (c.loose === 1 ? " task" : " tasks") : "") + (c.overdue ? " · " + c.overdue + " overdue" : "");
      var h = '<div class="ptr-pcol' + (op ? " open" : "") + (none ? " ptr-nonep" : "") + (none && empty ? " ptr-empty" : "") + '"' + (pw > 360 ? ' style="width:' + pw + 'px"' : "") + '><button type="button" class="ptr-pil" style="--c:' + P.colour + ";--ct:" + P.text + '" data-toggle="pillar" data-id="' + esc(P.key) + '" aria-expanded="' + op + '" aria-label="' + esc(P.name + ": " + (none && empty ? "none, everything has a pillar" : what) + ". " + (op ? "Fold" : none ? "Show what has no pillar" : "Show its goals")) + '">' +
        '<b>' + esc(P.name) + '</b><span>' + (none && empty ? "none" : what) + '</span><span class="ptr-chev" aria-hidden="true">' + (op ? "▾" : "▸") + "</span></button>";
      if (op) h += P.goals.length ? '<div class="ptr-goals" style="--c:' + P.colour + '">' + P.goals.map(function (g) { return goalHTML(g, today, true); }).join("") + "</div>" : '<p class="ptr-none">' + (none ? "Nothing without a pillar." : "No goals or projects yet.") + "</p>";
      return h + "</div>";
    }
    function draw() {
      if (!S.model) return;
      var M = S.model, today = M.today, NAME = {}; M.pillars.forEach(function (P) { NAME[P.key] = P.name; });
      M.pillars.forEach(function (P) { P.goals.forEach(function (g) { g.projects.concat(g.doneProjects).forEach(function (p) { p.pillar_name = NAME[p.pillar] || p.pillar; }); }); });
      var fa = el.ownerDocument && (el.getRootNode().activeElement || document.activeElement), fsel = fa && fa.dataset ? (fa.dataset.toggle ? '[data-toggle="' + fa.dataset.toggle + '"][data-id="' + fa.dataset.id + '"]' : fa.dataset.tick ? '[data-tick="' + fa.dataset.tick + '"]' : fa.dataset.add ? '[data-add="' + fa.dataset.add + '"]' : null) : null;
      if (canvas) world.innerHTML = '<div class="ptr-row">' + M.pillars.map(function (P) { return pillarHTML(P, today); }).join("") + "</div>";
      else {
        var goals = [].concat.apply([], M.pillars.map(function (P) { return P.goals; }));
        world.innerHTML = goals.length ? '<div class="ptr-cols">' + goals.map(function (g) { return goalHTML(g, today, false); }).join("") + "</div>" : '<p class="ptr-none ptr-big">' + esc(o.empty || "No goals or projects yet.") + "</p>";
      }
      if (canvas) { apply(); if (!S.fitted) { S.fitted = true; requestAnimationFrame(fit); } }
      var f = fsel && world.querySelector(fsel); if (f) f.focus({ preventScroll: true });
      if (S.adding) { var inp = world.querySelector('form[data-addto] input'); if (inp) inp.focus(); }
    }

    /* ---------- canvas: move and zoom ---------- */
    function apply() { world.style.transformOrigin = "0 0"; world.style.transform = "translate(" + S.tx + "px," + S.ty + "px) scale(" + S.k + ")"; }
    function fit() {
      if (!canvas) return; var r = view.getBoundingClientRect(), w = world.scrollWidth || 1, h = world.scrollHeight || 1;
      S.k = Math.max(T.MIN_K, Math.min(1, (r.width - 32) / w, (r.height - 32) / h)); S.tx = Math.max(16, (r.width - w * S.k) / 2); S.ty = 16; apply(); store();
    }
    function zoomAt(mx, my, k) { k = Math.max(T.MIN_K, Math.min(2.5, k)); S.tx = mx - (mx - S.tx) * k / S.k; S.ty = my - (my - S.ty) * k / S.k; S.k = k; apply(); }
    if (canvas) {
      var P = {}, drag = null, pinch = null, saveT = null, later = function () { clearTimeout(saveT); saveT = setTimeout(store, 300); };
      view.addEventListener("pointerdown", function (e) {
        if (e.button > 0 || e.target.closest("button,input,label,form,a,.ptr-rs")) return;
        P[e.pointerId] = [e.clientX, e.clientY];
        var ids = Object.keys(P);
        if (ids.length === 2) { var a = P[ids[0]], b = P[ids[1]], r = view.getBoundingClientRect(); pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, k: S.k, mx: (a[0] + b[0]) / 2 - r.left, my: (a[1] + b[1]) / 2 - r.top }; drag = null; }
        else { drag = { x: e.clientX, y: e.clientY, tx: S.tx, ty: S.ty }; }
        try { view.setPointerCapture(e.pointerId); } catch (x) { /* fine */ }
      });
      view.addEventListener("pointermove", function (e) {
        if (!P[e.pointerId]) return; P[e.pointerId] = [e.clientX, e.clientY];
        var ids = Object.keys(P);
        if (pinch && ids.length === 2) { var a = P[ids[0]], b = P[ids[1]]; zoomAt(pinch.mx, pinch.my, pinch.k * (Math.hypot(a[0] - b[0], a[1] - b[1]) || 1) / pinch.d); later(); return; }
        if (drag) { S.tx = drag.tx + e.clientX - drag.x; S.ty = drag.ty + e.clientY - drag.y; apply(); root.classList.add("moving"); later(); }
      });
      var up = function (e) { delete P[e.pointerId]; if (Object.keys(P).length < 2) pinch = null; if (!Object.keys(P).length) { drag = null; root.classList.remove("moving"); } };
      view.addEventListener("pointerup", up); view.addEventListener("pointercancel", up);
      // V2.9.9 (DECISIONS "The wheel scrolls"): the wheel scrolls the page; Ctrl/⌘ + wheel (and a touchpad pinch, which
      // the browser sends as Ctrl + wheel) zooms
      view.addEventListener("wheel", function (e) { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); var r = view.getBoundingClientRect(); zoomAt(e.clientX - r.left, e.clientY - r.top, S.k * Math.exp(-e.deltaY * (e.ctrlKey && Math.abs(e.deltaY) < 10 ? 0.01 : 0.0015))); later(); }, { passive: false });
      view.addEventListener("keydown", function (e) {
        if (e.target !== view) return; var step = 60, k = e.key;
        if (k === "ArrowLeft") S.tx += step; else if (k === "ArrowRight") S.tx -= step; else if (k === "ArrowUp") S.ty += step; else if (k === "ArrowDown") S.ty -= step;
        else if (k === "+" || k === "=") { var r = view.getBoundingClientRect(); zoomAt(r.width / 2, r.height / 2, S.k * 1.2); } else if (k === "-") { var r2 = view.getBoundingClientRect(); zoomAt(r2.width / 2, r2.height / 2, S.k / 1.2); } else return;
        e.preventDefault(); apply(); later();
      });
    }

    /* ---------- V2.9.3: card width (drag the right edge; keys on the edge) ---------- */
    function nodesOf(kind, id) {
      var out = []; if (!S.model) return out;
      S.model.pillars.forEach(function (P) { P.goals.forEach(function (g) { if (kind === "goal" && g.id === id) out.push(g); if (kind === "project") g.projects.concat(g.doneProjects).forEach(function (p) { if (p.id === id) out.push(p); }); }); });
      return out;
    }
    function setWidth(kind, id, w, save) {
      w = w == null ? null : clampW(w); nodesOf(kind, id).forEach(function (n) { n.width = w; });
      draw(); var rs = world.querySelector('[data-rs="' + kind + '"][data-id="' + id + '"]'); if (rs && save !== "drag") rs.focus({ preventScroll: true });
      if (o.onCardWidth) Promise.resolve(o.onCardWidth(kind, id, w)).catch(function () { /* the page says why */ });
    }
    var rsz = null, keyT = {};
    el.addEventListener("pointerdown", function (e) {
      var g = e.target.closest && e.target.closest(".ptr-rs"); if (!g || e.button > 0) return;
      e.preventDefault(); e.stopPropagation();
      var card = g.parentElement, kind = g.dataset.rs, sc = canvas ? S.k : 1;
      rsz = { id: e.pointerId, x: e.clientX, w0: card.getBoundingClientRect().width / sc, kind: kind, nid: g.dataset.id, card: card, col: kind === "goal" ? card.parentElement : null, sc: sc, w: null };
      root.classList.add("sizing"); try { g.setPointerCapture(e.pointerId); } catch (x) { /* fine */ }
    }, true);
    el.addEventListener("pointermove", function (e) {
      if (!rsz || e.pointerId !== rsz.id) return;
      var w = clampW(rsz.w0 + (e.clientX - rsz.x) / rsz.sc); rsz.w = w;
      if (rsz.col) { rsz.col.style.flex = "0 0 " + w + "px"; rsz.col.style.width = w + "px"; } else { rsz.card.style.width = w + "px"; }
    });
    var rsEnd = function (e) { if (!rsz || e.pointerId !== rsz.id) return; var r = rsz; rsz = null; root.classList.remove("sizing"); if (r.w != null && Math.abs(r.w - r.w0) >= 2) setWidth(r.kind, r.nid, r.w, "drag"); };
    el.addEventListener("pointerup", rsEnd); el.addEventListener("pointercancel", rsEnd);
    el.addEventListener("dblclick", function (e) { var g = e.target.closest && e.target.closest(".ptr-rs"); if (g) { e.preventDefault(); setWidth(g.dataset.rs, g.dataset.id, null); } });
    el.addEventListener("keydown", function (e) {
      var g = e.target.closest && e.target.closest(".ptr-rs"); if (!g) return;
      var kind = g.dataset.rs, id = g.dataset.id, n = nodesOf(kind, id)[0]; if (!n) return;
      var cur = n.width || Math.round(g.parentElement.getBoundingClientRect().width / (canvas ? S.k : 1)) || WNORM[kind], step = e.shiftKey ? 80 : 20, w;
      if (e.key === "ArrowRight") w = cur + step; else if (e.key === "ArrowLeft") w = cur - step; else if (e.key === "Home") w = null; else return;
      e.preventDefault(); e.stopPropagation();
      nodesOf(kind, id).forEach(function (x) { x.width = w == null ? null : clampW(w); }); draw(); var rs = world.querySelector('[data-rs="' + kind + '"][data-id="' + id + '"]'); if (rs) rs.focus({ preventScroll: true });
      var tk = kind + ":" + id; clearTimeout(keyT[tk]); keyT[tk] = setTimeout(function () { var v = nodesOf(kind, id)[0]; if (o.onCardWidth) Promise.resolve(o.onCardWidth(kind, id, v ? v.width : null)).catch(function () { /* the page says why */ }); }, 500);
    });

    /* ---------- taps ---------- */
    el.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b || !el.contains(b)) return; var d = b.dataset;
      if (d.tr === "fit") { fit(); return; }
      if (d.tr === "zin" || d.tr === "zout") { var vr = root.querySelector(".ptr-view"); var rb = vr ? vr.getBoundingClientRect() : { width: 600, height: 400 }; zoomAt(rb.width / 2, rb.height / 2, S.k * (d.tr === "zin" ? 1.2 : 1 / 1.2)); later(); return; }
      if (d.tr === "pillars") { Object.keys(S.open).forEach(function (k) { S.open[k] = false; }); store(); draw(); requestAnimationFrame(fit); return; }
      if (d.toggle) { toggle(d.toggle, d.id); return; }
      if (d.oproject) { if (o.onOpenProject) o.onOpenProject(d.oproject); return; }
      if (d.ogoal) { if (o.onOpenGoal) o.onOpenGoal(d.ogoal); return; }
      if (d.otask) { if (o.onOpenTask) o.onOpenTask(d.otask); return; }
      if (d.moredone) { S.moreDone[d.moredone] = !S.moreDone[d.moredone]; draw(); return; }
      if (d.add) { S.adding = d.add; draw(); return; }
      if (d.addcancel) { var was = S.adding; S.adding = null; draw(); var ab = world.querySelector('[data-add="' + was + '"]'); if (ab) ab.focus(); return; }
    });
    el.addEventListener("change", function (e) {
      var x = e.target; if (!x.dataset || !x.dataset.tick) return;
      var li = x.closest(".ptr-t"); if (li) li.classList.toggle("done", x.checked);
      if (o.onTick) Promise.resolve(o.onTick(x.dataset.tick, x.checked)).catch(function () { x.checked = !x.checked; if (li) li.classList.toggle("done", x.checked); });
    });
    el.addEventListener("submit", function (e) {
      var f = e.target.closest("form[data-addto]"); if (!f) return; e.preventDefault();
      var v = String(f.elements.t.value || "").trim(); if (!v) return; var pk = f.dataset.addto, i = pk.indexOf(":");
      S.adding = null; draw();
      if (o.onAddTask) o.onAddTask({ kind: pk.slice(0, i), id: pk.slice(i + 1) }, v);
    });
    el.addEventListener("keydown", function (e) { if (e.key === "Escape" && S.adding) { S.adding = null; draw(); } });

    return {
      set: function (model, theme) { S.model = model; if (theme) { S.theme = theme; root.dataset.theme = theme; } draw(); },
      theme: function (t) { S.theme = t; root.dataset.theme = t; },
      fit: fit, state: function () { return { open: S.open, k: S.k, tx: S.tx, ty: S.ty, adding: S.adding }; },
      destroy: function () { el.innerHTML = ""; }
    };
  };
})();
