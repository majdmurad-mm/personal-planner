/* The Work tree (Planner V2 · Work, Data pass): goals → projects → task cards as a FIXED tree that always fits the
   screen's width: no zoom, no panning, no dot grid. Goals sit side by side, oldest first, and wrap into rows when the
   screen is narrower than the tree, so text keeps its full size; a tree taller than the view scrolls down, never
   sideways. "+ n more" opens a column in place. The loose tasks stay in the tray at the right.
   Cards are shaded by priority (high deep, medium mid, low light orange; done pale), text at 4.5:1 on every shade.
   Keyboard: the map is one Tab stop; arrow keys move between nodes and cards, Enter opens.
   Dragging has a keyboard alternative in the task panel ("Move to project…"). Phones get a foldable outline.
   Reduced motion: no animated fly-to. Colour is never the only cue: codes, names and status words go with it. */
(function () {
  var M = window.PPWorkMap = {};
  var I = window.PPWorkIcons;
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var dm = function (s) { return s ? new Date(s + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : ""; };
  var dur = function (m) { return m >= 60 ? (Math.round(m / 6) / 10 + " h").replace(".", ",") : m + " min"; };
  var ST = { active: "Active", waiting: "Waiting", paused: "Paused", done: "Done" }, TS = { open: "Open", waiting: "Waiting", done: "Done" };
  var NEXT = { open: "waiting", waiting: "done", done: "open" };
  /* geometry */
  var GW = 290, GH = 104, PW = 214, PH = 96, CW = 214, CH = 92, CGAP = 8, COL = 26, GGAP = 90, PY = 172, CY = 300, DONEW = 120, MAXC = 5;
  M.layout = function (model, expanded, maxW) {
    var x = 0, nodes = [], edges = [], cols = [], rowY = 0, rowH = 0, ROWGAP = 70;
    maxW = maxW || 1e9;
    model.goals.forEach(function (g) {
      var n0 = nodes.length, c0 = cols.length, startX = x;
      var colsG = g.projects.map(function (p) { return { kind: "project", p: p, w: PW }; });
      if (g.tasks.length) colsG.push({ kind: "goaltasks", g: g, w: CW });
      if (g.done.length) colsG.push({ kind: "done", g: g, w: DONEW });
      var width = Math.max(GW, colsG.reduce(function (s, c) { return s + c.w; }, 0) + COL * Math.max(0, colsG.length - 1));
      if (x > 0 && x + width > maxW) { rowY += rowH + ROWGAP; rowH = 0; x = 0; startX = 0; }   // wrap: a new row of goals
      var gx = x + width / 2 - GW / 2, gy = rowY;   // fixed: saved drag positions (map_pos) are no longer used
      var gn = { kind: "goal", id: g.id, g: g, x: gx, y: gy, w: GW, h: GH }; nodes.push(gn);
      var cx = x + (width - (colsG.reduce(function (s, c) { return s + c.w; }, 0) + COL * Math.max(0, colsG.length - 1))) / 2;
      colsG.forEach(function (c) {
        var px = cx, py = rowY + PY;
        var n = { kind: c.kind, id: c.kind === "project" ? c.p.id : c.kind + ":" + c.g.id, p: c.p, g: c.kind === "project" ? g : c.g, x: px, y: py, w: c.w, h: c.kind === "done" ? 56 : PH };
        nodes.push(n); edges.push({ from: gn, to: n, goal: g.id, project: c.kind === "project" ? c.p.id : null });
        var list = c.kind === "project" ? c.p.open : c.kind === "goaltasks" ? c.g.tasks : [];
        if (list.length || (c.kind === "project" && c.p.doneTasks.length)) {
          var open = !!expanded[n.id], show = open ? list : list.slice(0, MAXC), y = py + (c.kind === "goaltasks" ? 0 : PH) + 32;
          if (c.kind === "goaltasks") y = py + 34;
          var cards = show.map(function (t, k) { return { t: t, x: px, y: y + k * (CH + CGAP) }; });
          var after = y + show.length * (CH + CGAP);
          cols.push({ node: n, goal: g, cards: cards, more: list.length - show.length, expanded: open, moreY: after, done: c.kind === "project" ? c.p.doneTasks : [], doneY: after + (list.length > MAXC ? 34 : 0) });
        }
        cx += c.w + COL;
      });
      var bottom = rowY + GH;
      nodes.slice(n0).forEach(function (n) { bottom = Math.max(bottom, n.y + n.h); });
      cols.slice(c0).forEach(function (c) { var last = c.cards.length ? c.cards[c.cards.length - 1].y + CH : c.node.y + c.node.h; bottom = Math.max(bottom, last + (c.more > 0 || c.expanded ? 34 : 0) + (c.done.length ? 40 : 0)); });
      rowH = Math.max(rowH, bottom - rowY);
      x += width + GGAP;
    });
    var bx = 0, by = 0; nodes.forEach(function (n) { bx = Math.max(bx, n.x + n.w); by = Math.max(by, n.y + n.h); });
    cols.forEach(function (c) { var last = c.cards.length ? c.cards[c.cards.length - 1].y + CH : c.node.y + c.node.h; by = Math.max(by, last + 70); });
    return { nodes: nodes, edges: edges, cols: cols, w: Math.max(bx, 400), h: Math.max(by, 400) };
  };

  /* V2.1 (a clearer tree, one screen): goals are columns side by side across the width (wrapping only when a column
     would be narrower than 240 px). Under each goal its projects, one card each (name, status, open count, next due),
     joined to the goal by a branch line. A project is collapsed by default; clicking it opens its open tasks in place,
     each joined to the project by its own branch line, then "done (n)" (folded: done tasks stay hidden, faded, until
     opened). Clicking the project again collapses it. Collapsed, the whole tree fits one screen; a tree opened taller
     than the view scrolls down inside it, never sideways, never zoomed. Text stays 12 px+. */
  var CG = { gh: 48, ph: 58, ch: 44, dh: 32, gap: 6, pgap: 8, indent: 22, line: 26, colGap: 24, minCol: 240, maxCol: 440 };
  M.layoutCols = function (model, expanded, W, H, doneOpen) {
    doneOpen = doneOpen || {};
    var goals = model.goals, n = Math.max(1, goals.length);
    var perRow = Math.max(1, Math.min(n, Math.floor((W + CG.colGap) / (CG.minCol + CG.colGap))));
    var colW = Math.min(CG.maxCol, Math.floor((W - CG.colGap * (perRow - 1)) / perRow));
    var lists = function (g) { var out = g.projects.map(function (p) { return { kind: "project", p: p, list: p.open, done: p.doneTasks || [], id: p.id }; }); if (g.tasks.length) out.push({ kind: "goaltasks", list: g.tasks, done: [], id: "goaltasks:" + g.id }); return out; };
    var nodes = [], edges = [], cols = [], y0 = 0, rowMax = 0;
    goals.forEach(function (g, i) {
      var c = i % perRow; if (c === 0 && i) { y0 += rowMax + 40; rowMax = 0; }
      var x = c * (colW + CG.colGap), y = y0;
      var gn = { kind: "goal", id: g.id, g: g, x: x, y: y, w: colW, h: CG.gh }; nodes.push(gn); y += CG.gh + CG.pgap;
      lists(g).forEach(function (rw) {
        var isP = rw.kind === "project", nh = isP ? CG.ph : 34, open = !!expanded[rw.id];
        var nd = { kind: rw.kind, id: rw.id, p: rw.p, g: g, x: x + CG.indent, y: y, w: colW - CG.indent, h: nh, open: open, count: rw.list.length };
        nodes.push(nd); edges.push({ from: gn, to: nd, goal: g.id, project: isP ? rw.p.id : null, col: true });
        y += nh + CG.gap;
        var cards = [], doneLine = null, doneCards = [];
        if (open) {
          rw.list.forEach(function (t) { var cd = { t: t, g: g, x: x + CG.indent * 2, y: y, w: colW - CG.indent * 2, h: CG.ch }; cards.push(cd); edges.push({ from: nd, to: cd, goal: g.id, project: isP ? rw.p.id : null, col: true, task: true }); y += CG.ch + CG.gap; });
          if (rw.done.length) {
            doneLine = { x: x + CG.indent * 2, y: y, w: Math.min(170, colW - CG.indent * 2), h: CG.line, g: g, open: !!doneOpen[rw.id] }; edges.push({ from: nd, to: doneLine, goal: g.id, project: isP ? rw.p.id : null, col: true, task: true }); y += CG.line + CG.gap;
            if (doneLine.open) rw.done.slice(0, 20).forEach(function (t) { doneCards.push({ t: t, g: g, x: x + CG.indent * 3, y: y, w: colW - CG.indent * 3, h: CG.dh }); y += CG.dh + 4; });
          }
          if (!rw.list.length && !rw.done.length) y += 0;
        }
        cols.push({ node: nd, goal: g, cards: cards, doneLine: doneLine, doneCards: doneCards, doneKey: rw.id, done: rw.done, expanded: open });
        y += CG.pgap - CG.gap;
      });
      if (g.done.length) { var dn = { kind: "done", id: "done:" + g.id, g: g, x: x + CG.indent, y: y, w: Math.min(170, colW - CG.indent), h: 26 }; nodes.push(dn); edges.push({ from: gn, to: dn, goal: g.id, project: null, col: true }); y += 34; }
      rowMax = Math.max(rowMax, y - y0);
    });
    var w = perRow * colW + (perRow - 1) * CG.colGap, h = y0 + rowMax;
    return { nodes: nodes, edges: edges, cols: cols, w: Math.max(w, 300), h: Math.max(h, 200), mode: "cols", colW: colW, fits: h <= H };
  };

  M.mount = function (el, o) {
    var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var S = { model: null, urls: {}, colours: {}, theme: o.theme || "light", tx: 40, ty: 40, k: 1, expanded: {}, doneOpen: {}, hover: null, focus: null, drag: null, pointers: {}, panel: null, picker: null, phone: false, fitted: false, doneGoal: null };
    el.innerHTML = '<div class="wm fixed"><div class="wm-area"><div class="wm-view" tabindex="0" role="application" aria-label="Work tree. Arrow keys move between goals, projects and tasks; Enter opens; S changes a task’s status; I changes a goal’s badge."><div class="wm-world"></div></div>' +
      '<div class="wm-panel" hidden></div></div><aside class="wm-tray" aria-label="Loose tasks" data-drop-tray="1"></aside><div class="wm-outline" hidden></div><div class="wm-tip" role="tooltip" hidden></div><div class="wm-ghost" hidden></div></div>';
    var root = el.querySelector(".wm"), view = el.querySelector(".wm-view"), world = el.querySelector(".wm-world"), tray = el.querySelector(".wm-tray"), panel = el.querySelector(".wm-panel"), outline = el.querySelector(".wm-outline"), ghost = el.querySelector(".wm-ghost"), tip = el.querySelector(".wm-tip");
    var L = null;
    function colour(g) { var c = I.colourOf(g, g.index); return S.theme === "dark" ? I.darkOf(c) : c; }
    function badge(g) { return '<span class="wm-badge">' + I.badge(g, S.urls) + "</span>"; }

    /* ---------- drawing ---------- */
    function cardHTML(t, g, extra, inTray) {
      var col = colour(g), when = t.date ? dm(t.date) + (t.time ? " " + t.time : "") : "";
      var lab = t.code + ": " + t.title + ". " + TS[t.status] + ", " + ({ high: "high", mid: "medium", low: "low" }[t.priority || "mid"]) + " priority" + (t.overdue ? ", overdue" : "") + (when ? ", due " + when : "") + (t.minutes ? ", " + dur(t.minutes) + (t.default_duration ? " (default)" : "") : "");
      return '<div class="wm-card pp-glowc pr-' + (t.priority || "mid") + " " + t.status + (t.overdue ? " late" : "") + '" style="--g:' + col + (extra || "") + '" data-card="' + esc(t.id) + '" data-goal="' + esc(g.id) + '">' +
        '<button type="button" class="wm-cmain" data-nav="1" data-open-task="' + esc(t.id) + '" aria-label="' + esc(lab) + '"><span class="wm-code">' + esc(t.code) + '</span><b class="wm-ct">' + esc(t.title) + "</b>" +
        '<span class="wm-cm">' + (when ? '<time>' + esc(when) + "</time>" : "") + (t.minutes ? "<span>" + esc(dur(t.minutes)) + (t.default_duration ? " · default" : "") + "</span>" : "") + "</span></button>" +
        '<button type="button"' + (inTray ? "" : ' tabindex="-1"') + ' class="wm-st st-' + t.status + '" data-status-of="' + esc(t.id) + '" data-status="' + t.status + '" title="' + esc(TS[t.status] + " · click: " + TS[NEXT[t.status]]) + '" aria-label="' + esc("Status " + TS[t.status] + ". Change to " + TS[NEXT[t.status]]) + '"><i></i></button>' +
        (t.overdue ? '<span class="wm-late" aria-hidden="true"></span>' : "") + "</div>";
    }
    function nodeHTML(n) {
      var g = n.g, col = colour(g), pos = "left:" + n.x + "px;top:" + n.y + "px;width:" + n.w + "px;height:" + n.h + "px;--g:" + col;
      if (n.kind === "goal") return '<div class="wm-node pp-glowc wm-goal" style="' + pos + '" data-node="' + esc(n.id) + '" data-goal-node="' + esc(g.id) + '" data-drop-goal="' + esc(g.id) + '"><button type="button" class="wm-nb" data-nav="1" data-open-goal="' + esc(g.id) + '" aria-label="' + esc("Goal: " + g.title + ", " + g.projects.length + " projects") + '">' + badge(g) + '<span class="wm-gt"><span class="lab">Goal</span><b>' + esc(g.title) + "</b><small>" + g.projects.length + (g.projects.length === 1 ? " project" : " projects") + (g.done.length ? " · " + g.done.length + " done" : "") + '</small></span></button><button type="button" tabindex="-1" class="wm-ico" data-picker="goal" data-id="' + esc(g.id) + '" aria-label="' + esc("Change the badge of " + g.title) + '" title="Change the badge">✎</button></div>';
      if (n.kind === "done") return '<div class="wm-node pp-glowc wm-done" style="' + pos + '" data-node="' + esc(n.id) + '"><button type="button" class="wm-nb" data-nav="1" data-done-goal="' + esc(g.id) + '" aria-expanded="' + (S.doneGoal === g.id) + '" aria-label="' + esc(g.done.length + " done projects of " + g.title + ". Open the list") + '"><span>done (' + g.done.length + ")</span></button></div>";
      if (n.kind === "goaltasks") return '<div class="wm-node pp-glowc wm-gtasks" style="' + pos + '" data-node="' + esc(n.id) + '" data-drop-goal="' + esc(g.id) + '"><button type="button" class="wm-nb" data-nav="1" data-expand="' + esc(n.id) + '" aria-expanded="' + !!n.open + '" aria-label="' + esc("Tasks under " + g.title + " with no project, " + n.count + " open. " + (n.open ? "Collapse" : "Expand")) + '"><span class="wm-chev" aria-hidden="true">' + (n.open ? "▾" : "▸") + '</span><span class="lab">Under the goal, no project · ' + n.count + " open</span></button></div>";
      var p = n.p, quiet = p.status === "waiting" || p.status === "paused";
      var dl = !quiet && p.deadline ? '<span class="wm-dl"><time>' + esc(dm(p.deadline.date)) + "</time>" + (p.deadline.kind === "project due" ? " due" : " · " + esc(p.deadline.title)) + "</span>" : '<span class="wm-dl none">' + (quiet ? ST[p.status] : "no deadline") + "</span>";
      return '<div class="wm-node pp-glowc wm-proj ' + p.status + '" style="' + pos + '" data-node="' + esc(p.id) + '" data-project-node="' + esc(p.id) + '" data-goal="' + esc(g.id) + '" data-drop-project="' + esc(p.id) + '">' +
        '<button type="button" class="wm-nb" data-nav="1" data-expand="' + esc(p.id) + '" aria-expanded="' + !!n.open + '" aria-label="' + esc("Project: " + p.title + ", " + ST[p.status] + (p.deadline && !quiet ? ", next " + dm(p.deadline.date) : "") + ", " + p.open.length + " open tasks. Enter " + (n.open ? "collapses" : "expands") + " its tasks; O opens the project") + '">' +
        '<span class="wm-pi"><svg class="wm-ring" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="22" class="r-' + p.status + '"/></svg>' + I.projectIcon(p, S.urls) + '</span><span class="wm-pt"><b>' + esc(p.title) + '</b><span class="wm-ps">' + ST[p.status] + " · " + p.open.length + " open</span>" + dl + '</span><span class="wm-chev" aria-hidden="true">' + (n.open ? "▾" : "▸") + "</span></button>" +
        '<button type="button" class="wm-popen" data-nav="1" data-open-project="' + esc(p.id) + '" aria-label="' + esc("Open the project page: " + p.title) + '" title="Open the project page">Open</button></div>';
    }
    function edgeD(e) { if (e.col) { var sx = e.from.x + (e.task ? 11 : 9), sy = e.from.y + e.from.h; return "M" + sx + " " + sy + "V" + (e.to.y + (e.to.h || 30) / 2) + "H" + e.to.x; } var a = e.from, b = e.to, x1 = a.x + a.w / 2, y1 = a.y + a.h, x2 = b.x + b.w / 2, y2 = b.y, my = y1 + (y2 - y1) / 2; return "M" + x1 + " " + y1 + "V" + my + "H" + x2 + "V" + y2; }
    function draw() {
      if (!S.model) return;
      S.phone = el.clientWidth < 700;
      root.classList.toggle("phone", S.phone);
      if (S.phone) { drawOutline(); drawTray(); return; }
      /* one screen: the column layout fills the view's width and fits its height (see layoutCols) */
      var vr = view.getBoundingClientRect(), vw = Math.max(320, vr.width - 24), vh = Math.max(200, vr.height - 24);
      L = M.layoutCols(S.model, S.expanded, vw, vh, S.doneOpen);
      root.classList.add("cols");
      var svg = '<svg class="wm-lines" width="' + (L.w + 200) + '" height="' + (L.h + 200) + '" aria-hidden="true">' + L.edges.map(function (e) { return '<path' + (e.task ? ' class="twig"' : "") + ' d="' + edgeD(e) + '" style="--g:' + colour(e.to.g) + '" data-edge-goal="' + esc(e.goal) + '"' + (e.project ? ' data-edge-project="' + esc(e.project) + '"' : "") + "/>"; }).join("") +
        "</svg>";
      var html = svg + L.nodes.map(nodeHTML).join("");
      L.cols.forEach(function (c) {
        var inAttr = c.node.p ? ' data-in-project="' + esc(c.node.p.id) + '"' : ' data-in-goal="' + esc(c.goal.id) + '"';
        html += c.cards.map(function (cd) { return '<div class="wm-cwrap" style="left:' + cd.x + "px;top:" + cd.y + "px;width:" + cd.w + 'px"' + inAttr + ">" + cardHTML(cd.t, c.goal) + "</div>"; }).join("");
        if (c.expanded && !c.cards.length && !c.doneLine) html += '<p class="wm-none" style="left:' + (c.node.x + 22) + "px;top:" + (c.node.y + c.node.h + 4) + 'px">No open tasks.</p>';
        if (c.doneLine) {
          var dl0 = c.doneLine;
          html += '<button type="button" class="wm-doneline" data-nav="1" data-done-tasks="' + esc(c.doneKey) + '" aria-expanded="' + dl0.open + '" aria-label="' + esc(c.done.length + " done tasks, " + (dl0.open ? "shown. Hide them" : "hidden. Show them")) + '" style="left:' + dl0.x + "px;top:" + dl0.y + "px;width:" + dl0.w + 'px">' + (dl0.open ? "▾ " : "▸ ") + "done (" + c.done.length + ")</button>";
          html += c.doneCards.map(function (cd) { return '<div class="wm-cwrap faded" style="left:' + cd.x + "px;top:" + cd.y + "px;width:" + cd.w + 'px"' + inAttr + '><div class="wm-dcard" style="--g:' + colour(c.goal) + '"><button type="button" data-nav="1" data-open-task="' + esc(cd.t.id) + '" aria-label="' + esc("Done: " + cd.t.code + " " + cd.t.title) + '"><span class="wm-code">' + esc(cd.t.code) + "</span> " + esc(cd.t.title) + "</button></div></div>"; }).join("");
        }
      });
      if (S.doneGoal) { var gd = S.model.goals.filter(function (g) { return g.id === S.doneGoal; })[0], dn = L.nodes.filter(function (n) { return n.kind === "done" && n.g.id === S.doneGoal; })[0]; if (gd && dn) html += '<div class="wm-donelist" style="left:' + dn.x + "px;top:" + (dn.y + dn.h + 8) + 'px"><p class="lab">Done projects</p>' + gd.done.map(function (p) { return '<button type="button" data-nav="1" data-open-project="' + esc(p.id) + '">' + esc(p.title) + "</button>"; }).join("") + "</div>"; }
      world.innerHTML = html; world.style.width = L.w + 200 + "px"; world.style.height = L.h + 200 + "px";
      fit(); drawTray(); hl();
      var f = S.focus && world.querySelector(sel(S.focus)); setRoving(f || world.querySelector("[data-nav]"));
    }
    function drawTray() {
      var lo = S.model.loose, dummy = { id: "", title: "", index: 0, colour: null };
      tray.innerHTML = '<header class="wm-th"><span class="lab">Loose tasks · ' + lo.length + '</span><p class="wm-tn">Work tasks with no project. Drag one onto a project or a goal, or open it and use “Move to project…”.</p></header>' +
        (lo.length ? '<div class="wm-tcards">' + lo.map(function (t) { return cardHTML(t, dummy, ";--g:var(--ui-faint)", true); }).join("") + "</div>" : '<p class="none">None: every Work task belongs somewhere.</p>');
    }
    function drawOutline() {
      var h = S.model.goals.map(function (g) {
        var col = colour(g);
        return '<details class="wo-goal" open style="--g:' + col + '"><summary>' + badge(g) + "<b>" + esc(g.title) + "</b><small>" + g.projects.length + " projects</small></summary>" +
          g.projects.map(function (p) { return '<details class="wo-proj"><summary><span class="wm-pi sm">' + I.projectIcon(p, S.urls) + "</span><b>" + esc(p.title) + "</b><small>" + ST[p.status] + (p.deadline && p.status === "active" ? " · " + dm(p.deadline.date) : "") + " · " + p.open.length + ' open</small></summary><button type="button" class="pp-btn br sm" data-open-project="' + esc(p.id) + '">Open the project</button><div class="wo-cards">' + p.open.map(function (t) { return cardHTML(t, g); }).join("") + "</div>" + ((p.doneTasks || []).length ? '<details class="wo-done"><summary>done (' + p.doneTasks.length + ")</summary>" + p.doneTasks.map(function (t) { return '<button type="button" class="pp-btn quiet sm faded" data-open-task="' + esc(t.id) + '">' + esc(t.code + " " + t.title) + "</button>"; }).join("") + "</details>" : "") + "</details>"; }).join("") +
          (g.tasks.length ? '<details class="wo-proj"><summary><b>Under the goal</b><small>' + g.tasks.length + ' open</small></summary><div class="wo-cards">' + g.tasks.map(function (t) { return cardHTML(t, g); }).join("") + "</div></details>" : "") +
          (g.done.length ? '<details class="wo-proj"><summary><b>done (' + g.done.length + ")</b></summary>" + g.done.map(function (p) { return '<button type="button" class="pp-btn quiet sm" data-open-project="' + esc(p.id) + '">' + esc(p.title) + "</button>"; }).join("") + "</details>" : "") + "</details>";
      }).join("");
      outline.innerHTML = h; outline.hidden = false;
    }
    var sel = function (key) { return '[data-nav][data-open-project="' + key + '"],[data-nav][data-open-goal="' + key + '"],[data-nav][data-open-task="' + key + '"],[data-nav][data-expand="' + key + '"],[data-nav][data-done-goal="' + key + '"],[data-nav][data-done-tasks="' + key + '"]'; };
    function keyOf(b) { var d = b.dataset; return d.openProject || d.openGoal || d.openTask || d.expand || d.doneGoal || d.doneTasks || null; }
    function setRoving(b) { world.querySelectorAll('[data-nav][tabindex="0"]').forEach(function (x) { x.tabIndex = -1; }); world.querySelectorAll("[data-nav]").forEach(function (x) { if (x !== b) x.tabIndex = -1; }); if (b) b.tabIndex = 0; view.tabIndex = b ? -1 : 0; }

    /* ---------- view: pan and zoom ---------- */
    function apply() { world.style.transition = "none"; world.style.transformOrigin = "0 0"; world.style.transform = "translate(" + S.tx + "px," + S.ty + "px) scale(" + S.k + ")"; }
    /* fixed: the tree is scaled to fit the width and, when it can, the height (never above 1, never below 0.62);
       when it is still taller than the view, the view scrolls down (never sideways) */
    function fit() {
      if (!L) return; var r = view.getBoundingClientRect(), k = Math.min(1, (r.width - 24) / L.w);   // only a single goal wider than the view scales down
      S.k = k; S.tx = Math.max(12, (r.width - L.w * k) / 2); S.ty = 12; apply();
      view.classList.toggle("scrolls", L.h * k + 24 > r.height);
      world.style.marginBottom = "0"; view.style.setProperty("--wm-h", Math.ceil(L.h * k + 24) + "px");
    }
    function flyTo(n) { if (!n) return; var top = n.y * S.k + S.ty - 40; view.scrollTo({ top: Math.max(0, top), behavior: reduce ? "auto" : "smooth" }); }
    function ensureVisible(b) { var r = view.getBoundingClientRect(), br = b.getBoundingClientRect(); if (br.top < r.top + 8) view.scrollTop -= (r.top + 8 - br.top); else if (br.bottom > r.bottom - 8) view.scrollTop += (br.bottom - r.bottom + 8); }

    /* ---------- hover: a project's branch lights up, the rest fades ---------- */
    function hl() {
      var pid = S.hover; world.classList.toggle("focusing", !!pid);
      world.querySelectorAll(".hl").forEach(function (x) { x.classList.remove("hl"); });
      if (!pid) return; var p = S.model.projects[pid]; if (!p) return;
      world.querySelectorAll('[data-project-node="' + pid + '"],[data-goal-node="' + p.goal_id + '"],[data-in-project="' + pid + '"],[data-edge-project="' + pid + '"]').forEach(function (x) { x.classList.add("hl"); });
    }
    world.addEventListener("pointerover", function (e) { var n = e.target.closest("[data-project-node],[data-in-project]"); var pid = n ? n.dataset.projectNode || n.dataset.inProject : null; if (pid !== S.hover && !S.drag) { S.hover = pid; hl(); } });
    world.addEventListener("pointerleave", function () { if (S.hover) { S.hover = null; hl(); } });
    world.addEventListener("focusin", function (e) { var n = e.target.closest("[data-project-node],[data-in-project]"); S.hover = n ? n.dataset.projectNode || n.dataset.inProject : null; hl(); });

    /* ---------- pointer: pan, pinch, drag a node, drag a card ---------- */
    var pt = function (e) { var r = view.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    el.addEventListener("pointerdown", function (e) {
      if (S.phone || e.button > 0) return;
      var card = e.target.closest("[data-card]"), node = e.target.closest(".wm-goal,.wm-proj");
      if (e.target.closest("[data-status-of],.wm-tools,.wm-panel,.wm-ico,.wm-donelist,.wm-more,.wm-doneline")) return;
      if (card) { S.drag = { kind: "card", id: card.dataset.card, from: card.closest("[data-in-project]") ? card.closest("[data-in-project]").dataset.inProject : card.closest("[data-in-goal]") ? "goal:" + card.closest("[data-in-goal]").dataset.inGoal : "tray", x: e.clientX, y: e.clientY, moved: false, el: card }; return; }
      return;   // fixed tree: no panning, no pinch, no dragging nodes
    });
    el.addEventListener("pointermove", function (e) {
      if (S.pointers[e.pointerId]) S.pointers[e.pointerId] = pt(e);
      if (S.pinch && Object.keys(S.pointers).length === 2) { var ids = Object.keys(S.pointers), a = S.pointers[ids[0]], b = S.pointers[ids[1]], f = (Math.hypot(a[0] - b[0], a[1] - b[1]) || 1) / S.pinch.d, k = Math.max(0.25, Math.min(2.2, S.pinch.k * f)); S.tx = S.pinch.mx - (S.pinch.mx - S.pinch.tx) * k / S.pinch.k; S.ty = S.pinch.my - (S.pinch.my - S.pinch.ty) * k / S.pinch.k; S.k = k; apply(); return; }
      var D = S.drag; if (!D) return; var dx = e.clientX - D.x, dy = e.clientY - D.y;
      if (!D.moved && Math.hypot(dx, dy) < 6) return; if (!D.moved && D.kind !== "card") { try { view.setPointerCapture(e.pointerId); } catch (x) { /* already released */ } } D.moved = true;
      if (D.kind === "pan") { S.moved = true; S.tx = D.tx + dx; S.ty = D.ty + dy; apply(); view.classList.add("panning"); }
      else if (D.kind === "node") { D.n.x = D.ox + dx / S.k; D.n.y = D.oy + dy / S.k; D.el.style.left = D.n.x + "px"; D.el.style.top = D.n.y + "px"; D.el.classList.add("dragging"); }
      else if (D.kind === "card") {
        ghost.hidden = false; ghost.innerHTML = D.el.outerHTML; var r = el.getBoundingClientRect(); ghost.style.left = (e.clientX - r.left - 100) + "px"; ghost.style.top = (e.clientY - r.top - 20) + "px";
        var tgt = dropAt(e.clientX, e.clientY); el.querySelectorAll(".drop-over").forEach(function (x) { x.classList.remove("drop-over"); }); if (tgt) tgt.el.classList.add("drop-over");
      }
    });
    function dropAt(x, y) {
      var rt = el.getRootNode(), hit = (rt.elementsFromPoint ? rt.elementsFromPoint(x, y) : document.elementsFromPoint(x, y)) || [];
      for (var i = 0; i < hit.length; i++) { var h = hit[i]; if (!el.contains(h) || h.closest(".wm-ghost")) continue; var t = h.closest("[data-drop-project],[data-drop-goal],[data-drop-tray]"); if (t) return { el: t, project: t.dataset.dropProject, goal: t.dataset.dropGoal, tray: !!t.dataset.dropTray }; }
      return null;
    }
    var up = function (e) {
      delete S.pointers[e.pointerId];
      if (S.pinch) { if (Object.keys(S.pointers).length < 2) S.pinch = null; S.drag = null; return; }
      var D = S.drag; S.drag = null; view.classList.remove("panning"); ghost.hidden = true; el.querySelectorAll(".drop-over").forEach(function (x) { x.classList.remove("drop-over"); });
      if (!D || !D.moved) return;
      if (D.kind === "node") { D.el.classList.remove("dragging"); var kind = D.n.kind === "goal" ? "goal" : "project", pos = { x: Math.round(D.n.x), y: Math.round(D.n.y) }; var tg = kind === "goal" ? D.n.g : D.n.p; tg.map_pos = pos; if (o.onSavePos) o.onSavePos(kind, tg.id, pos); draw(); S.justDragged = true; setTimeout(function () { S.justDragged = false; }, 0); }
      if (D.kind === "card") { S.justDragged = true; setTimeout(function () { S.justDragged = false; }, 0); var t = dropAt(e.clientX, e.clientY); if (!t) return; if (t.project && t.project !== D.from) move(D.id, { project: t.project }); else if (t.goal && "goal:" + t.goal !== D.from) move(D.id, { goal: t.goal }); else if (t.tray && D.from !== "tray") move(D.id, { none: true }); }
    };
    el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
    /* the wheel scrolls the page (or the view when the tree is taller than it): no zoom */
    function move(id, to) { if (o.onMoveTask) Promise.resolve(o.onMoveTask(id, to)).then(function (msg) { if (o.onMsg) o.onMsg(msg || (to.none ? "Unlinked from its project. Undo is in the bar below." : "Linked.")); }); }

    /* ---------- clicks ---------- */
    el.addEventListener("click", function (e) {
      if (S.justDragged) { e.preventDefault(); return; }
      var t = e.target.closest("button,[data-pick-icon]"); if (!t) return; var d = t.dataset;

      if (d.statusOf) { var nx = NEXT[d.status]; if (o.onSetStatus) o.onSetStatus(d.statusOf, nx); return; }
      if (d.openProject) { if (o.onOpenProject) o.onOpenProject(d.openProject); return; }
      if (d.openGoal) { if (o.onOpenGoal) o.onOpenGoal(d.openGoal); return; }
      if (d.openTask) { openPanel(d.openTask); return; }
      if (d.expand) { S.expanded[d.expand] = !S.expanded[d.expand]; S.focus = d.expand; draw(); return; }
      if (d.doneTasks) { S.doneOpen[d.doneTasks] = !S.doneOpen[d.doneTasks]; S.focus = d.doneTasks; draw(); return; }
      if (d.doneGoal) { S.doneGoal = S.doneGoal === d.doneGoal ? null : d.doneGoal; S.focus = d.doneGoal; draw(); return; }
      if (d.picker) { S.picker = { kind: d.picker, id: d.id }; showPicker(t); return; }
      if (d.pickIcon != null && d.pickKind) { if (o.onSetIcon) Promise.resolve(o.onSetIcon(d.pickKind, d.pickId, d.pickIcon || null)).then(closePicker); return; }
      if (d.act === "close-picker") { closePicker(); return; }
      if (d.act === "close-panel") { closePanel(); return; }
    });
    el.addEventListener("change", function (e) { var f = e.target; if (f.dataset && f.dataset.pickUpload && f.files && f.files[0] && o.onUploadIcon) Promise.resolve(o.onUploadIcon(f.dataset.pickUpload, f.dataset.pickId, f.files[0])).then(closePicker, function (x) { if (o.onMsg) o.onMsg((x && x.message) || "The image could not be uploaded.", true); }); });
    var pick = null;
    function showPicker(anchor) { var want = S.picker; closePicker(); S.picker = want; pick = document.createElement("div"); pick.className = "wm-pickwrap"; var cur = S.model.goals.filter(function (g) { return g.id === S.picker.id; })[0]; pick.innerHTML = I.picker(S.picker.kind, S.picker.id, cur && cur.map_icon); root.appendChild(pick); var r = anchor.getBoundingClientRect(), rr = root.getBoundingClientRect(); pick.style.left = Math.max(8, Math.min(rr.width - 340, r.left - rr.left - 150)) + "px"; pick.style.top = (r.bottom - rr.top + 6) + "px"; var b = pick.querySelector("button"); if (b) b.focus(); }
    function closePicker() { if (pick) { pick.remove(); pick = null; } S.picker = null; }

    /* ---------- the task panel: edit without leaving the map ---------- */
    function findTask(id) {
      var out = null; S.model.goals.forEach(function (g) { g.projects.concat(g.done).forEach(function (p) { p.open.concat(p.doneTasks).forEach(function (t) { if (t.id === id) out = { t: t, g: g, p: p }; }); }); g.tasks.forEach(function (t) { if (t.id === id) out = { t: t, g: g, p: null }; }); });
      S.model.loose.forEach(function (t) { if (t.id === id) out = { t: t, g: null, p: null }; }); return out;
    }
    function openPanel(id) {
      var f = findTask(id); if (!f) return; S.panel = id; var t = f.t;
      var opts = '<option value="">No project (loose)</option>' + S.model.goals.map(function (g) { return '<optgroup label="' + esc(g.title) + '"><option value="goal:' + esc(g.id) + '"' + (!f.p && f.g && f.g.id === g.id ? " selected" : "") + ">Under the goal, no project</option>" + g.projects.map(function (p) { return '<option value="' + esc(p.id) + '"' + (f.p && f.p.id === p.id ? " selected" : "") + ">" + esc(p.title) + "</option>"; }).join("") + "</optgroup>"; }).join("");
      panel.innerHTML = '<form class="wm-pform" data-task-form="' + esc(id) + '"><header><span class="wm-code">' + esc(t.code) + '</span><button type="button" class="pp-btn icon sm" data-act="close-panel" aria-label="Close">×</button></header>' +
        '<label>Title<textarea class="pp-input" name="title" rows="2" maxlength="300" required>' + esc(t.title) + "</textarea></label>" +
        '<div class="wm-prow"><label>Due<input class="pp-input" type="date" name="date" value="' + esc(t.date || "") + '"></label><label>Time<input class="pp-input" type="time" name="time" value="' + esc(t.time || "") + '"></label><label>Minutes<input class="pp-input" type="number" min="5" max="1440" step="5" name="minutes" value="' + esc(t.minutes && !t.default_duration ? t.minutes : "") + '" placeholder="' + esc(t.minutes || 30) + ' (default)"></label></div>' +
        '<fieldset class="wm-pst"><legend>Status</legend>' + ["open", "waiting", "done"].map(function (s) { return '<label><input type="radio" name="status" value="' + s + '"' + (t.status === s ? " checked" : "") + ">" + TS[s] + "</label>"; }).join("") + "</fieldset>" +
        '<label>Move to project…<select class="pp-input" name="move">' + opts + "</select></label>" +
        '<div class="wm-pacts"><button class="pp-btn br primary">Save</button><button type="button" class="pp-btn br" data-open-in-things="' + esc(id) + '">Open in Things</button></div></form>';
      panel.hidden = false; var ta = panel.querySelector("textarea"); if (ta) ta.focus();
    }
    function closePanel() { var id = S.panel; panel.hidden = true; panel.innerHTML = ""; S.panel = null; var b = id && el.querySelector('[data-open-task="' + id + '"]'); if (b) b.focus(); }
    panel.addEventListener("click", function (e) { var b = e.target.closest("[data-open-in-things]"); if (b && o.onOpenTask) o.onOpenTask(b.dataset.openInThings); });
    panel.addEventListener("submit", function (e) {
      e.preventDefault(); var f = e.target, id = f.dataset.taskForm, F = findTask(id); if (!F) return;
      var v = function (n) { return f.elements[n] ? String(f.elements[n].value || "").trim() : ""; }, st = (f.querySelector('input[name="status"]:checked') || {}).value || F.t.status;
      var patch = { title: v("title"), date: v("date") || null, time: v("time") || null, minutes: v("minutes") ? +v("minutes") : null, status: st };
      var mv = v("move"), cur = F.p ? F.p.id : F.g ? "goal:" + F.g.id : "";
      Promise.resolve(o.onSaveTask ? o.onSaveTask(id, patch) : null).then(function () { if (mv !== cur) move(id, mv === "" ? { none: true } : /^goal:/.test(mv) ? { goal: mv.slice(5) } : { project: mv }); closePanel(); });
    });
    el.addEventListener("keydown", function (e) { if (e.key === "Escape") { if (pick) { closePicker(); return; } if (S.panel) { closePanel(); return; } } });

    /* ---------- keyboard on the map: arrows move to the nearest node or card in that direction ---------- */
    view.addEventListener("keydown", function (e) {
      var k = e.key, cur = e.target.closest ? e.target.closest("[data-nav]") : null;
      if ((k === "s" || k === "S") && cur && cur.dataset.openTask) { var stb = cur.parentNode.querySelector("[data-status-of]"); if (stb) { e.preventDefault(); stb.click(); } return; }
      if ((k === "o" || k === "O") && cur && cur.dataset.expand && S.model.projects[cur.dataset.expand]) { e.preventDefault(); if (o.onOpenProject) o.onOpenProject(cur.dataset.expand); return; }
      if ((k === "i" || k === "I") && cur && cur.dataset.openGoal) { var ib = cur.parentNode.querySelector("[data-picker]"); if (ib) { e.preventDefault(); S.picker = { kind: "goal", id: cur.dataset.openGoal }; showPicker(ib); } return; }

      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].indexOf(k) < 0) return;
      e.preventDefault();
      var all = [].slice.call(world.querySelectorAll("[data-nav]")); if (!all.length) return;
      if (!cur) { all[0].focus(); return; }
      var c = cur.getBoundingClientRect(), cx = c.left + c.width / 2, cy = c.top + c.height / 2, best = null, bd = 1e9;
      all.forEach(function (b) { if (b === cur) return; var r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, dx = x - cx, dy = y - cy;
        var okDir = k === "ArrowRight" ? dx > 4 && Math.abs(dy) <= Math.abs(dx) * 1.5 : k === "ArrowLeft" ? dx < -4 && Math.abs(dy) <= Math.abs(dx) * 1.5 : k === "ArrowDown" ? dy > 4 && Math.abs(dx) <= Math.abs(dy) * 2.5 : dy < -4 && Math.abs(dx) <= Math.abs(dy) * 2.5;
        if (!okDir) return; var dd = Math.hypot(dx, dy * (k === "ArrowLeft" || k === "ArrowRight" ? 2.5 : 1)); if (dd < bd) { bd = dd; best = b; } });
      if (best) { setRoving(best); best.focus({ preventScroll: true }); ensureVisible(best); S.focus = keyOf(best); }
    });
    view.addEventListener("focus", function () { var b = world.querySelector('[data-nav][tabindex="0"]') || world.querySelector("[data-nav]"); if (b) b.focus({ preventScroll: true }); });
    world.addEventListener("focusin", function (e) { var b = e.target.closest("[data-nav]"); if (b) { setRoving(b); S.focus = keyOf(b); } });
    // until the owner moves the map, it keeps fitting itself (the page and its styles settle after the first draw)
    var lastW = 0, lastH = 0;
    var ro = window.ResizeObserver ? new ResizeObserver(function () { var ph = el.clientWidth < 700; if (S.model && ph !== S.phone) { outline.hidden = !ph; draw(); return; } var r = view.getBoundingClientRect(); if (L && (Math.abs(r.width - lastW) > 4 || Math.abs(r.height - lastH) > 4)) { lastW = r.width; lastH = r.height; draw(); } }) : null; if (ro) { ro.observe(el); ro.observe(view); }

    return {
      set: function (model, urls, theme) { S.model = model; S.urls = urls || {}; if (theme) S.theme = theme; outline.hidden = true; draw(); if (S.panel) { if (findTask(S.panel)) openPanel(S.panel); else closePanel(); } },
      fly: function (projectId) { if (!L) return; var n = L.nodes.filter(function (x) { return x.id === projectId; })[0]; flyTo(n); var b = n && world.querySelector('[data-open-project="' + projectId + '"]'); if (b) { setRoving(b); b.focus({ preventScroll: true }); } S.hover = projectId; hl(); setTimeout(function () { if (S.hover === projectId) { S.hover = null; hl(); } }, 1600); },
      fit: function () { fit(); }, refit: function () { draw(); },
      layout: function () { return L; }, state: function () { return { k: S.k, tx: S.tx, ty: S.ty, phone: S.phone, panel: S.panel, hover: S.hover }; },
      destroy: function () { if (ro) ro.disconnect(); el.innerHTML = ""; }
    };
  };
})();
