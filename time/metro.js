/* The Life map (Time › Past › Life, and Future): a life drawn as a metro map on a canvas, edge to edge.
   Lanes (top to bottom): Places, Study and work, People, Health, Projects. Each thread runs on its own fixed lane in its
   pillar colour, straight, bending only at 45° where a thread branches off its group's main lane and merges back.
   Stations come in three sizes (small, medium, big); only big ones get a label, on a thin leader line in a free row
   above or below the lanes, so labels never overlap and are never cut off (the rest show on hover or focus). Major
   moments are concentric bursts. Place chapters are faint bands across all lanes. Small ticks along the lines show
   tasks, workouts, notes, contacts and day summaries; zoomed out they bundle to one mark per month, sized by count.
   The time scale is compressed by default (years with more data get more width) and can switch to even.
   Keyboard: the map itself takes ← → (move), + − (zoom), Home (whole life), End (today); every station and chapter
   is also a real button in a list next to the canvas, so Tab reaches them. Reduced motion: no animated zoom. */
(function () {
  var M = window.PPMetro = {};
  var DAY = 864e5, PAD = function (n) { return (n < 10 ? "0" : "") + n; };
  var ms = function (s) { return Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)); };
  var iso = function (t) { var d = new Date(t); return d.getUTCFullYear() + "-" + PAD(d.getUTCMonth() + 1) + "-" + PAD(d.getUTCDate()); };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var say = function (d, p) { if (!d) return ""; var y = d.slice(0, 4), m = MON[+d.slice(5, 7) - 1]; return p === "year" ? y : p === "month" ? m + " " + y : +d.slice(8, 10) + " " + m + " " + y; };
  /* lanes: key, label, pillar colour; a group may branch into sub-lanes */
  M.GROUPS = [
    { key: "places", label: "Places", pillar: "time" },
    { key: "study", label: "Study and work", pillar: "work" },
    { key: "people", label: "People", pillar: "people" },
    { key: "health", label: "Health", pillar: "health" },
    { key: "projects", label: "Projects", pillar: "work" }
  ];
  /* station size by milestone kind: big = turning points (with a burst), medium = notable, small = the rest */
  M.SIZE = { education: 3, work: 3, move: 3, travel: 2, health: 2, personal: 2, relationship: 2, event: 1, deadline: 2, due: 2, other: 1 };
  M.LANE_OF = { education: "study", work: "study", move: "places", travel: "places", personal: "people", relationship: "people", health: "health", event: "people", deadline: "projects", due: "projects", other: "places" };
  var R = { 1: 3.5, 2: 5.5, 3: 8 };

  M.mount = function (el, o) {
    o = o || {};
    var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.innerHTML = '<div class="mt-wrap"><canvas class="mt-cv" tabindex="0" role="img"></canvas><div class="mt-tip" role="tooltip" hidden></div></div>' +
      '<div class="mt-list sr-list" role="list" aria-label="Stations and chapters on the map"></div>';
    var wrap = el.querySelector(".mt-wrap"), cv = el.querySelector(".mt-cv"), tip = el.querySelector(".mt-tip"), list = el.querySelector(".mt-list"), cx = cv.getContext("2d");
    var S = { d: null, scale: o.scale || "compressed", u0: 0, u1: 1, W: 0, H: 0, dpr: 1, hover: null, sel: null, focus: null, raf: 0, col: {}, layout: null, drag: null, pointers: {}, anim: 0 };

    /* ---------- colours from the page's tokens ---------- */
    function colours() {
      var cs = getComputedStyle(el), g = function (k, d) { var v = cs.getPropertyValue(k).trim(); return v || d; };
      S.col = { ink: g("--ui-ink", "#1B1B19"), muted: g("--ui-muted", "#58564F"), faint: g("--ui-faint", "#8A877E"), line: g("--ui-line", "rgba(0,0,0,.18)"), strong: g("--ui-line-strong", "rgba(0,0,0,.4)"),
        dark: !!el.closest("[data-theme=dark]"), solid: !!(window.matchMedia && window.matchMedia("(prefers-reduced-transparency: reduce)").matches),
        paper: g("--surface-0", g("--ui-paper", "#F1EEE7")), card: g("--surface-2", g("--ui-card", "#F4F1EB")), bad: g("--p-bad", "#B23A26"), accent: g("--p-time", "#C2620A"), mono: g("--ui-mono", "monospace"),
        p: { health: g("--p-health", "#00793D"), money: g("--p-money", "#A18C0B"), time: g("--p-time", "#C2620A"), work: g("--p-work", "#BB4100"), people: g("--p-people", "#007AC5"), spirit: g("--p-spirit", "#4A4640"), skills: g("--p-skills", "#6331A0"), none: g("--ui-faint", "#8A877E") } };
    }
    var pc = function (p) { return S.col.p[p] || S.col.p.none; };

    /* ---------- the time scale: compressed (more width to years with more data) or even ---------- */
    var Y0, Y1, cum = [], wy = [];
    function buildScale() {
      var d = S.d; Y0 = +d.birth.slice(0, 4); Y1 = +d.end.slice(0, 4) + 1;
      var count = {}; (d.ticks || []).forEach(function (t) { var y = +t.date.slice(0, 4); count[y] = (count[y] || 0) + 1; });
      (d.milestones || []).forEach(function (m) { var y = +m.date.slice(0, 4); count[y] = (count[y] || 0) + 4; });
      var ty = +d.today.slice(0, 4), recent = 0; for (var k = ty - 2; k <= ty; k++) recent = Math.max(recent, count[k] || 0);
      cum = [0]; wy = [];
      for (var y = Y0; y < Y1; y++) {
        var n = y > ty ? recent * 0.5 : (count[y] || 0), w = S.scale === "even" ? 1 : 0.3 + 3.2 * Math.log10(1 + n);   // a year without data is 0.3 wide, a busy year 6–9 times that
        wy.push(w); cum.push(cum[cum.length - 1] + w);
      }
    }
    var U = function () { return cum[cum.length - 1]; };
    function u(date) {
      var t = typeof date === "number" ? date : ms(date), y = new Date(t).getUTCFullYear(); if (y < Y0) return 0; if (y >= Y1) return U();
      var a = Date.UTC(y, 0, 1), b = Date.UTC(y + 1, 0, 1), i = y - Y0; return cum[i] + wy[i] * (t - a) / (b - a);
    }
    function dateAt(uu) {
      uu = Math.max(0, Math.min(U() - 1e-9, uu)); var i = 0; while (i < wy.length - 1 && cum[i + 1] <= uu) i++;
      var y = Y0 + i, a = Date.UTC(y, 0, 1), b = Date.UTC(y + 1, 0, 1); return a + (b - a) * (uu - cum[i]) / wy[i];
    }
    var G = function () { return S.W < 560 ? 70 : 104; }, PW = function () { return S.W - G(); };
    var X = function (date) { return G() + (u(date) - S.u0) / (S.u1 - S.u0) * PW(); };
    var pxPerDay = function (date) { var t = typeof date === "number" ? date : ms(date); return Math.abs(X(t + DAY) - X(t)); };

    /* ---------- layout: lanes, label rows ---------- */
    function laneRows(items) {   // overlapping spans to sub-lanes (0 = the main lane)
      var ends = []; items.slice().sort(function (a, b) { return a.s - b.s; }).forEach(function (it) { var i = 0; while (ends[i] != null && ends[i] > it.s + DAY) i++; ends[i] = it.e; it.sub = i; });   // touching is not overlapping
      return Math.max(1, ends.length);
    }
    function build() {
      var d = S.d, today = ms(d.today), L = {}; buildScale();
      var ch = (d.chapters || []).map(function (c) { return Object.assign({}, c, { s: ms(c.start), e: c.end ? ms(c.end) : today }); });
      var groups = { places: ch.filter(function (c) { return c.kind === "place"; }), study: ch.filter(function (c) { return c.kind === "education" || c.kind === "work"; }), people: ch.filter(function (c) { return c.kind === "relationship" || c.kind === "other"; }), health: [], projects: [] };
      (d.health || []).forEach(function (h) { groups.health.push({ id: "h:" + h.start, title: h.title, s: ms(h.start), e: h.end ? ms(h.end) : today, bad: true, kind: "health" }); });
      (d.projects || []).forEach(function (p) { groups.projects.push(Object.assign({}, p, { s: ms(p.start), e: p.end ? ms(p.end) : today, kind: "project" })); });
      var y = 0, lanes = [], above = 3, LH = 20, GAP = 14;
      var topRows = above * 18 + 8; y = topRows;
      M.GROUPS.forEach(function (g) {
        var items = groups[g.key], n = Math.min(g.key === "projects" ? 3 : 4, laneRows(items));
        items.forEach(function (it) { if (it.sub >= n) it.sub = n - 1; });
        var lane = { key: g.key, label: g.label, pillar: g.pillar, y: y + 8, n: n, items: items, h: (n - 1) * LH + 16 };
        lane.yOf = function (sub) { return lane.y + sub * LH; };
        lanes.push(lane); L[g.key] = lane; y += lane.h + GAP;
      });
      var lanesBottom = y - GAP + 6, dayRow = lanesBottom + 4, bottomRows = dayRow + 26, axisY = bottomRows + 2 * 18 + 6;
      S.layout = { lanes: lanes, L: L, top: topRows, lanesBottom: lanesBottom, dayRow: dayRow, belowTop: bottomRows, axisY: axisY, H: axisY + 34, rowsAbove: above };
      // stations
      var st = [];
      (d.milestones || []).forEach(function (m) {
        var lk = m.lane || M.LANE_OF[m.kind] || "places", ln = L[lk] || L.places, sub = 0;
        if (m.chapter_id) { var c = ch.filter(function (x) { return x.id === m.chapter_id; })[0]; if (c) { var g2 = c.kind === "place" ? "places" : (c.kind === "education" || c.kind === "work") ? "study" : "people"; ln = L[g2]; var it = ln.items.filter(function (x) { return x.id === c.id; })[0]; sub = it ? it.sub : 0; } }
        var size = m.size || M.SIZE[m.kind] || 1;
        st.push({ id: m.id, title: m.title, date: m.date, t: ms(m.date), precision: m.precision || "day", kind: m.kind, lane: ln, sub: sub, size: size, burst: size === 3 || m.burst, proposed: !!m.proposed, pillar: m.pillar || (ln.key === "study" ? (m.kind === "education" ? "skills" : "work") : ln.pillar), future: m.date > d.today, sub2: m.sub || "" });
      });
      S.stations = st.sort(function (a, b) { return a.t - b.t; });
      // ticks: per day and bundled per month, per lane
      var perMonth = {}, perDay = {};
      (d.ticks || []).forEach(function (t) { var k = t.lane + "|" + t.date.slice(0, 7), kd = t.lane + "|" + t.date; perMonth[k] = (perMonth[k] || 0) + 1; perDay[kd] = (perDay[kd] || 0) + 1; });
      S.ticksM = Object.keys(perMonth).map(function (k) { var p = k.split("|"); return { lane: p[0], t: ms(p[1] + "-15"), n: perMonth[k], month: p[1] }; });
      S.ticksD = Object.keys(perDay).map(function (k) { var p = k.split("|"); return { lane: p[0], t: ms(p[1]), n: perDay[k], date: p[1] }; });
      S.maxM = Math.max.apply(null, S.ticksM.map(function (x) { return x.n; }).concat([1]));
      // the accessible list
      list.innerHTML = S.stations.map(function (s, i) { return '<button type="button" role="listitem" data-st="' + i + '">' + esc(s.title + ", " + say(s.date, s.precision) + (s.proposed ? ", proposed" : "")) + "</button>"; }).join("") +
        ch.map(function (c) { return '<button type="button" role="listitem" data-ch="' + esc(c.id) + '">' + esc("Chapter: " + c.title + ", " + say(c.start, c.start_precision) + " to " + (c.end ? say(c.end, c.end_precision) : "now") + (c.proposed ? ", proposed" : "")) + "</button>"; }).join("");
      S.chapters = ch;
    }

    /* ---------- drawing ---------- */
    function size() {
      var r = wrap.getBoundingClientRect(), W = Math.max(280, Math.floor(r.width)), H = S.layout ? S.layout.H : 440, dpr = Math.min(2, window.devicePixelRatio || 1);
      if (W !== S.W || H !== S.H || dpr !== S.dpr) { S.W = W; S.H = H; S.dpr = dpr; cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + "px"; cv.style.height = H + "px"; }
    }
    function req() { if (!S.raf) S.raf = requestAnimationFrame(function () { S.raf = 0; draw(); }); }
    function text(t, x, y, o2) {
      o2 = o2 || {}; cx.font = (o2.weight || 400) + " " + (o2.size || 12) + "px " + S.col.mono; cx.fillStyle = o2.color || S.col.ink; cx.textAlign = o2.align || "left"; cx.textBaseline = o2.base || "alphabetic"; cx.fillText(t, x, y);
    }
    var tw = function (t, sz, wt) { cx.font = (wt || 400) + " " + (sz || 12) + "px " + S.col.mono; return cx.measureText(t).width; };
    function draw() {
      if (!S.d) return; size(); var c = S.col, Lo = S.layout, W = S.W, H = S.H, today = ms(S.d.today);
      cx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0); cx.clearRect(0, 0, W, H); var g0 = G();
      cx.save(); cx.beginPath(); cx.rect(g0, 0, W - g0, H); cx.clip();
      var t0 = dateAt(S.u0), t1 = dateAt(S.u1), vis = function (t) { return t >= t0 - 40 * DAY && t <= t1 + 40 * DAY; }, ppd = pxPerDay((t0 + t1) / 2);
      S.hits = [];
      // the future is lighter
      var xt = X(today); if (xt < W) { cx.fillStyle = c.line; cx.globalAlpha = 0.25; cx.fillRect(Math.max(0, xt), Lo.top - 6, W - Math.max(0, xt), Lo.lanesBottom - Lo.top + 12); cx.globalAlpha = 1; }
      // chapter bands: where I lived, across all lanes, the name at the top when it fits
      S.chapters.filter(function (ch) { return ch.kind === "place" && ch.sub === 0; }).forEach(function (ch, i) {
        var a = X(ch.s), b = X(ch.e); if (b < 0 || a > W) return;
        cx.fillStyle = i % 2 ? c.line : c.strong; cx.globalAlpha = i % 2 ? 0.28 : 0.1; cx.fillRect(a, Lo.top - 6, b - a, Lo.lanesBottom - Lo.top + 12); cx.globalAlpha = 1;
        var w = tw(ch.title.toUpperCase(), 12, 500), xa = Math.max(a, g0) + 6;
        if (Math.min(b, W) - xa >= w + 6) text(ch.title.toUpperCase(), xa, Lo.top - 10, { size: 12, weight: 500, color: c.muted });
        S.hits.push({ type: "band", ch: ch, x0: a, x1: b, y0: Lo.top - 24, y1: Lo.top - 4 });
      });
      // year grid and the axis
      var pxY = X(Date.UTC(2001, 0, 1)) - X(Date.UTC(2000, 0, 1)), y0 = new Date(t0).getUTCFullYear(), y1 = new Date(t1).getUTCFullYear() + 1;
      cx.lineWidth = 1; var lastYL = -1e9, lastDL = -1e9;
      for (var yr = Math.max(Y0, y0); yr <= Math.min(Y1, y1); yr++) {
        var x = X(Date.UTC(yr, 0, 1)), dec = yr % 10 === 0, pyw = X(Date.UTC(yr + 1, 0, 1)) - x;
        if (dec || pyw > 7) { cx.strokeStyle = dec ? c.strong : c.line; cx.globalAlpha = dec ? 0.7 : 0.6; cx.beginPath(); cx.moveTo(x + 0.5, Lo.top - 2); cx.lineTo(x + 0.5, Lo.axisY); cx.stroke(); cx.globalAlpha = 1; }
        if (dec && x + 4 > lastDL + 8 && x >= g0) { text(String(yr) + "s", x + 4, Lo.axisY + 26, { size: 13, weight: 600, color: c.ink }); lastDL = x + 4 + tw(yr + "s", 13, 600); }
        if (pyw > 44 || (pyw > 26 && yr % 5 === 0) || (pyw > 12 && dec)) { var lw2 = tw(String(yr), 12), lx2 = pyw > 44 ? x + pyw / 2 - lw2 / 2 : x + 3; if (lx2 > lastYL + 8 && lx2 >= g0) { text(String(yr), lx2, Lo.axisY + 13, { size: 12, color: c.muted }); lastYL = lx2 + lw2; } }
        if (pyw > 600) for (var mo = 1; mo < 12; mo++) { var xm = X(Date.UTC(yr, mo, 1)), xn = X(Date.UTC(yr, mo + 1, 1)); cx.strokeStyle = c.line; cx.globalAlpha = 0.5; cx.beginPath(); cx.moveTo(xm + 0.5, Lo.lanesBottom); cx.lineTo(xm + 0.5, Lo.axisY); cx.stroke(); cx.globalAlpha = 1; if (xn - xm > 40) text(MON[mo], (xm + xn) / 2, Lo.axisY + 13, { size: 12, color: c.muted, align: "center" }); }
        if (pyw > 600) { var xj = X(Date.UTC(yr, 0, 1)), xf = X(Date.UTC(yr, 1, 1)); if (xf - xj > 40) text("Jan", (xj + xf) / 2, Lo.axisY + 2 + 11, { size: 12, color: c.muted, align: "center" }); }
      }
      cx.strokeStyle = c.strong; cx.beginPath(); cx.moveTo(0, Lo.axisY + 0.5); cx.lineTo(W, Lo.axisY + 0.5); cx.stroke();
      // lane labels at the left edge, on the page ground so they stay readable
      // lines: each group's main lane is a thin rail from birth to today; chapters run on it as thick lines,
      // a parallel chapter branches off at 45° and merges back
      Lo.lanes.forEach(function (ln) {
        var base = ln.yOf(0), birthX = X(S.d.birth), col0 = pc(ln.pillar);
        // the lane is a faint engraved channel: a darker line inside its top, a light line under it (depth pass)
        var chA = Math.max(g0, birthX), chB = Math.min(W, X(S.d.end)); if (chB > chA) { cx.fillStyle = c.dark ? "rgba(0,0,0,.22)" : "rgba(27,27,25,.045)"; cx.fillRect(chA, base - 6, chB - chA, 12); cx.fillStyle = c.dark ? "rgba(0,0,0,.45)" : "rgba(27,27,25,.10)"; cx.fillRect(chA, base - 6, chB - chA, 1); cx.fillStyle = c.dark ? "rgba(255,255,255,.05)" : "rgba(255,255,255,.7)"; cx.fillRect(chA, base + 6, chB - chA, 1); }
        cx.strokeStyle = col0; cx.globalAlpha = 0.35; cx.lineWidth = 1.5; cx.beginPath(); cx.moveTo(Math.max(0, birthX), base); cx.lineTo(Math.min(W, xt), base); cx.stroke();
        // ahead of today the rail goes on, dashed: deadlines, events and trips sit on it
        if (xt < W) { cx.setLineDash([5, 5]); cx.beginPath(); cx.moveTo(Math.max(0, xt), base); cx.lineTo(Math.min(W, X(S.d.end)), base); cx.stroke(); cx.setLineDash([]); } cx.globalAlpha = 1;
        ln.items.forEach(function (it) {
          var a = X(it.s), b = X(it.e); if (b < -40 || a > W + 40) return;
          var col = it.bad ? c.bad : pc(it.pillar || (ln.key === "study" ? (it.kind === "education" ? "skills" : "work") : ln.pillar)), yy = ln.yOf(it.sub), dy = yy - base;
          cx.strokeStyle = col; cx.lineWidth = ln.key === "projects" ? 3 : 4.5; cx.lineCap = "round"; cx.lineJoin = "round";
          if (it.proposed) cx.setLineDash([6, 4]); else cx.setLineDash([]);
          cx.beginPath();
          if (it.sub && Math.abs(dy) > 0 && b - a > Math.abs(dy) * 2.2) { cx.moveTo(a, base); cx.lineTo(a + Math.abs(dy), yy); cx.lineTo(b - Math.abs(dy), yy); cx.lineTo(b, base); }
          else { cx.moveTo(a, yy); cx.lineTo(Math.max(a + 2, b), yy); }
          cx.save(); cx.shadowColor = c.dark ? "rgba(0,0,0,.6)" : "rgba(27,27,25,.28)"; cx.shadowBlur = 3; cx.shadowOffsetY = 1.5; cx.stroke(); cx.restore(); cx.setLineDash([]);
          if (!it.proposed && !(it.sub && Math.abs(dy) > 0 && b - a > Math.abs(dy) * 2.2)) { cx.strokeStyle = "rgba(255,255,255," + (c.dark ? ".22" : ".4") + ")"; cx.lineWidth = 1; cx.beginPath(); cx.moveTo(a + 1, yy - 1.2); cx.lineTo(Math.max(a + 2, b) - 1, yy - 1.2); cx.stroke(); }
          S.hits.push({ type: it.kind === "project" ? "project" : it.bad ? "health" : "chapter", it: it, x0: a, x1: b, y: yy, lane: ln });
          // its name on the line when it fits (never cut: only when the whole text fits inside the visible part)
          var name = it.title || "", w = tw(name, 12, 500), va = Math.max(a, g0 + 4), vb = Math.min(b, W - 4);   // only inside the plot, never under the lane names
          var clash = S.stations.some(function (s2) { if (s2.lane !== ln || s2.sub !== it.sub) return false; var xs = X(s2.t); return xs > va + 2 && xs < va + w + 26; });
          if (!clash && ln.key !== "places" && vb - va > w + 24 && (it.sub || ln.n === 1)) { cx.fillStyle = S.col.paper; cx.fillRect(va + 10, yy - 7, w + 8, 14); text(name, va + 14, yy + 4, { size: 12, weight: 500, color: col }); }
        });
      });
      // density: ticks per day when zoomed in, one mark per month zoomed out (sized by count)
      var laneY = function (k) { var ln = Lo.L[k]; return ln ? ln.yOf(0) : null; };
      if (ppd >= 2.2) {
        S.ticksD.forEach(function (tk) { if (!vis(tk.t)) return; var x = X(tk.t), yy = laneY(tk.lane); if (yy == null) return; cx.strokeStyle = pc(Lo.L[tk.lane].pillar); cx.globalAlpha = 0.75; cx.lineWidth = Math.min(4, 1 + tk.n * 0.4); cx.beginPath(); cx.moveTo(x, yy + 5); cx.lineTo(x, yy + 11); cx.stroke(); cx.globalAlpha = 1; S.hits.push({ type: "tick", tk: tk, x: x, y: yy + 8, r: 4 }); });
      } else {
        S.ticksM.forEach(function (tk) { if (!vis(tk.t)) return; var x = X(tk.t), yy = laneY(tk.lane); if (yy == null) return; var r = 1.2 + Math.sqrt(tk.n / S.maxM) * 5.5; cx.fillStyle = pc(Lo.L[tk.lane].pillar); cx.globalAlpha = 0.32; cx.beginPath(); cx.arc(x, yy + 9 + r * 0.2, r, 0, Math.PI * 2); cx.fill(); cx.globalAlpha = 1; S.hits.push({ type: "bundle", tk: tk, x: x, y: yy + 9, r: Math.max(5, r) }); });
      }
      // today
      if (xt >= 0 && xt <= W) { cx.save(); if (!c.solid) { cx.shadowColor = c.accent; cx.shadowBlur = 10; } cx.strokeStyle = c.accent; cx.lineWidth = 2; cx.beginPath(); cx.moveTo(xt + 0.5, Lo.top - 6); cx.lineTo(xt + 0.5, Lo.axisY); cx.stroke(); cx.restore(); var tl = "TODAY", twd = tw(tl, 12, 600); var tx = Math.min(W - twd - 4, Math.max(4, xt - twd / 2)); cx.fillStyle = c.paper; cx.fillRect(tx - 3, Lo.axisY - 16, twd + 6, 15); text(tl, tx, Lo.axisY - 4, { size: 12, weight: 600, color: c.accent }); }
      // stations, bursts first
      var visible = S.stations.filter(function (s) { return vis(s.t); });
      visible.forEach(function (s) {
        var x = X(s.t), yy = s.lane.yOf(s.sub), r = R[s.size], col = pc(s.pillar);
        if (s.burst) {
          if (!c.solid) { var hg = cx.createRadialGradient(x, yy, r, x, yy, r + 20); hg.addColorStop(0, col); hg.addColorStop(1, "rgba(0,0,0,0)"); cx.globalAlpha = c.dark ? 0.34 : 0.2; cx.fillStyle = hg; cx.beginPath(); cx.arc(x, yy, r + 20, 0, Math.PI * 2); cx.fill(); }
          [r + 5, r + 10, r + 15].forEach(function (rr, i) { cx.strokeStyle = col; cx.globalAlpha = 0.6 - i * 0.16; cx.lineWidth = 1.2; cx.beginPath(); cx.arc(x, yy, rr, 0, Math.PI * 2); cx.stroke(); }); cx.globalAlpha = 1; }
      });
      visible.forEach(function (s) {
        var x = X(s.t), yy = s.lane.yOf(s.sub), r = R[s.size], col = pc(s.pillar), on = S.hover === s || S.sel === s.id || S.focus === s;
        var rr2 = r + (on ? 2 : 0), dg = cx.createRadialGradient(x - rr2 * 0.35, yy - rr2 * 0.45, 0.5, x, yy, rr2); dg.addColorStop(0, c.dark ? "#3A424C" : "#FFFFFF"); dg.addColorStop(1, s.future ? c.paper : c.card);
        cx.save(); cx.shadowColor = c.dark ? "rgba(0,0,0,.65)" : "rgba(27,27,25,.3)"; cx.shadowBlur = s.size === 3 ? 6 : 4; cx.shadowOffsetY = 2; cx.fillStyle = dg; cx.beginPath(); cx.arc(x, yy, rr2, 0, Math.PI * 2); cx.fill(); cx.restore();
        cx.strokeStyle = col; cx.lineWidth = s.size === 3 ? 3 : 2.2; if (s.proposed) cx.setLineDash([3, 2.5]);
        cx.beginPath(); cx.arc(x, yy, rr2, 0, Math.PI * 2); cx.stroke(); cx.setLineDash([]);
        if (s.size >= 2 && !s.proposed) { cx.fillStyle = col; cx.beginPath(); cx.arc(x, yy, r * 0.38, 0, Math.PI * 2); cx.fill(); }
        if (on) { cx.strokeStyle = c.ink; cx.lineWidth = 1.5; cx.beginPath(); cx.arc(x, yy, r + 5, 0, Math.PI * 2); cx.stroke(); }
        S.hits.push({ type: "station", s: s, x: x, y: yy, r: r + 5 });
      });
      // labels for big stations: rows above (upper lanes) or below (lower lanes); a label that finds no free row is not drawn
      var rowsA = [], rowsB = [], n = Lo.rowsAbove, mid = (Lo.top + Lo.lanesBottom) / 2;
      for (var i = 0; i < n; i++) { rowsA.push([]); if (i < 2) rowsB.push([]); }
      visible.filter(function (s) { return s.size === 3 || S.sel === s.id; }).forEach(function (s) {
        var x = X(s.t); if (x < g0 - 2 || x > W + 2) return;
        var yy = s.lane.yOf(s.sub), up = yy < mid, label = s.title + " · " + say(s.date, s.precision), w = tw(label, 12, 500) + 10;
        if (w > W - g0 - 8) { label = s.title; w = tw(label, 12, 500) + 10; } if (w > W - g0 - 8) return;
        var lx = Math.max(g0 + 4, Math.min(W - 4 - w, x - w / 2)), rows = up ? rowsA : rowsB;
        for (var k = 0; k < rows.length; k++) {
          var free = rows[k].every(function (q) { return lx + w + 8 < q[0] || lx > q[1] + 8; });
          if (!free) continue;
          rows[k].push([lx, lx + w]);
          var ry = up ? Lo.top - 30 - k * 18 : Lo.belowTop + 14 + k * 18;
          cx.strokeStyle = c.strong; cx.lineWidth = 1; cx.beginPath(); cx.moveTo(x + 0.5, up ? yy - R[s.size] - 3 : yy + R[s.size] + 3); cx.lineTo(x + 0.5, up ? ry + 4 : ry - 12); cx.stroke();
          cx.save(); cx.shadowColor = c.dark ? "rgba(0,0,0,.6)" : "rgba(27,27,25,.22)"; cx.shadowBlur = 5; cx.shadowOffsetY = 2; cx.fillStyle = c.card; cx.fillRect(lx, ry - 12, w, 16); cx.restore(); cx.fillStyle = c.dark ? "rgba(255,255,255,.10)" : "rgba(255,255,255,.9)"; cx.fillRect(lx + 1, ry - 11, w - 2, 1); cx.strokeStyle = pc(s.pillar); cx.lineWidth = 1; if (s.proposed) cx.setLineDash([3, 2]); cx.strokeRect(lx + 0.5, ry - 11.5, w - 1, 15); cx.setLineDash([]);
          text(label, lx + 5, ry, { size: 12, weight: 500, color: c.ink });
          S.hits.push({ type: "station", s: s, x0: lx, x1: lx + w, y0: ry - 12, y1: ry + 4 });
          break;
        }
      });
      // days you can open: a strip of day cells once a day is wide enough
      if (ppd >= 16) {
        var dA = Math.floor(t0 / DAY) * DAY;
        for (var tday = dA; tday <= t1 + DAY; tday += DAY) {
          var xa2 = X(tday), xb2 = X(tday + DAY); if (xb2 < 0 || xa2 > W) continue;
          var dd = iso(tday), isT = dd === S.d.today, wk = new Date(tday).getUTCDay(), weekend = wk === 0 || wk === 6;
          cx.fillStyle = isT ? c.accent : weekend ? c.line : c.card; cx.globalAlpha = isT ? 0.9 : 1; cx.fillRect(xa2 + 1, Lo.dayRow, xb2 - xa2 - 2, 20); cx.globalAlpha = 1;
          cx.strokeStyle = c.line; cx.strokeRect(xa2 + 1.5, Lo.dayRow + 0.5, xb2 - xa2 - 3, 19);
          if (xb2 - xa2 > 22) text(String(new Date(tday).getUTCDate()), (xa2 + xb2) / 2, Lo.dayRow + 14, { size: 12, color: isT ? c.paper : c.ink, align: "center" });
          S.hits.push({ type: "day", date: dd, x0: xa2, x1: xb2, y0: Lo.dayRow, y1: Lo.dayRow + 20 });
        }
      }
      cx.restore();
      // lane names in the gutter at the left; the plot never draws under them
      Lo.lanes.forEach(function (ln) { var words = ln.label === "Study and work" ? (g0 < 100 ? "Study" : "Study, work") : ln.label; text(words, 6, ln.yOf(0) + 4, { size: 12, weight: 500, color: c.muted }); cx.strokeStyle = pc(ln.pillar); cx.lineWidth = 2; cx.beginPath(); cx.moveTo(g0 - 12, ln.yOf(0)); cx.lineTo(g0 - 2, ln.yOf(0)); cx.stroke(); });
      cx.strokeStyle = c.line; cx.beginPath(); cx.moveTo(g0 + 0.5, Lo.top - 6); cx.lineTo(g0 + 0.5, Lo.axisY); cx.stroke();
      cv.setAttribute("aria-label", "Life map from " + iso(t0).slice(0, 4) + " to " + iso(t1).slice(0, 4) + ". " + S.stations.length + " stations. Arrow keys move, plus and minus zoom. The list after the map holds every station and chapter.");
    }

    /* ---------- view ---------- */
    function clamp() {
      var span = S.u1 - S.u0, total = U(), minSpan = (wy[wy.length - 1] || 1) * 10 / 365;
      if (span < minSpan) { var m2 = (S.u0 + S.u1) / 2; S.u0 = m2 - minSpan / 2; S.u1 = m2 + minSpan / 2; span = minSpan; }
      if (span > total * 1.04) { S.u0 = -total * 0.02; S.u1 = total * 1.02; return; }
      if (S.u0 < -total * 0.02) { S.u1 -= S.u0 + total * 0.02; S.u0 = -total * 0.02; }
      if (S.u1 > total * 1.02) { S.u0 -= S.u1 - total * 1.02; S.u1 = total * 1.02; }
    }
    function setView(a, b, animate) {
      if (animate && !reduce) {
        var fa = S.u0, fb = S.u1, start = performance.now(); cancelAnimationFrame(S.anim);
        var step = function (now) { var k = Math.min(1, (now - start) / 320), e = 1 - Math.pow(1 - k, 3); S.u0 = fa + (a - fa) * e; S.u1 = fb + (b - fb) * e; clamp(); draw(); if (k < 1) S.anim = requestAnimationFrame(step); else emit(); };
        S.anim = requestAnimationFrame(step); return;
      }
      S.u0 = a; S.u1 = b; clamp(); req(); emit();
    }
    function emit() { if (o.onView) o.onView({ from: iso(dateAt(S.u0)), to: iso(dateAt(S.u1)), scale: S.scale }); }
    function zoomAt(f, px) { var k = px == null ? 0.5 : Math.max(0, Math.min(1, (px - G()) / PW())), at = S.u0 + (S.u1 - S.u0) * k, span = (S.u1 - S.u0) / f; setView(at - span * k, at + span * (1 - k)); }
    function pan(frac) { var d2 = (S.u1 - S.u0) * frac; setView(S.u0 + d2, S.u1 + d2); }
    function range(a, b, animate) { var ua = u(a), ub = u(b), pad = (ub - ua) * 0.06 || 0.02; setView(ua - pad, ub + pad, animate); }

    /* ---------- pointing ---------- */
    function hitAt(px, py) {
      var best = null, bd = 1e9;
      (S.hits || []).forEach(function (h) {
        var dd;
        if (h.x0 != null && h.y0 != null) { if (px >= h.x0 && px <= h.x1 && py >= h.y0 && py <= h.y1) dd = 0; else return; }
        else if (h.r != null) { dd = Math.hypot(px - h.x, py - h.y); if (dd > h.r) return; }
        else if (h.x0 != null) { if (px < h.x0 - 3 || px > h.x1 + 3 || Math.abs(py - h.y) > 7) return; dd = Math.abs(py - h.y) + 2; }
        var pri = h.type === "station" ? 0 : h.type === "day" ? 0.5 : h.type === "tick" || h.type === "bundle" ? 3 : 1.5;
        if (dd + pri < bd) { bd = dd + pri; best = h; }
      });
      return best;
    }
    function tipFor(h) {
      if (!h) return null;
      if (h.type === "station") { var s = h.s; return "<b>" + esc(s.title) + "</b><span>" + esc(say(s.date, s.precision)) + " · " + esc(s.lane.label) + (s.sub2 ? " · " + esc(s.sub2) : "") + (s.proposed ? " · proposed, not confirmed" : "") + "</span><em>Click to zoom to its day</em>"; }
      if (h.type === "chapter" || h.type === "band") { var c = h.it || h.ch; return "<b>" + esc(c.title) + "</b><span>" + esc(say(c.start, c.start_precision) + " – " + (c.end ? say(c.end, c.end_precision) : "now")) + (c.place ? " · " + esc(c.place) : "") + (c.proposed ? " · proposed, not confirmed" : "") + "</span><em>Click to open the chapter</em>"; }
      if (h.type === "project") return "<b>" + esc(h.it.title) + "</b><span>Project · " + esc(say(iso(h.it.s), "month") + " – " + (h.it.end ? say(iso(h.it.e), "month") : "now")) + "</span>";
      if (h.type === "health") return "<b>" + esc(h.it.title || "Not well") + "</b><span>" + esc(say(iso(h.it.s), "day") + " – " + say(iso(h.it.e), "day")) + "</span>";
      if (h.type === "bundle") return "<b>" + h.tk.n + " " + esc(TICK_WORD[h.tk.lane] || "marks") + "</b><span>" + esc(say(h.tk.month + "-01", "month")) + "</span>";
      if (h.type === "tick") return "<b>" + h.tk.n + " " + esc(TICK_WORD[h.tk.lane] || "marks") + "</b><span>" + esc(say(h.tk.date, "day")) + "</span><em>Click to open the day</em>";
      if (h.type === "day") return "<b>" + esc(say(h.date, "day")) + "</b><em>Click to open the Day page</em>";
      return null;
    }
    var TICK_WORD = { places: "notes and day summaries", study: "work and study tasks", people: "contacts and meetings", health: "workouts", projects: "tasks done" };
    function showTip(h, px, py) {
      var html = tipFor(h); if (!html) { tip.hidden = true; return; }
      tip.innerHTML = html; tip.hidden = false;
      var tw2 = tip.offsetWidth, th = tip.offsetHeight, x = Math.max(4, Math.min(S.W - tw2 - 4, px - tw2 / 2)), y = py - th - 14; if (y < 2) y = py + 16;
      tip.style.left = x + "px"; tip.style.top = y + "px";
    }
    function act(h) {
      if (!h) return;
      if (h.type === "station") { S.sel = h.s.id; var t = h.s.t; setView(u(t - 15 * DAY), u(t + 15 * DAY), true); if (o.onStation) o.onStation(h.s); return; }
      if (h.type === "chapter" || h.type === "band") { var c = h.it || h.ch; if (o.onChapter) o.onChapter(c.id); return; }
      if (h.type === "day") { if (o.onDay) o.onDay(h.date); return; }
      if (h.type === "tick") { if (o.onDay) o.onDay(h.tk.date); return; }
      if (h.type === "bundle") { var a = ms(h.tk.month + "-01"); setView(u(a - 20 * DAY), u(a + 50 * DAY), true); return; }
      if (h.type === "project" && o.onProject) o.onProject(h.it.id);
    }
    var pt = function (e) { var r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    cv.addEventListener("pointerdown", function (e) {
      S.pointers[e.pointerId] = pt(e); cv.setPointerCapture(e.pointerId);
      var ids = Object.keys(S.pointers);
      if (ids.length === 2) { var a = S.pointers[ids[0]], b = S.pointers[ids[1]]; S.pinch = { d: Math.abs(a[0] - b[0]) || 1, u0: S.u0, u1: S.u1, mid: (a[0] + b[0]) / 2 }; S.drag = null; }
      else S.drag = { x: pt(e)[0], u0: S.u0, u1: S.u1, moved: false };
    });
    cv.addEventListener("pointermove", function (e) {
      var p = pt(e);
      if (S.pointers[e.pointerId]) S.pointers[e.pointerId] = p;
      if (S.pinch && Object.keys(S.pointers).length === 2) { var ids = Object.keys(S.pointers), a = S.pointers[ids[0]], b = S.pointers[ids[1]], f = (Math.abs(a[0] - b[0]) || 1) / S.pinch.d, k = Math.max(0, Math.min(1, (S.pinch.mid - G()) / PW())), at = S.pinch.u0 + (S.pinch.u1 - S.pinch.u0) * k, span = (S.pinch.u1 - S.pinch.u0) / f; S.u0 = at - span * k; S.u1 = at + span * (1 - k); clamp(); req(); return; }
      if (S.drag) { var dx = p[0] - S.drag.x; if (Math.abs(dx) > 3) S.drag.moved = true; if (S.drag.moved) { var du = dx / PW() * (S.drag.u1 - S.drag.u0); S.u0 = S.drag.u0 - du; S.u1 = S.drag.u1 - du; clamp(); req(); tip.hidden = true; cv.style.cursor = "grabbing"; return; } }
      var h = hitAt(p[0], p[1]); var hs = h && h.type === "station" ? h.s : null; if (hs !== S.hover) { S.hover = hs; req(); }
      cv.style.cursor = h ? "pointer" : "grab"; showTip(h, p[0], p[1]);
    });
    var up = function (e) {
      var p = pt(e), wasDrag = S.drag && S.drag.moved; delete S.pointers[e.pointerId];
      if (S.pinch) { if (Object.keys(S.pointers).length < 2) { S.pinch = null; emit(); } S.drag = null; return; }
      S.drag = null; cv.style.cursor = "grab";
      if (wasDrag) { emit(); return; }
      if (e.type === "pointerup") act(hitAt(p[0], p[1]));
    };
    cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
    cv.addEventListener("pointerleave", function () { if (!S.drag) { tip.hidden = true; if (S.hover) { S.hover = null; req(); } } });
    cv.addEventListener("wheel", function (e) {
      e.preventDefault(); var p = pt(e);
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && !e.ctrlKey) { pan(e.deltaX / S.W); return; }
      zoomAt(Math.pow(1.0018, -e.deltaY * (e.deltaMode === 1 ? 30 : 1)), p[0]);
    }, { passive: false });
    cv.addEventListener("keydown", function (e) {
      var k = e.key;
      if (k === "ArrowLeft") pan(-0.12); else if (k === "ArrowRight") pan(0.12);
      else if (k === "+" || k === "=") zoomAt(1.6); else if (k === "-" || k === "_") zoomAt(1 / 1.6);
      else if (k === "Home") whole(true); else if (k === "End") { var t = ms(S.d.today); setView(u(t - 200 * DAY), u(t + 120 * DAY), true); }
      else return; e.preventDefault();
    });
    // the list of real buttons: focus shows the station on the map, Enter acts
    list.addEventListener("focusin", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      if (b.dataset.st != null) { var s = S.stations[+b.dataset.st]; S.focus = s; var x = X(s.t); if (x < 20 || x > S.W - 20) { var span = S.u1 - S.u0, uu = u(s.t); setView(uu - span / 2, uu + span / 2); } draw(); var x2 = X(s.t), yy = s.lane.yOf(s.sub); showTip({ type: "station", s: s }, x2, yy); }
      else if (b.dataset.ch) { var c = S.chapters.filter(function (x3) { return x3.id === b.dataset.ch; })[0]; if (c) { S.focus = null; var a = X(c.s), bb = X(c.e); if (bb < 0 || a > S.W) range(iso(c.s), iso(c.e)); draw(); showTip({ type: "chapter", it: c }, Math.max(20, Math.min(S.W - 20, (Math.max(0, X(c.s)) + Math.min(S.W, X(c.e))) / 2)), S.layout.L[c.kind === "place" ? "places" : c.kind === "education" || c.kind === "work" ? "study" : "people"].y); } }
    });
    list.addEventListener("focusout", function () { S.focus = null; tip.hidden = true; req(); });
    list.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      if (b.dataset.st != null) act({ type: "station", s: S.stations[+b.dataset.st] });
      else if (b.dataset.ch) act({ type: "chapter", it: S.chapters.filter(function (x) { return x.id === b.dataset.ch; })[0] });
    });
    var ro = window.ResizeObserver ? new ResizeObserver(function () { req(); }) : null; if (ro) ro.observe(wrap);

    function whole(animate) { setView(-U() * 0.01, u(o.mode === "future" ? S.d.end : S.d.today) + U() * 0.015, animate); }
    var api = {
      setData: function (d, keep) {
        var had = !!S.d, a = had ? iso(dateAt(S.u0)) : null, b = had ? iso(dateAt(S.u1)) : null;
        S.d = d; colours(); build(); size();
        if (had && keep) { S.u0 = u(a); S.u1 = u(b); clamp(); req(); }
        else if (o.mode === "future") { var t = ms(d.today); S.u0 = u(t - 240 * DAY); S.u1 = u(d.end) + U() * 0.01; clamp(); req(); emit(); }
        else whole(false);
      },
      scale: function (sc) { if (sc === S.scale) return; var a = dateAt(S.u0), b = dateAt(S.u1); S.scale = sc; build(); S.u0 = u(a); S.u1 = u(b); clamp(); req(); emit(); },
      zoomBy: function (f) { zoomAt(f); }, pan: pan, whole: function () { whole(true); }, range: function (a, b) { range(a, b, true); },
      focusDate: function (date, days) { var t = ms(date); days = days || 30; setView(u(t - days / 2 * DAY), u(t + days / 2 * DAY), true); },
      select: function (id) { S.sel = id; req(); },
      theme: function () { colours(); req(); },
      view: function () { return { from: iso(dateAt(S.u0)), to: iso(dateAt(S.u1)), scale: S.scale }; },
      state: function () {
        var ppd2 = S.d ? pxPerDay((dateAt(S.u0) + dateAt(S.u1)) / 2) : 0;
        return { scale: S.scale, from: iso(dateAt(S.u0)), to: iso(dateAt(S.u1)), stations: (S.stations || []).length, pxPerDay: ppd2, labels: (S.hits || []).filter(function (h) { return h.type === "station" && h.x0 != null; }).map(function (h) { return { id: h.s.id, x0: h.x0, x1: h.x1, y0: h.y0, y1: h.y1 }; }), width: S.W, height: S.H, lanes: S.layout ? S.layout.lanes.map(function (l) { return { key: l.key, y: l.y, n: l.n }; }) : [] };
      },
      _x: function (date) { return X(date); }, _hit: function (x, y) { return hitAt(x, y); },
      destroy: function () { if (ro) ro.disconnect(); cancelAnimationFrame(S.raf); cancelAnimationFrame(S.anim); el.innerHTML = ""; }
    };
    return api;
  };
})();
