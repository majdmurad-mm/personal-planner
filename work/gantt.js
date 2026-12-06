/* The Work Timeline (Data pass): the same goals and projects as the tree, as a Gantt chart that fits the width.
   Rows are grouped under their goal. A project's bar runs from its start (or when it was made) to its due date;
   deadline tasks are ticks with a small flag, milestones are diamonds, a line marks today. Projects without a due
   date wait in an "Undated" row (with the count) as chips. The window is a month or a quarter, moved with ‹ ›.
   Every bar, mark and chip is a real button: click or Enter opens the project (or the task). Colour is never the only
   cue: the status word and the date go with every bar, and marks have their own shapes. Read-only. */
(function () {
  var G = window.PPWorkGantt = {};
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var ms = function (d) { return Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)); };
  var dm = function (d) { return d ? +d.slice(8, 10) + " " + MON[+d.slice(5, 7) - 1] : ""; };
  var dmy = function (d) { return d ? dm(d) + " " + d.slice(0, 4) : ""; };
  var ST = { active: "Active", waiting: "Waiting", paused: "Paused", done: "Done" };
  /* the window: { mode: "month" | "quarter", y, m } → [from, to) as ms, and the month starts inside it */
  G.window = function (w) {
    var n = w.mode === "month" ? 1 : 3, m0 = w.mode === "month" ? w.m : Math.floor(w.m / 3) * 3, a = Date.UTC(w.y, m0, 1), b = Date.UTC(w.y, m0 + n, 1), months = [];
    for (var i = 0; i < n; i++) months.push(Date.UTC(w.y, m0 + i, 1));
    var label = w.mode === "month" ? MON[m0] + " " + w.y : "Q" + (m0 / 3 + 1) + " " + w.y + " · " + MON[m0] + "–" + MON[m0 + 2];
    return { a: a, b: b, months: months, label: label };
  };
  G.shift = function (w, dir) { var step = w.mode === "month" ? 1 : 3, d = new Date(Date.UTC(w.y, w.m + dir * step, 1)); return { mode: w.mode, y: d.getUTCFullYear(), m: d.getUTCMonth() }; };
  G.html = function (model, w, today, colour) {
    var W = G.window(w), span = W.b - W.a, pc = function (t) { return Math.max(0, Math.min(100, (t - W.a) / span * 100)); };
    var head = '<div class="gt-head" aria-hidden="true"><span class="gt-lab"></span><div class="gt-scale">' + W.months.map(function (t) {
      var d = new Date(t), next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
      var ticks = ""; if (w.mode === "month") for (var k = 1; k <= 31; k++) { var td = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), k); if (td >= next) break; if (k === 1 || k % 7 === 1) ticks += '<i style="left:' + pc(td).toFixed(2) + '%">' + k + "</i>"; }
      return '<span class="gt-mon" style="left:' + pc(t).toFixed(2) + "%;width:" + (pc(next) - pc(t)).toFixed(2) + '%">' + MON[d.getUTCMonth()] + "</span>" + ticks;
    }).join("") + "</div></div>";
    var tNow = ms(today), todayLine = tNow >= W.a && tNow < W.b ? '<span class="gt-today" style="--x:' + pc(tNow).toFixed(2) + '"><b>today</b></span>' : "";
    var undated = [], rows = "";
    model.goals.forEach(function (g) {
      var col = colour(g), projs = g.projects.concat(g.done), body = "";
      projs.forEach(function (p) {
        if (!p.due) { undated.push({ p: p, g: g, col: colour.project ? colour.project(p, g) : col }); return; }
        var s = p.start && p.start <= p.due ? ms(p.start) : ms(p.due), e = ms(p.due) + 864e5;
        var inWin = e > W.a && s < W.b, marks = (p.marks || []).filter(function (m) { var t = ms(m.date); return t >= W.a && t < W.b; });
        if (!inWin && !marks.length) return;
        var x0 = pc(s), x1 = pc(e), lab = p.title + ", " + ST[p.status] + ", " + (p.start ? "from " + dmy(p.start) + " " : "") + "due " + dmy(p.due);
        var pcol = colour.project ? colour.project(p, g) : col;   // V2.9.2: each project's own shade, as in the tree
        var bar = inWin ? '<button type="button" class="gt-bar st-' + p.status + (s < W.a ? " cut-l" : "") + (e > W.b ? " cut-r" : "") + '" style="left:' + x0.toFixed(2) + "%;width:" + Math.max(0.8, x1 - x0).toFixed(2) + "%;--g:" + pcol + (window.PPColour && /^#/.test(pcol) ? ";--gt:" + window.PPColour.readableText(pcol) : "") + '" data-gt-project="' + esc(p.id) + '" aria-label="' + esc(lab) + '" title="' + esc(lab) + '"><span>' + esc(p.title) + "</span></button>" : "";
        var mk = marks.map(function (m) {
          var t = ms(m.date), ml = (m.kind === "milestone" ? "Milestone: " : "Deadline: ") + m.title + ", " + dmy(m.date) + (m.done ? ", done" : "");
          return '<button type="button" class="gt-mk ' + (m.kind === "milestone" ? "ms" : "dl") + (m.done ? " done" : "") + '" style="left:' + pc(t).toFixed(2) + '%" ' + (m.kind === "deadline" ? 'data-gt-task="' + esc(m.id) + '"' : 'data-gt-project="' + esc(p.id) + '"') + ' aria-label="' + esc(ml) + '" title="' + esc(ml) + '"><i aria-hidden="true"></i></button>';
        }).join("");
        body += '<div class="gt-row"><span class="gt-lab"><button type="button" class="gt-name" data-gt-project="' + esc(p.id) + '">' + esc(p.title) + '</button><small>' + ST[p.status] + " · due " + dm(p.due) + '</small></span><div class="gt-track">' + bar + mk + "</div></div>";
      });
      if (body) rows += '<div class="gt-goal" style="--g:' + col + '"><div class="gt-gh"><span class="gt-sw" aria-hidden="true"></span>' + esc(g.title) + "</div>" + body + "</div>";
    });
    if (!rows) rows = '<p class="gt-none">No dated project or mark in ' + esc(W.label) + ". Move the window with ‹ ›.</p>";
    var und = '<div class="gt-undated"><span class="gt-lab"><b>Undated</b><small>' + undated.length + (undated.length === 1 ? " project" : " projects") + " without a due date</small></span><div class=\"gt-chips\">" +
      (undated.length ? undated.map(function (u) { return '<button type="button" class="pp-chip gt-chip" style="--g:' + u.col + '" data-gt-project="' + esc(u.p.id) + '"><i aria-hidden="true"></i>' + esc(u.p.title) + " · " + ST[u.p.status] + "</button>"; }).join("") : '<span class="soft">none</span>') + "</div></div>";
    var legend = '<p class="gt-legend"><span><i class="lg-bar"></i>project, start to due</span><span><i class="lg-dl"></i>deadline</span><span><i class="lg-ms"></i>milestone</span><span><i class="lg-td"></i>today</span><span><i class="lg-cut"></i>runs on outside the window</span></p>';
    return '<div class="gt" role="region" aria-label="Work timeline, ' + esc(W.label) + '"><div class="gt-bar-top"><div class="gt-sw2" role="group" aria-label="Window"><button type="button" class="pp-btn icon" data-gt-move="-1" aria-label="Earlier">‹</button><b class="gt-win">' + esc(W.label) + '</b><button type="button" class="pp-btn icon" data-gt-move="1" aria-label="Later">›</button></div>' +
      '<div class="pp-tabs gt-mode" role="group" aria-label="Window size"><button type="button" class="pp-tab" data-gt-mode="month" aria-pressed="' + (w.mode === "month") + '">Month</button><button type="button" class="pp-tab" data-gt-mode="quarter" aria-pressed="' + (w.mode === "quarter") + '">Quarter</button></div>' +
      '<button type="button" class="pp-btn br sm" data-gt-today="1">Today</button></div>' + head + '<div class="gt-body">' + todayLine + rows + "</div>" + und + legend + "</div>";
  };
})();
