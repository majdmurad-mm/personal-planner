/* The Life map (Time › Past › Life, and Future): a life drawn as a metro map on a canvas, edge to edge.
   Lanes follow the pillars (top to bottom): Places, Study and work, People, Health, Money, Spirit, Projects. Each lane
   runs in its pillar colour (Places and Projects keep theirs), straight, bending only at 45° where a thread branches off
   its lane and merges back. Before a lane's first data it is only a faint guide line.
   Segments (chapters, projects, periods) have a small station at their start and end, and a tick where one ends and the
   next begins; their names sit just above the line, never on it, and only where there is room.
   The Spirit lane has a baseline: a high moment lifts the line above it, a hard one dips below it in a darker, quieter
   tone, as far as its strength (1–3). Only milestones and chapters the owner gave a direction are drawn that way.
   Stations come in three sizes; labels go in rows above (upper lanes) or below (lower lanes): big stations first, then
   medium ones where a row is still free, so labels never overlap and are never cut off (the rest show on hover or focus).
   The map fills the height it is given (o.fit), spreading the lanes over it, so the page does not scroll.
   Small ticks along the lines show tasks, workouts, notes, check-ins, transactions (counts only) and contacts; zoomed out
   they bundle to one mark per month, sized by count. The time scale is compressed by default and can switch to even.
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
  /* lanes: key, label, pillar colour */
  /* V2.5: six rows, each a main line (keyed by the row) and sub-lines (keyed by their line) that open under it. The old
     Projects row is the Study and work row's Projects line. [key, label, short label for narrow screens] */
  M.ROWS = [
    { key: "places", label: "Places", pillar: "time", main: "places.residence", lines: [["places.trips", "Trips", "Trips"], ["places.daily", "Daily trips", "Daily"]] },
    { key: "study", label: "Study and work", pillar: "work", main: "work.main", lines: [["work.courses", "Courses", "Courses"], ["work.projects", "Work projects", "Work pr."], ["work.personal", "Personal projects", "Personal"]] },   // V2.9.2: projects split by pillar
    // V2.9.2: People's main line is the row's summary (contacts, events). V2.9.4: its three sub-lines open and close like any row; open, all three show, even empty
    { key: "people", label: "People", pillar: "people", main: "people", always: true, lines: [["people.family", "Family", "Family"], ["people.friends", "Friends", "Friends"], ["people.main", "Relationships", "Relat."]] },
    { key: "health", label: "Health", pillar: "health", main: "health.main", lines: [["health.training", "Training", "Training"], ["health.sleep", "Sleep & stress", "Sleep"]] },
    { key: "spirit", label: "Spirit", pillar: "spirit", main: "spirit.main", lines: [["spirit.experiences", "Experiences", "Exper."]] },   // V2.7: mood is the Spirit main curve, not a sub-line
    { key: "money", label: "Money", pillar: "money", main: "money.main", lines: [["money.loans", "Loans & payments", "Loans"], ["money.networth", "Net worth", "Worth"]] }
  ];
  /* V2.9.3: share a height over lanes in proportion to what each wants, never below what each needs (water-filling) */
  M.share = function (need, want, avail) {
    var n = need.length, out = need.slice(), fixed = [], i, changed = true;
    for (i = 0; i < n; i++) fixed.push(false);
    while (changed) {
      changed = false; var rem = avail, ws = 0;
      for (i = 0; i < n; i++) { if (fixed[i]) rem -= need[i]; else ws += want[i]; }
      for (i = 0; i < n; i++) { if (fixed[i]) continue; var v = ws > 0 ? rem * want[i] / ws : need[i]; if (v < need[i]) { fixed[i] = true; changed = true; } out[i] = v; }
    }
    for (i = 0; i < n; i++) if (fixed[i]) out[i] = need[i];
    return out;
  };
  M.GROUPS = [];   // every lane: a row's main line, then its sub-lines
  M.ROWS.forEach(function (r) { M.GROUPS.push({ key: r.key, label: r.label, pillar: r.pillar, row: r.key, sub: false }); r.lines.forEach(function (l) { M.GROUPS.push({ key: l[0], label: l[1], short: l[2], pillar: r.pillar, row: r.key, sub: true, always: !!r.always }); }); });
  M.lineLane = function (line) { var m = { "places.residence": "places", "work.main": "study", "health.main": "health", "spirit.main": "spirit", "money.main": "money" }; return m[line] || line || null; };
  var CAP = { places: 3, study: 3, people: 2, health: 2, money: 2, spirit: 1 };
  /* station size by milestone kind: big = turning points (with a burst), medium = notable, small = the rest */
  M.SIZE = { education: 3, work: 3, move: 3, travel: 2, health: 2, personal: 2, relationship: 2, money: 2, spirit: 2, event: 1, deadline: 2, due: 2, other: 1 };
  /* Places shows where the owner lived (last edits, 4 Dec). A move shows as the switch between place chapters; life
     events go to Spirit or their pillar's lane. V2.3: the only stations on Places are trips away from Berlin found in
     the location history (milestones with legacy_table "location"): small, or medium for 3+ days or another country. */
  M.LANE_OF = { education: "study", work: "study", move: "places", travel: "places.trips", personal: "people.main", relationship: "people.main", health: "health", money: "money", spirit: "spirit", event: "people", deadline: "work.projects", due: "work.projects", other: "spirit" };
  M.chapterLane = function (c) { return c.kind === "place" ? "places" : c.kind === "education" || c.kind === "work" ? "study" : c.kind === "money" ? "money" : c.kind === "spirit" ? "spirit" : c.kind === "relationship" ? "people.main" : "people"; };
  var R = { 1: 3.5, 2: 5.5, 3: 8 };
  /* #rrggbb mix, for the quieter tones (hard moments, periods of illness) */
  function mix(a, b, t) {
    var p = function (h) { h = String(h).trim(); var m = /^#([0-9a-f]{6})$/i.exec(h); if (!m) return null; var n = parseInt(m[1], 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
    var x = p(a), y = p(b); if (!x || !y) return a;
    return "#" + x.map(function (v, i) { var c = Math.round(v + (y[i] - v) * t); return (c < 16 ? "0" : "") + c.toString(16); }).join("");
  }

  M.mount = function (el, o) {
    o = o || {};
    var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.innerHTML = '<div class="mt-wrap"><div class="mt-rows" role="group" aria-label="Open or close a row\u2019s lines"></div><canvas class="mt-cv" tabindex="0" role="img"></canvas><div class="mt-tip" role="tooltip" hidden></div></div>' +
      '<div class="mt-list sr-list" role="list" aria-label="Stations and chapters on the map"></div>';
    var wrap = el.querySelector(".mt-wrap"), cv = el.querySelector(".mt-cv"), tip = el.querySelector(".mt-tip"), list = el.querySelector(".mt-list"), cx = cv.getContext("2d");
    var S = { d: null, scale: o.scale || "compressed", u0: 0, u1: 1, W: 0, H: 0, dpr: 1, hover: null, sel: null, focus: null, raf: 0, col: {}, layout: null, drag: null, pointers: {}, anim: 0, wave: [], open: {}, grow: 0 };
    var rowsEl = el.querySelector(".mt-rows");
    // which rows the viewer left open (this browser only)
    try { var saved = JSON.parse(localStorage.getItem("pp.life.open") || "{}"); if (saved && typeof saved === "object") S.open = saved; } catch (e) { S.open = {}; }
    var subOn = function (l) { return S.open[l.row] && (l.hasData || l.always) ? 1 : 0; };   // V2.9.4: People is a drop-down like the other rows; open, it shows all three lines, even empty
    var anyOpen = function () { return (S.lanes || []).some(function (l) { return l.sub && l.tf > 0; }); };
    function toggleRow(key) {
      S.open[key] = !S.open[key]; try { localStorage.setItem("pp.life.open", JSON.stringify(S.open)); } catch (e) { /* this browser only */ }
      (S.lanes || []).forEach(function (l) { if (l.sub && l.row === key) l.tf = subOn(l); });
      animateRows();
    }
    function animateRows() {
      cancelAnimationFrame(S.grow); var start = performance.now(), from = (S.lanes || []).map(function (l) { return l.f; });
      var step = function (now) {
        var k = reduce ? 1 : Math.min(1, (now - start) / 240), e = 1 - Math.pow(1 - k, 3);
        S.lanes.forEach(function (l, i) { l.f = from[i] + (l.tf - from[i]) * e; });
        S.layout = null; draw(); if (k < 1) S.grow = requestAnimationFrame(step);
      };
      S.grow = requestAnimationFrame(step);
    }
    function rowButtons() {
      if (!S.layout) return; var g0 = G(), h = "";
      S.layout.lanes.forEach(function (ln) {
        if (ln.sub) return; var subs = S.lanes.filter(function (l) { return l.sub && l.row === ln.key && (l.hasData || l.always); }); if (!subs.length) return;
        var open = !!S.open[ln.key];
        h += '<button type="button" class="mt-row" data-row="' + ln.key + '" aria-expanded="' + open + '" style="top:' + Math.round(ln.yOf(0) - 12) + "px;width:" + (g0 - 10) + 'px" aria-label="' + esc(ln.label + (open ? ": close its lines" : ": open its lines (" + subs.map(function (l) { return l.label; }).join(", ") + ")")) + '"></button>';
      });
      if (rowsEl._h !== h) { var f = rowsEl.contains(document.activeElement) || (rowsEl.getRootNode && rowsEl.getRootNode().activeElement && rowsEl.contains(rowsEl.getRootNode().activeElement)) ? (rowsEl.getRootNode().activeElement || {}).dataset : null; rowsEl.innerHTML = h; rowsEl._h = h; if (f && f.row) { var b = rowsEl.querySelector('[data-row="' + f.row + '"]'); if (b) b.focus({ preventScroll: true }); } }
    }
    rowsEl.addEventListener("click", function (e) { var b = e.target.closest("[data-row]"); if (b) toggleRow(b.dataset.row); });

    /* ---------- colours from the page's tokens ---------- */
    function colours() {
      var cs = getComputedStyle(el), g = function (k, d) { var v = cs.getPropertyValue(k).trim(); return v || d; };
      var dark = !!el.closest("[data-theme=dark]");
      S.col = { ink: g("--ui-ink", "#1B1B19"), muted: g("--ui-muted", "#58564F"), faint: g("--ui-faint", "#8A877E"), line: g("--ui-line", "rgba(0,0,0,.18)"), strong: g("--ui-line-strong", "rgba(0,0,0,.4)"),
        dark: dark, solid: !!(window.matchMedia && window.matchMedia("(prefers-reduced-transparency: reduce)").matches),
        paper: g("--surface-0", g("--ui-paper", "#F1EEE7")), card: g("--surface-2", g("--ui-card", "#F4F1EB")), accent: g("--p-time", "#C2620A"), mono: g("--ui-mono", "monospace"),
        p: { health: g("--p-health", "#00793D"), money: g("--p-money", "#A18C0B"), time: g("--p-time", "#C2620A"), work: g("--p-work", "#BB4100"), people: g("--p-people", "#007AC5"), spirit: g("--p-spirit", "#7A4CC2"), skills: g("--p-skills", "#6331A0"), admin: g("--p-admin", g("--p-planner", "#6E4BB0")), none: g("--ui-faint", "#8A877E") } };
      // quieter tones: a hard Spirit moment (slate, never red) and a period of illness (the health colour, darker in light, dimmer in dark)
      S.col.low = dark ? "#9AA3B2" : "#3B4A5E";
      S.col.ill = dark ? mix(S.col.p.health, "#1A1D21", 0.35) : mix(S.col.p.health, "#1B1B19", 0.4);
      // V2.7: one purple for every experience (the same --p-experience token on Spirit and the Day page)
      S.col.exp = g("--p-experience", dark ? "#B79AF2" : "#7A4CC2");
    }
    var pc = function (p) { return S.col.p[p] || S.col.p.none; };
    /* a lane's colour: the owner's override for this theme (settings, by voice), else its pillar colour */
    var laneCol = function (ln) { var o = ln && S.d && S.d.laneColours && S.d.laneColours[ln.key]; return o ? (S.col.dark ? o.dark : o.light) || pc(ln.pillar) : pc(ln && ln.pillar); };
    var IMP = { small: 1, medium: 2, big: 3 }, CAP_R = { small: 2.6, medium: 3.3, big: 4.6 };
    var scol = function (s) { var o = S.d && S.d.laneColours && S.d.laneColours[s.lane.key]; return s.colour && !s.low ? s.colour : s.experience ? S.col.exp : s.low ? S.col.low : o ? laneCol(s.lane) : pc(s.pillar); };   // V2.9.2: a milestone's own colour first
    /* V2.9.2: the light band behind a row: the owner's tint (settings, by voice) or the pillar tint (shared/areas.js) */
    var rowTint = function (row) { var o = S.d && S.d.rowTints && S.d.rowTints[row], A = window.PPAreas, hex = o && o.hex ? o.hex : A && A.rowTint ? A.rowTint(row, S.col.dark ? "dark" : "light") : "#8A8378", al = A && A.ROW_ALPHA ? A.ROW_ALPHA[S.col.dark ? "dark" : "light"] : 0.06; return window.PPColour ? window.PPColour.tint(hex, al) : hex; };

    /* ---------- the time scale: compressed (more width to years with more data) or even ---------- */
    var Y0, Y1, cum = [], wy = [];
    function buildScale() {
      var d = S.d; Y0 = +d.birth.slice(0, 4); Y1 = +d.end.slice(0, 4) + 1;
      var count = {}; (d.ticks || []).forEach(function (t) { var y = +t.date.slice(0, 4); count[y] = (count[y] || 0) + (t.lane === "money" ? 0.15 : 1); });   // transactions are many: they weigh less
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
    var G = function () { var open = (S.lanes || []).some(function (l) { return l.sub && l.f > 0.01; }); return S.W < 560 ? (open ? 84 : 70) : open ? 150 : 104; }, PW = function () { return S.W - G(); };
    var X = function (date) { return G() + (u(date) - S.u0) / (S.u1 - S.u0) * PW(); };
    var pxPerDay = function (date) { var t = typeof date === "number" ? date : ms(date); return Math.abs(X(t + DAY) - X(t)); };

    /* ---------- data: lanes, stations, the Spirit wave, ticks ---------- */
    function laneRows(items) {   // overlapping spans to sub-lanes (0 = the main lane)
      var ends = []; items.slice().sort(function (a, b) { return a.s - b.s; }).forEach(function (it) { var i = 0; while (ends[i] != null && ends[i] > it.s + DAY) i++; ends[i] = it.e; it.sub = i; });   // touching is not overlapping
      return Math.max(1, ends.length);
    }
    function build() {
      var d = S.d, today = ms(d.today), L = {}; buildScale();
      var ch = (d.chapters || []).map(function (c) { return Object.assign({}, c, { s: ms(c.start), e: c.end ? ms(c.end) : today }); });
      var groups = {}; M.GROUPS.forEach(function (g) { groups[g.key] = []; });
      S.wave = [];
      ch.forEach(function (c) {
        var k = c.line ? M.lineLane(c.line) : M.chapterLane(c); if (!groups[k]) k = M.chapterLane(c);
        // a Spirit period: its shape comes from the Spirit curve (PPSpirit.curve); kept here for its end stations and hits
        if (k === "spirit" && (c.direction === "high" || c.direction === "low")) { c.sub = 0; S.wave.push({ kind: "span", ch: c, s: c.s, e: c.e, dir: c.direction === "high" ? 1 : -1, amp: c.strength || 2 }); return; }
        groups[k].push(c);
      });
      (d.health || []).forEach(function (h) { groups.health.push({ id: "h:" + h.start, title: h.title, s: ms(h.start), e: h.end ? ms(h.end) : today, ill: true, kind: "health" }); });
      (d.projects || []).forEach(function (p) { groups[p.line === "work.personal" ? "work.personal" : "work.projects"].push(Object.assign({}, p, { s: ms(p.start), e: p.end ? ms(p.end) : today, kind: "project" })); });
      var lanes = [];
      M.GROUPS.forEach(function (g) {
        var items = groups[g.key], n = Math.min(CAP[g.key] || 2, laneRows(items));
        items.forEach(function (it) { if (it.sub >= n) it.sub = n - 1; });
        var old = (S.lanes || []).filter(function (l) { return l.key === g.key; })[0];
        var lane = { key: g.key, label: g.label, short: g.short || g.label, pillar: g.pillar, row: g.row, sub: g.sub, always: !!g.always, n: n, items: items, y: 0, lh: 20, A: 0, first: null, f: g.sub ? (old ? old.f : 0) : 1, tf: g.sub ? (old ? old.tf : 0) : 1 };
        lane.yOf = function (sub) { return lane.y + (sub || 0) * lane.lh; };
        lanes.push(lane); L[g.key] = lane;
      });
      var first = function (lane, t) { if (t != null && (lane.first == null || t < lane.first)) lane.first = t; };
      lanes.forEach(function (ln) { ln.items.forEach(function (it) { first(ln, it.s); }); });
      S.wave.forEach(function (w) { first(L.spirit, w.s); });
      // stations
      var st = [];
      (d.milestones || []).forEach(function (m) {
        var dir = m.direction === "high" ? 1 : m.direction === "low" ? -1 : 0;
        var lk = dir ? "spirit" : (m.line ? M.lineLane(m.line) : m.lane || M.LANE_OF[m.kind] || "spirit"); if (!L[lk]) lk = M.LANE_OF[m.kind] || "spirit";   // V2.5: a milestone sits on its line
        var ln = L[lk] || L.spirit, sub = 0;
        // a chapter link only picks the sub-lane, and only when the chapter runs on the same lane (never pulls a milestone onto Places)
        if (m.chapter_id && !dir) { var c = ch.filter(function (x) { return x.id === m.chapter_id; })[0]; if (c && M.chapterLane(c) === ln.key) { var it = ln.items.filter(function (x) { return x.id === c.id; })[0]; sub = it ? it.sub : 0; } }
        var size = IMP[m.importance] || (dir && m.strength ? m.strength : (m.size || M.SIZE[m.kind] || 1));   // importance (by voice) sets the size and the label
        if (ln.sub && !m.importance) size = Math.min(size, 2);
        if (m.experience && m.size) size = { small: 1, medium: 2, big: 3 }[m.size] || size;   // V2.7: an experience's dot by how big it was
        var s = { id: m.id, colour: m.colour || null, title: m.title, date: m.date, t: ms(m.date), precision: m.precision || "day", kind: m.kind, lane: ln, sub: sub, size: size, burst: (size === 3 && dir >= 0 && !m.experience) || m.burst, proposed: !!m.proposed, trip: !!m.trip, experience: !!m.experience,
          pillar: m.pillar || ln.pillar, future: m.date > d.today, sub2: m.sub || "", dir: dir, amp: m.strength || 2, low: dir < 0,
          // V2.7: a milestone that lasts: until its last day, or to today while ongoing
          until: m.ongoing ? null : m.until || null, untilPrecision: m.until_precision || "day", ongoing: !!m.ongoing, people: m.people || [] };
        s.e = s.ongoing ? Math.max(s.t, today) : s.until ? Math.max(s.t, ms(s.until)) : null;
        if (dir && s.e == null) S.wave.push({ kind: "pt", t: s.t, dir: dir, amp: s.amp, st: s });
        st.push(s); first(ln, s.t);
        // V2.5: a Spirit turning point placed on another line (a move between cities) stays on the Spirit line too
        if (!dir && m.kind === "spirit" && !m.experience && ln.key !== "spirit" && L.spirit) {   // (experiences stay on their own line)
 var tw2 = Object.assign({}, s, { lane: L.spirit, sub: 0, twin: true, pillar: "spirit" }); st.push(tw2); first(L.spirit, s.t); }
      });
      S.stations = st.sort(function (a, b) { return a.t - b.t; });
      // V2.7: the Spirit curve, one value per day (-1 … +1) from PPSpirit.curve: daily mood where logged, otherwise the
      // high and low moments with their stretches. The line is drawn from it; markers sit on it.
      S.curve = null;
      if (d.spirit && d.spirit.vals && d.spirit.vals.length) {
        var cvv = d.spirit.vals, i0 = -1; for (var ci = 0; ci < cvv.length; ci++) if (Math.abs(cvv[ci]) > 0.004) { i0 = ci; break; }
        S.curve = { t0: ms(d.spirit.from), v: cvv, any: i0 >= 0, moodFrom: d.spirit.moodFrom ? ms(d.spirit.moodFrom) : null, days: d.spirit.days || {} };
        if (i0 >= 0) first(L.spirit, S.curve.t0 + i0 * DAY);
      }
      // ticks: per day and bundled per month, per lane
      var perMonth = {}, perDay = {};
      (d.ticks || []).forEach(function (t) { if (!L[t.lane]) return; var k = t.lane + "|" + t.date.slice(0, 7), kd = t.lane + "|" + t.date; perMonth[k] = (perMonth[k] || 0) + 1; perDay[kd] = (perDay[kd] || 0) + 1; first(L[t.lane], ms(t.date)); });
      S.ticksM = Object.keys(perMonth).map(function (k) { var p = k.split("|"); return { lane: p[0], t: ms(p[1] + "-15"), n: perMonth[k], month: p[1] }; });
      S.ticksD = Object.keys(perDay).map(function (k) { var p = k.split("|"); return { lane: p[0], t: ms(p[1]), n: perDay[k], date: p[1] }; });
      S.maxM = {}; S.ticksM.forEach(function (x) { S.maxM[x.lane] = Math.max(S.maxM[x.lane] || 1, x.n); });   // sized per lane: transactions do not shrink the rest
      // V2.5: quiet bands (sleep and stress, mood, net worth) and the day-to-day trips; a sub-line shows only with data
      // V2.9.2 add-on: a band comes as segments (PPTime.metricLine: gaps of up to 2 days bridged, longer ones break) and bridges
      var tq = function (q) { return [ms(q[0]), q[1]]; };
      S.bands = (d.bands || []).map(function (b) { var segs = b.segments || (b.pts ? [b.pts] : []); return { lane: b.lane, label: b.label, segs: segs.filter(function (sg) { return sg.length; }).map(function (sg) { return sg.map(tq); }), bridges: (b.bridges || []).map(function (br) { return br.map(tq); }) }; })
        .filter(function (b) { return L[b.lane] && b.segs.length; }).map(function (b) { b.pts = [].concat.apply([], b.segs); return b; });
      S.daily = (d.daily || []).slice().sort(function (a, b) { return a.s - b.s; });
      lanes.forEach(function (l) {
        l.hasData = l.items.length > 0 || S.stations.some(function (q) { return q.lane === l; }) || (d.ticks || []).some(function (t) { return t.lane === l.key; }) || S.bands.some(function (b) { return b.lane === l.key; }) || (l.key === "places.daily" && S.daily.length > 0);
        if (l.sub) { l.tf = subOn(l); l.f = l.tf; }   // new data: an open row shows its sub-lines at once
        S.bands.forEach(function (b) { if (b.lane === l.key && b.pts.length) first(l, b.pts[0][0]); });
        if (l.key === "places.daily" && S.daily.length) first(l, S.daily[0].s);
      });
      if (!S.built) { lanes.forEach(function (l) { l.f = l.tf; }); S.built = true; }
      // the accessible list
      var dirWord = function (x) { return x.dir > 0 || x.direction === "high" ? ", a high moment" : x.dir < 0 || x.direction === "low" ? ", a hard moment" : ""; };
      list.innerHTML = S.stations.map(function (s, i) { if (s.twin) return ""; return '<button type="button" role="listitem" data-st="' + i + '">' + esc(s.title + ", " + say(s.date, s.precision) + dirWord(s) + (s.proposed ? ", proposed" : "")) + "</button>"; }).join("") +
        ch.map(function (c) { return '<button type="button" role="listitem" data-ch="' + esc(c.id) + '">' + esc("Chapter: " + c.title + ", " + say(c.start, c.start_precision) + " to " + (c.end ? say(c.end, c.end_precision) : "now") + dirWord(c) + (c.proposed ? ", proposed" : "")) + "</button>"; }).join("");
      S.chapters = ch; S.lanes = lanes; S.L = L; S.layout = null;
    }

    /* ---------- layout: the lanes spread over the height the map is given ---------- */
    function layout(H) {
      var all = S.lanes, lanes = all.filter(function (l) { return !l.sub || l.f > 0.01; });
      all.forEach(function (l) { l.shown = !l.sub || l.f > 0.01; });
      var natural = !H, rA = natural || H >= 470 ? 3 : 2, rB = natural || H >= 470 ? 2 : 1;
      var top = 18 + rA * 18 + 14, dayH = 24, axisPad = 30;
      var need = function (ln) { return ln.sub ? 13 * ln.f : ln.key === "spirit" ? (hasWave() ? 40 : 20) : (ln.n - 1) * 11 + 18; };   // the least a lane needs
      var want = function (ln) { return ln.sub ? (ln.n - 1) * 14 * ln.f + 24 * ln.f : ln.key === "spirit" ? (hasWave() ? 76 : 34) : (ln.n - 1) * 20 + 30; };
      var below = dayH + 4 + rB * 18 + 20 + axisPad;   // 14 px of it keep the TODAY tag clear of the lowest label row
      // V2.9.3: every shown lane (main rows and open sub-lines) shares the height the map is given, so opening a row makes
      // the others (and the sub-lines) thinner instead of pushing rows off the screen; closing it gives the height back
      var avail = natural ? lanes.reduce(function (a, l) { return a + want(l); }, 0) : H - top - below - 6;
      var needs = lanes.map(need), minSum = needs.reduce(function (a, v) { return a + v; }, 0);
      if (avail < minSum && !natural) { needs = needs.map(function (v) { return v * 0.72; }); minSum = needs.reduce(function (a, v) { return a + v; }, 0); }   // many rows open: tighter still, before the page has to scroll
      if (avail < minSum) avail = minSum;   // too short: the map keeps its least height and the page scrolls (phones)
      var slots = M.share(needs, lanes.map(want), avail), y = top;
      lanes.forEach(function (ln, li) {
        var slot = slots[li];
        ln.slotTop = y; ln.slot = slot;
        if (ln.key === "spirit") { ln.A = hasWave() ? Math.max(10, Math.min(34, slot / 2 - 9)) : 0; ln.lh = 0; ln.y = y + slot / 2; }
        else { ln.lh = ln.n > 1 ? Math.max(8, Math.min(30, (slot - 16) / (ln.n - 1))) : 0; ln.y = y + (slot - (ln.n - 1) * ln.lh) / 2; }
        y += slot;
      });
      var lanesBottom = y + 4, dayRow = lanesBottom + 4, belowTop = dayRow + dayH, axisY = belowTop + rB * 18 + 20;
      var LS = {}; lanes.forEach(function (l) { LS[l.key] = l; });
      S.layout = { lanes: lanes, L: LS, top: top, lanesBottom: lanesBottom, dayRow: dayRow, belowTop: belowTop, axisY: axisY, H: axisY + axisPad, rowsAbove: rA, rowsBelow: rB, fitH: H || null };
      // room above each line, for a segment's name: the distance to the line above it
      var prevY = top - 6;
      lanes.forEach(function (ln) {
        ln.roomAbove = [];
        for (var k = 0; k < ln.n; k++) { var yy = ln.yOf(k); ln.roomAbove.push(yy - prevY); prevY = yy; }
        if (ln.key === "spirit") { ln.roomAbove = [0]; prevY = ln.y + ln.A; }   // nothing is written on the Spirit lane's line
        ln.tickY = ln.key === "spirit" ? ln.y + Math.max(ln.A, 4) + 5 : ln.yOf(0) + 5;   // where its activity ticks sit
      });
    }
    /* where the wave is (px above the baseline, negative below) at x */
    var hasWave = function () { return S.wave.length > 0 || !!(S.curve && S.curve.any); };
    var tAtX = function (x) { return dateAt(S.u0 + (x - G()) / PW() * (S.u1 - S.u0)); };
    /* V2.7: the Spirit curve at x (-1 … +1): the mean of the days under this pixel (zoomed out, many days share one) */
    function curveAt(x, half) {
      var C = S.curve; if (!C) return 0;
      var a = Math.round((tAtX(x - (half || 0)) - C.t0) / DAY), b = Math.round((tAtX(x + (half || 0)) - C.t0) / DAY); if (b < a) b = a;
      var st = Math.max(1, Math.ceil((b - a + 1) / 40)), sum = 0, n = 0;
      for (var i = a; i <= b; i += st) { if (i < 0 || i >= C.v.length) { n++; continue; } sum += C.v[i]; n++; }
      return n ? sum / n : 0;
    }
    function waveAt(x, half) {
      var A = S.L.spirit.A, best = S.curve ? curveAt(x, half) * A : 0;
      S.wave.forEach(function (w) {
        var v = 0, h = w.amp / 3 * A;
        // a single moment keeps a visible bump at any zoom (the curve's own bump can be narrower than a pixel)
        if (w.kind === "pt") { var xc = X(w.t), hw = 14 + 6 * w.amp, dd = Math.abs(x - xc); if (dd < hw) v = h * 0.5 * (1 + Math.cos(Math.PI * dd / hw)); }
        else if (!S.curve) { var a = X(w.s), b = X(w.e), ramp = 10; if (x >= a && x <= b) v = h; else if (x > a - ramp && x < a) v = h * 0.5 * (1 - Math.cos(Math.PI * (x - a + ramp) / ramp)); else if (x > b && x < b + ramp) v = h * 0.5 * (1 + Math.cos(Math.PI * (x - b) / ramp)); }
        if (v > Math.abs(best)) best = v * w.dir;
      });
      return best;
    }
    /* a station's point on the map: a Spirit moment sits on the curve at its day */
    var sy = function (s) { return s.dir ? s.lane.y - (S.curve ? waveAt(X(s.t)) : s.dir * s.amp / 3 * s.lane.A) : s.lane.yOf(s.sub); };
    M._sy = null;

    /* ---------- drawing ---------- */
    function fitH() {
      if (!o.fit) return null;
      var r = wrap.getBoundingClientRect(), se = document.scrollingElement || document.documentElement, topDoc = r.top + (se ? se.scrollTop : 0);
      var reserve = typeof o.fit === "function" ? o.fit() : 24;
      return Math.floor(window.innerHeight - topDoc - reserve);
    }
    function size() {
      var r = wrap.getBoundingClientRect(), W = Math.max(280, Math.floor(r.width)), dpr = Math.min(2, window.devicePixelRatio || 1), want = fitH();
      if (!S.layout || S.layout.fitH !== want) layout(want);
      var H = S.layout.H;
      if (W !== S.W || H !== S.H || dpr !== S.dpr) { S.W = W; S.H = H; S.dpr = dpr; cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + "px"; cv.style.height = H + "px"; }
    }
    function req() { if (!S.raf) S.raf = requestAnimationFrame(function () { S.raf = 0; draw(); }); }
    function text(t, x, y, o2) {
      o2 = o2 || {}; cx.font = (o2.weight || 400) + " " + (o2.size || 12) + "px " + S.col.mono; cx.fillStyle = o2.color || S.col.ink; cx.textAlign = o2.align || "left"; cx.textBaseline = o2.base || "alphabetic"; cx.fillText(t, x, y);
    }
    var tw = function (t, sz, wt) { cx.font = (wt || 400) + " " + (sz || 12) + "px " + S.col.mono; return cx.measureText(t).width; };
    function cap(x, y, col, imp) { var r = CAP_R[imp] || 3.3; cx.fillStyle = S.col.card; cx.strokeStyle = col; cx.lineWidth = imp === "big" ? 2.2 : 1.6; cx.beginPath(); cx.arc(x, y, r, 0, Math.PI * 2); cx.fill(); cx.stroke(); }
    function draw() {
      if (!S.d) return; size(); var c = S.col, Lo = S.layout, W = S.W, H = S.H, today = ms(S.d.today);
      cx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0); cx.clearRect(0, 0, W, H); var g0 = G();
      // V2.9.2: a very light band behind each row (main line and its open sub-lines), in the row's pillar tint
      S.tints = [];
      Lo.lanes.forEach(function (ln) { if (ln.sub) return; var y0 = ln.slotTop, y1 = ln.slotTop + ln.slot; Lo.lanes.forEach(function (l2) { if (l2.sub && l2.row === ln.key) y1 = Math.max(y1, l2.slotTop + l2.slot); }); var tc = rowTint(ln.key); cx.fillStyle = tc; cx.fillRect(0, y0, W, y1 - y0); S.tints.push({ row: ln.key, y0: y0, y1: y1, colour: tc }); });
      cx.save(); cx.beginPath(); cx.rect(g0, 0, W - g0, H); cx.clip();
      var t0 = dateAt(S.u0), t1 = dateAt(S.u1), vis = function (t) { return t >= t0 - 40 * DAY && t <= t1 + 40 * DAY; }, ppd = pxPerDay((t0 + t1) / 2);
      S.hits = [];
      // the future is lighter
      var xt = X(today); if (xt < W) { cx.fillStyle = c.line; cx.globalAlpha = 0.25; cx.fillRect(Math.max(0, xt), Lo.top - 6, W - Math.max(0, xt), Lo.lanesBottom - Lo.top + 12); cx.globalAlpha = 1; }
      // chapter bands: where I lived, across all lanes, the name at the top when it fits
      // V2.5: neighbourhoods of one city (titles "City · Part", the same place) share one band named by the city
      var bandsP = []; S.chapters.filter(function (ch) { return ch.kind === "place" && ch.sub === 0; }).sort(function (a, b) { return a.s - b.s; }).forEach(function (ch) {
        var city = String(ch.title).split(" · ")[0], last = bandsP[bandsP.length - 1];
        if (last && last.city === city && ch.place && ch.place === last.place && Math.abs(ch.s - last.e) <= 2 * DAY) { last.e = ch.e; last.parts.push(ch); } else bandsP.push({ city: city, place: ch.place, s: ch.s, e: ch.e, parts: [ch], importance: ch.importance });
      });
      bandsP.forEach(function (bd, i) {
        var a = X(bd.s), b = X(bd.e); if (b < 0 || a > W) return;
        cx.fillStyle = i % 2 ? c.line : c.strong; cx.globalAlpha = i % 2 ? 0.28 : 0.1; cx.fillRect(a, Lo.top - 6, b - a, Lo.lanesBottom - Lo.top + 12); cx.globalAlpha = 1;
        bd.parts.slice(1).forEach(function (pt2) { var xd = X(pt2.s); cx.strokeStyle = c.strong; cx.globalAlpha = 0.35; cx.setLineDash([2, 4]); cx.beginPath(); cx.moveTo(xd + 0.5, Lo.top - 6); cx.lineTo(xd + 0.5, Lo.lanesBottom + 6); cx.stroke(); cx.setLineDash([]); cx.globalAlpha = 1; });
        var name = bd.city.toUpperCase(), w = tw(name, 12, 500), xa = Math.max(a, g0) + 6;
        if (Math.min(b, W) - xa >= w + 6) text(name, xa, Lo.top - 10, { size: bd.importance === "big" ? 13 : 12, weight: bd.importance === "big" ? 700 : 500, color: bd.importance === "big" ? c.ink : c.muted });
        bd.parts.forEach(function (ch) { S.hits.push({ type: "band", ch: ch, x0: Math.max(a, X(ch.s)), x1: Math.min(b, X(ch.e)), y0: Lo.top - 24, y1: Lo.top - 4 }); });
      });
      // year grid and the axis
      var y0 = new Date(t0).getUTCFullYear(), y1 = new Date(t1).getUTCFullYear() + 1;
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
      // lines: each lane is a thin rail from its first data to today (a faint guide before that); chapters run on it as
      // thick lines, a parallel chapter branches off at 45° and merges back
      var names = [];
      Lo.lanes.forEach(function (ln) {
        var base = ln.yOf(0), birthX = X(S.d.birth), col0 = laneCol(ln), fx = ln.first == null ? null : X(ln.first);
        var from = Math.max(g0, fx == null ? W : fx);
        // the faint guide before the first data
        cx.strokeStyle = col0; cx.globalAlpha = 0.16; cx.lineWidth = 1; cx.setLineDash([2, 5]); cx.beginPath(); cx.moveTo(Math.max(0, birthX), base); cx.lineTo(Math.min(W, fx == null ? X(S.d.end) : fx), base); cx.stroke(); cx.setLineDash([]); cx.globalAlpha = 1;
        if (fx != null) {
          // the lane is a faint engraved channel: a darker line inside its top, a light line under it (depth pass)
          var chB = Math.min(W, X(S.d.end)); if (chB > from && ln.key !== "spirit" && !ln.sub) { cx.fillStyle = c.dark ? "rgba(0,0,0,.22)" : "rgba(27,27,25,.045)"; cx.fillRect(from, base - 6, chB - from, 12); cx.fillStyle = c.dark ? "rgba(0,0,0,.45)" : "rgba(27,27,25,.10)"; cx.fillRect(from, base - 6, chB - from, 1); cx.fillStyle = c.dark ? "rgba(255,255,255,.05)" : "rgba(255,255,255,.7)"; cx.fillRect(from, base + 6, chB - from, 1); }
          cx.strokeStyle = col0; cx.globalAlpha = ln.key === "spirit" ? 0.55 : ln.sub ? 0.22 : 0.35; cx.lineWidth = ln.sub ? 1 : 1.5; cx.beginPath(); cx.moveTo(Math.max(0, fx), base); cx.lineTo(Math.min(W, xt), base); cx.stroke();
          // ahead of today the rail goes on, dashed: deadlines, events and trips sit on it
          if (xt < W) { cx.setLineDash([5, 5]); cx.beginPath(); cx.moveTo(Math.max(0, xt, fx), base); cx.lineTo(Math.min(W, X(S.d.end)), base); cx.stroke(); cx.setLineDash([]); } cx.globalAlpha = 1;
        }
        if (ln.key === "spirit") { drawWave(ln, g0); return; }
        drawBand(ln, base, g0);
        if (ln.key === "places.daily") drawDaily(ln, base, g0, ppd);
        var bySub = {}; ln.items.forEach(function (it) { (bySub[it.sub] = bySub[it.sub] || []).push(it); });
        var touch = function (it, end) { return (bySub[it.sub] || []).some(function (o2) { return o2 !== it && Math.abs((end ? o2.s : o2.e) - (end ? it.e : it.s)) <= 2 * DAY; }); };
        ln.items.forEach(function (it) {
          var a = X(it.s), b = X(it.e); if (b < -40 || a > W + 40) return;
          var col = it.ill ? c.ill : it.colour ? it.colour : (S.d.laneColours && S.d.laneColours[ln.key] ? laneCol(ln) : pc(it.pillar || ln.pillar)), yy = ln.yOf(it.sub), dy = yy - base, diag = it.sub && Math.abs(dy) > 0 && b - a > Math.abs(dy) * 2.2;
          cx.strokeStyle = col; cx.lineWidth = ln.sub ? 3 : 4.5; cx.lineCap = "round"; cx.lineJoin = "round";
          if (it.proposed) cx.setLineDash([6, 4]); else cx.setLineDash([]);
          cx.beginPath();
          if (diag) { cx.moveTo(a, base); cx.lineTo(a + Math.abs(dy), yy); cx.lineTo(b - Math.abs(dy), yy); cx.lineTo(b, base); }
          else { cx.moveTo(a, yy); cx.lineTo(Math.max(a + 2, b), yy); }
          cx.save(); cx.shadowColor = c.dark ? "rgba(0,0,0,.6)" : "rgba(27,27,25,.28)"; cx.shadowBlur = 3; cx.shadowOffsetY = 1.5; cx.stroke(); cx.restore(); cx.setLineDash([]);
          if (!it.proposed && !diag) { cx.strokeStyle = "rgba(255,255,255," + (c.dark ? ".22" : ".4") + ")"; cx.lineWidth = 1; cx.beginPath(); cx.moveTo(a + 1, yy - 1.2); cx.lineTo(Math.max(a + 2, b) - 1, yy - 1.2); cx.stroke(); }
          S.hits.push({ type: it.kind === "project" ? "project" : it.ill ? "health" : "chapter", it: it, x0: a, x1: b, y: yy, lane: ln });
          // a station at its start and end; where one segment ends and the next begins, a tick across the line
          var xa = diag ? a + Math.abs(dy) : a, xb = diag ? b - Math.abs(dy) : b;
          if (xb - xa > 12) {
            var tS = touch(it, false), tE = touch(it, true);
            if (tS && !diag) { cx.fillStyle = c.paper; cx.fillRect(a - 1.5, yy - 4, 3, 8); cx.strokeStyle = c.ink; cx.globalAlpha = 0.6; cx.lineWidth = 1.5; cx.beginPath(); cx.moveTo(a, yy - 7); cx.lineTo(a, yy + 7); cx.stroke(); cx.globalAlpha = 1; }
            if (xa >= g0 - 4 && xa <= W + 4) cap(xa + (tS ? 5 : 0), yy, col, it.importance);
            if (it.end !== null && it.e < today - DAY && xb >= g0 - 4 && xb <= W + 4) cap(xb - (tE ? 5 : 0), yy, col, it.importance);
          }
          // its name just above the line, where there is room (never on the line, never cut)
          var name = it.title || "", w = tw(name, 12, 500), va = Math.max(xa, g0 + 4) + 8, vb = Math.min(xb, W - 4) - 6;
          if (ln.key === "places") { name = String(it.title).split(" · ")[1] || ""; w = tw(name, 12, 500); }   // a neighbourhood's name; the city is the band
          if (name && (ln.key !== "places" || String(it.title).indexOf(" · ") > 0) && (ln.roomAbove[it.sub] || 0) >= (ln.sub ? 16 : 21) && vb - va > w + 4) names.push({ ln: ln, sub: it.sub, x: va, y: yy - 7, w: w, text: name, col: col });
        });
      });
      // density: ticks per day when zoomed in, one mark per month zoomed out (sized by count)
      if (ppd >= 2.2) {
        S.ticksD.forEach(function (tk) { if (!vis(tk.t) || !Lo.L[tk.lane] || (tk.lane === "places.daily" && ppd >= 16)) return; var ln = Lo.L[tk.lane], x = X(tk.t), yy = ln.tickY; cx.strokeStyle = laneCol(ln); cx.globalAlpha = 0.75; cx.lineWidth = Math.min(4, 1 + tk.n * 0.4); cx.beginPath(); cx.moveTo(x, yy); cx.lineTo(x, yy + 6); cx.stroke(); cx.globalAlpha = 1; S.hits.push({ type: "tick", tk: tk, x: x, y: yy + 3, r: 4 }); });
      } else {
        S.ticksM.forEach(function (tk) { if (!vis(tk.t) || !Lo.L[tk.lane]) return; var ln = Lo.L[tk.lane], x = X(tk.t), yy = ln.tickY + 4, r = 1.2 + Math.sqrt(tk.n / (S.maxM[tk.lane] || 1)) * Math.min(5.5, Math.max(2.5, ln.slot / 7)); cx.fillStyle = laneCol(ln); cx.globalAlpha = 0.32; cx.beginPath(); cx.arc(x, yy + r * 0.2, r, 0, Math.PI * 2); cx.fill(); cx.globalAlpha = 1; S.hits.push({ type: "bundle", tk: tk, x: x, y: yy, r: Math.max(5, r) }); });
      }
      // today
      if (xt >= 0 && xt <= W) { cx.save(); if (!c.solid) { cx.shadowColor = c.accent; cx.shadowBlur = 10; } cx.strokeStyle = c.accent; cx.lineWidth = 2; cx.beginPath(); cx.moveTo(xt + 0.5, Lo.top - 6); cx.lineTo(xt + 0.5, Lo.axisY); cx.stroke(); cx.restore(); var tl = "TODAY", twd = tw(tl, 12, 600); var tx = Math.min(W - twd - 4, Math.max(4, xt - twd / 2)); cx.fillStyle = c.paper; cx.fillRect(tx - 3, Lo.axisY - 16, twd + 6, 15); text(tl, tx, Lo.axisY - 4, { size: 12, weight: 600, color: c.accent }); }
      // stations, bursts first
      var visible = S.stations.filter(function (s) { return vis(s.t) && s.lane.shown !== false; });
      // V2.4: trips away that sit within 16 px of each other become one marker with their count; zooming in splits them
      // V2.7: a trip is a stretch from its first to its last day (at least MINW px wide); stretches that overlap or sit
      // within 16 px merge into one marker with their count, drawn over their whole span
      var MINW = 6, xEnd = function (s) { var a = X(s.t); return Math.max(a + MINW, s.e != null ? X(s.e + DAY) : a); };
      var tripsV = visible.filter(function (s) { return s.trip; }).sort(function (a, b) { return a.t - b.t; }), groups = [];
      tripsV.forEach(function (s) { var x = X(s.t), xe = xEnd(s), gl = groups[groups.length - 1]; if (gl && x - gl.x1 < 16) { gl.m.push(s); gl.x1 = Math.max(gl.x1, xe); } else groups.push({ m: [s], x0: x, x1: xe }); });
      var bundles = groups.filter(function (gq) { return gq.m.length > 1; });
      if (bundles.length) { var inB = {}; bundles.forEach(function (gq) { gq.m.forEach(function (s) { inB[s.id] = 1; }); }); visible = visible.filter(function (s) { return !inB[s.id]; }); }
      var bar = function (x0, x1, yy, col, w, dashed) { cx.save(); cx.strokeStyle = col; cx.lineWidth = w; cx.lineCap = "round"; cx.globalAlpha = 0.9; if (dashed) cx.setLineDash([5, 4]); cx.shadowColor = c.dark ? "rgba(0,0,0,.55)" : "rgba(27,27,25,.22)"; cx.shadowBlur = 2; cx.shadowOffsetY = 1; cx.beginPath(); cx.moveTo(x0, yy); cx.lineTo(x1, yy); cx.stroke(); cx.restore(); };
      bundles.forEach(function (gq) {
        var by = sy(gq.m[0]), br = 8 + Math.min(4, gq.m.length * 0.5), bc = scol(gq.m[0]), bx = (gq.x0 + gq.x1) / 2;
        if (gq.x1 - gq.x0 > 2 * br + 4) bar(gq.x0, gq.x1, by, bc, 5);
        cx.fillStyle = c.card; cx.beginPath(); cx.arc(bx, by, br, 0, Math.PI * 2); cx.fill(); cx.strokeStyle = bc; cx.lineWidth = 2; cx.setLineDash([3, 2.5]); cx.stroke(); cx.setLineDash([]);
        text(String(gq.m.length), bx, by + 4, { size: 12, weight: 700, color: c.ink, align: "center" });
        S.hits.push({ type: "trips", g: gq, x: bx, y: by, r: Math.max(br + 4, (gq.x1 - gq.x0) / 2) });
      });
      // every other stretch (a trip on its own, a health or work time, an ongoing time): a bar from its start to its end
      // (or to today while ongoing, dashed past the last known day); Spirit stretches are the curve itself
      visible.forEach(function (s) {
        if (s.e == null || s.dir || s.twin) return; var x0 = X(s.t), x1 = xEnd(s), yy = sy(s); if (x1 < g0 - 10 || x0 > W + 10) return;
        bar(x0, x1, yy, scol(s), s.trip ? 5 : 4, s.proposed);
        if (s.ongoing && x1 <= W) { cx.fillStyle = scol(s); cx.beginPath(); cx.moveTo(x1 + 2, yy - 4); cx.lineTo(x1 + 7, yy); cx.lineTo(x1 + 2, yy + 4); cx.fill(); }
        S.hits.push({ type: "station", s: s, x0: x0, x1: x1, y: yy });
      });
      // a Spirit stretch: a small cap where it ends; an ongoing one is marked at today
      visible.forEach(function (s) {
        if (s.e == null || !s.dir || s.twin) return; var xe = X(s.e), ye = s.lane.y - waveAt(xe); if (xe < g0 || xe > W + 2) return;
        if (s.ongoing) { var lab = "ongoing", lw = tw(lab, 12, 500); text(lab, Math.min(W - lw - 4, xe - lw - 8), ye + (s.dir < 0 ? 16 : -8), { size: 12, weight: 500, color: c.muted }); }
        else cap(xe, ye, s.low ? c.low : scol(s), s.size === 3 ? "big" : "medium");
        S.hits.push({ type: "station", s: s, x0: X(s.t), x1: xe, y: s.lane.y - waveAt((X(s.t) + xe) / 2) });
      });
      visible.forEach(function (s) {
        var x = X(s.t), yy = sy(s), r = R[s.size], col = scol(s);
        if (s.burst) {
          if (!c.solid) { var hg = cx.createRadialGradient(x, yy, r, x, yy, r + 20); hg.addColorStop(0, col); hg.addColorStop(1, "rgba(0,0,0,0)"); cx.globalAlpha = c.dark ? 0.34 : 0.2; cx.fillStyle = hg; cx.beginPath(); cx.arc(x, yy, r + 20, 0, Math.PI * 2); cx.fill(); }
          [r + 5, r + 10, r + 15].forEach(function (rr, i) { cx.strokeStyle = col; cx.globalAlpha = 0.6 - i * 0.16; cx.lineWidth = 1.2; cx.beginPath(); cx.arc(x, yy, rr, 0, Math.PI * 2); cx.stroke(); }); cx.globalAlpha = 1; }
      });
      visible.forEach(function (s) {
        var x = X(s.t), yy = sy(s), r = R[s.size], col = scol(s), on = S.hover === s || S.sel === s.id || S.focus === s;
        var rr2 = r + (on ? 2 : 0), dg = cx.createRadialGradient(x - rr2 * 0.35, yy - rr2 * 0.45, 0.5, x, yy, rr2); dg.addColorStop(0, c.dark ? "#3A424C" : "#FFFFFF"); dg.addColorStop(1, s.future ? c.paper : c.card);
        cx.save(); cx.shadowColor = c.dark ? "rgba(0,0,0,.65)" : "rgba(27,27,25,.3)"; cx.shadowBlur = s.size === 3 ? 6 : 4; cx.shadowOffsetY = 2; cx.fillStyle = dg; cx.beginPath(); cx.arc(x, yy, rr2, 0, Math.PI * 2); cx.fill(); cx.restore();
        cx.strokeStyle = col; cx.lineWidth = s.size === 3 ? 3 : 2.2; if (s.proposed) cx.setLineDash([3, 2.5]);
        cx.beginPath(); cx.arc(x, yy, rr2, 0, Math.PI * 2); cx.stroke(); cx.setLineDash([]);
        if (s.size >= 2 && !s.proposed) { cx.fillStyle = col; cx.beginPath(); cx.arc(x, yy, r * 0.38, 0, Math.PI * 2); cx.fill(); }
        if (on) { cx.strokeStyle = c.ink; cx.lineWidth = 1.5; cx.beginPath(); cx.arc(x, yy, r + 5, 0, Math.PI * 2); cx.stroke(); }
        S.hits.push({ type: "station", s: s, x: x, y: yy, r: r + 5 });
      });
      // segment names, above their lines, where nothing is in the way
      var placed = [];
      names.forEach(function (nm) {
        var x0 = nm.x - 3, x1 = nm.x + nm.w + 3, ya = nm.y - 12, yb = nm.y + 2;
        var clash = visible.some(function (s2) { var xs = X(s2.t), ys = sy(s2), rr = R[s2.size] + 2; return xs + rr > x0 && xs - rr < x1 && ys + rr > ya && ys - rr < yb; }) ||
          placed.some(function (p) { return x0 < p[1] && x1 > p[0] && ya < p[3] && yb > p[2]; });
        if (clash) return;
        placed.push([x0, x1, ya, yb]); cx.fillStyle = c.paper; cx.globalAlpha = 0.85; cx.fillRect(x0, ya, x1 - x0, yb - ya); cx.globalAlpha = 1;
        text(nm.text, nm.x, nm.y, { size: 12, weight: 500, color: c.dark ? nm.col : mix(nm.col, "#1B1B19", 0.25) });
      });
      // labels: rows above (upper lanes) or below (lower lanes); big stations first, then medium ones where a row is
      // still free; a label that finds no free row is not drawn (hover or focus shows it)
      var rowsA = [], rowsB = [], linesA = [], linesB = [], mid = (Lo.top + Lo.lanesBottom) / 2;
      for (var i = 0; i < Lo.rowsAbove; i++) rowsA.push([]); for (i = 0; i < Lo.rowsBelow; i++) rowsB.push([]);
      var labelOf = function (s) {
        var x = X(s.t); if (x < g0 - 2 || x > W + 2 || s.twin) return false;
        var yy = sy(s), up = s.lane.key === "spirit" ? s.dir >= 0 && yy < mid : yy < mid, label = s.trip ? s.title : s.title + " · " + say(s.date, s.precision) + (s.ongoing ? " – still going" : s.until ? " – " + say(s.until, s.untilPrecision) : ""), w = tw(label, 12, 500) + 10;   // V2.7: a trip's title already carries its dates
        if (w > W - g0 - 8) { label = s.title; w = tw(label, 12, 500) + 10; } if (w > W - g0 - 8) return false;
        var lx = Math.max(g0 + 4, Math.min(W - 4 - w, x - w / 2)), rows = up ? rowsA : rowsB, lines = up ? linesA : linesB;
        for (var k = 0; k < rows.length; k++) {
          var free = rows[k].every(function (q) { return lx + w + 8 < q[0] || lx > q[1] + 8; });
          // V2.4: its leader line passes the rows nearer the lanes: no box there may sit on it; and no earlier line
          // that passes this row may run through its box
          var lineFree = rows.slice(0, k).every(function (r2) { return r2.every(function (q) { return x < q[0] - 3 || x > q[1] + 3; }); });
          var boxFree = lines.every(function (l) { return l.row <= k || l.x < lx - 3 || l.x > lx + w + 3; });
          if (!free || !lineFree || !boxFree) continue;
          rows[k].push([lx, lx + w]); lines.push({ x: x, row: k });
          var ry = up ? Lo.top - 30 - k * 18 : Lo.belowTop + 14 + k * 18;
          cx.strokeStyle = c.strong; cx.lineWidth = 1; cx.beginPath(); cx.moveTo(x + 0.5, up ? yy - R[s.size] - 3 : yy + R[s.size] + 3); cx.lineTo(x + 0.5, up ? ry + 4 : ry - 12); cx.stroke();
          cx.save(); cx.shadowColor = c.dark ? "rgba(0,0,0,.6)" : "rgba(27,27,25,.22)"; cx.shadowBlur = 5; cx.shadowOffsetY = 2; cx.fillStyle = c.card; cx.fillRect(lx, ry - 12, w, 16); cx.restore(); cx.fillStyle = c.dark ? "rgba(255,255,255,.10)" : "rgba(255,255,255,.9)"; cx.fillRect(lx + 1, ry - 11, w - 2, 1); cx.strokeStyle = scol(s); cx.lineWidth = 1; if (s.proposed) cx.setLineDash([3, 2]); cx.strokeRect(lx + 0.5, ry - 11.5, w - 1, 15); cx.setLineDash([]);
          text(label, lx + 5, ry, { size: 12, weight: 500, color: c.ink });
          S.hits.push({ type: "station", s: s, x0: lx, x1: lx + w, y0: ry - 12, y1: ry + 4 });
          return true;
        }
        return false;
      };
      visible.filter(function (s) { return s.size === 3 || S.sel === s.id; }).forEach(labelOf);
      visible.filter(function (s) { return s.size === 2 && S.sel !== s.id; }).forEach(labelOf);
      // days you can open: a strip of day cells once a day is wide enough
      S.adminDrawn = 0;
      if (ppd >= 16) {
        var adminBy = {}; (S.d.adminTasks || []).forEach(function (tk2) { (adminBy[tk2.date] = adminBy[tk2.date] || []).push(tk2); });
        var dA = Math.floor(t0 / DAY) * DAY;
        for (var tday = dA; tday <= t1 + DAY; tday += DAY) {
          var xa2 = X(tday), xb2 = X(tday + DAY); if (xb2 < 0 || xa2 > W) continue;
          var dd = iso(tday), isT = dd === S.d.today, wk = new Date(tday).getUTCDay(), weekend = wk === 0 || wk === 6;
          cx.fillStyle = isT ? c.accent : weekend ? c.line : c.card; cx.globalAlpha = isT ? 0.9 : 1; cx.fillRect(xa2 + 1, Lo.dayRow, xb2 - xa2 - 2, 20); cx.globalAlpha = 1;
          cx.strokeStyle = c.line; cx.strokeRect(xa2 + 1.5, Lo.dayRow + 0.5, xb2 - xa2 - 3, 19);
          var adm = adminBy[dd] || [];
          if (xb2 - xa2 > 22) text(String(new Date(tday).getUTCDate()), (xa2 + xb2) / 2, adm.length ? Lo.dayRow + 10 : Lo.dayRow + 14, { size: adm.length ? 11 : 12, color: isT ? c.paper : c.ink, align: "center" });
          // V2.9.2: dated Admin tasks as small marks, week zoom only; done ones faded
          adm.slice(0, 5).forEach(function (tk2, j) { var n2 = Math.min(5, adm.length), mx = (xa2 + xb2) / 2 - (n2 * 7 - 2) / 2 + j * 7; cx.fillStyle = pc("admin"); cx.globalAlpha = tk2.done ? 0.35 : 1; cx.fillRect(mx, Lo.dayRow + 13, 5, 5); cx.globalAlpha = 1; if (!tk2.done) { cx.strokeStyle = c.dark ? "rgba(0,0,0,.5)" : "rgba(27,27,25,.45)"; cx.lineWidth = 0.8; cx.strokeRect(mx + 0.4, Lo.dayRow + 13.4, 4.2, 4.2); } S.hits.push({ type: "admin", tk: tk2, x: mx + 2.5, y: Lo.dayRow + 15.5, r: 5 }); S.adminDrawn++; });
          S.hits.push({ type: "day", date: dd, x0: xa2, x1: xb2, y0: Lo.dayRow, y1: Lo.dayRow + 20 });
        }
      }
      cx.restore();
      // lane names in the gutter at the left; the plot never draws under them. An empty lane's name is fainter.
      Lo.lanes.forEach(function (ln) {
        if (ln.sub) { cx.globalAlpha = Math.min(1, ln.f * 1.4); text(g0 < 120 ? ln.short : ln.label, 16, ln.yOf(0) + 4, { size: 12, weight: 500, color: ln.hasData ? c.muted : c.faint }); cx.strokeStyle = laneCol(ln); cx.lineWidth = 1; cx.beginPath(); cx.moveTo(g0 - 10, ln.yOf(0)); cx.lineTo(g0 - 2, ln.yOf(0)); cx.stroke(); cx.globalAlpha = 1; return; }
        var openable = S.lanes.some(function (l) { return l.sub && l.row === ln.key && (l.hasData || l.always); });
        var words = (openable ? (S.open[ln.key] ? "▾ " : "▸ ") : "") + (ln.label === "Study and work" ? (g0 < 100 ? "Study" : "Study, work") : ln.label); text(words, 6, ln.yOf(0) + 4, { size: 12, weight: 600, color: ln.first == null ? c.faint : c.ink }); cx.strokeStyle = laneCol(ln); cx.globalAlpha = ln.first == null ? 0.4 : 1; cx.lineWidth = 2; cx.beginPath(); cx.moveTo(g0 - 12, ln.yOf(0)); cx.lineTo(g0 - 2, ln.yOf(0)); cx.stroke(); cx.globalAlpha = 1;
        if (ln.key === "spirit" && ln.A) { text("↑", g0 - 26, ln.y - ln.A * 0.6 + 4, { size: 12, color: c.faint }); text("↓", g0 - 26, ln.y + ln.A * 0.6 + 4, { size: 12, color: c.faint }); } });
      cx.strokeStyle = c.line; cx.beginPath(); cx.moveTo(g0 + 0.5, Lo.top - 6); cx.lineTo(g0 + 0.5, Lo.axisY); cx.stroke();
      rowButtons();
      cv.setAttribute("aria-label", "Life map from " + iso(t0).slice(0, 4) + " to " + iso(t1).slice(0, 4) + ". " + S.stations.length + " stations. Arrow keys move, plus and minus zoom. The list after the map holds every station and chapter.");
    }
    /* V2.5: a quiet band in the row's colour at low strength (sleep and stress, mood, net worth): a value 0–1 over time */
    function drawBand(ln, base, g0) {
      var bd = (S.bands || []).filter(function (b) { return b.lane === ln.key; })[0]; if (!bd) return;
      var c = S.col, hh = Math.max(6, Math.min(16, (ln.slot || 20) * 0.38)), col = laneCol(ln), inView = function (q) { var x = X(q[0]); return x > g0 - 40 && x < S.W + 40; }, pts = bd.pts.filter(inView);
      if (!pts.length) return;
      var Y = function (q) { return base + hh / 2 - q[1] * hh; };
      cx.save(); cx.beginPath(); cx.rect(g0, 0, S.W - g0, S.H); cx.clip();
      bd.segs.forEach(function (sg) {   // each segment on its own (a gap of more than 2 days breaks the line)
        var sp = sg.filter(inView); if (!sp.length) return; if (sp.length === 1) { cx.fillStyle = col; cx.globalAlpha = 0.55; cx.beginPath(); cx.arc(X(sp[0][0]), Y(sp[0]), 1.6, 0, Math.PI * 2); cx.fill(); return; }
        cx.beginPath(); cx.moveTo(X(sp[0][0]), base + hh / 2); sp.forEach(function (q) { cx.lineTo(X(q[0]), Y(q)); }); cx.lineTo(X(sp[sp.length - 1][0]), base + hh / 2); cx.closePath();
        cx.fillStyle = col; cx.globalAlpha = c.dark ? 0.2 : 0.14; cx.fill();
        var brS = {}; (bd.bridges || []).forEach(function (br) { brS[br[0][0]] = 1; });
        cx.beginPath(); sp.forEach(function (q, i) { if (i && !brS[sp[i - 1][0]]) cx.lineTo(X(q[0]), Y(q)); else cx.moveTo(X(q[0]), Y(q)); }); cx.strokeStyle = col; cx.globalAlpha = 0.55; cx.lineWidth = 1.2; cx.stroke();
      });
      // bridged gaps (1–2 missing days): the solid line pauses and a dashed piece joins them
      (bd.bridges || []).forEach(function (br) { if (!inView(br[0]) && !inView(br[1])) return; cx.strokeStyle = col; cx.globalAlpha = 0.85; cx.lineWidth = 1.4; cx.setLineDash([2, 2]); cx.beginPath(); cx.moveTo(X(br[0][0]), Y(br[0])); cx.lineTo(X(br[1][0]), Y(br[1])); cx.stroke(); cx.setLineDash([]); });
      cx.restore(); cx.globalAlpha = 1;
      S.bandEnds = S.bandEnds || {}; S.bandEnds[ln.key] = { last: iso(bd.pts[bd.pts.length - 1][0]), segments: bd.segs.length, bridges: (bd.bridges || []).length };
      S.hits.push({ type: "bandline", ln: ln, label: bd.label, x0: Math.max(g0, X(pts[0][0])), x1: Math.min(S.W, X(pts[pts.length - 1][0])), y: base });
    }
    var MODE_COL = { walk: "#2F8F6B", bike: "#2E7FB8", bus: "#B0661A", tram: "#B0661A", subway: "#3E5BA9", train: "#6A47A8", car: "#8A5A3C", flight: "#4D6B80", ferry: "#2E7FB8", move: "#7A7468" };
    /* Daily trips: zoomed in to weeks and days, each trip as a short segment coloured by mode (zoomed out, the ticks) */
    function drawDaily(ln, base, g0, ppd) {
      if (ppd < 16) return; var t0 = dateAt(S.u0), t1 = dateAt(S.u1);
      S.daily.forEach(function (t) {
        if (t.e < t0 || t.s > t1) return; var a = X(t.s), b = Math.max(a + 2, X(t.e));
        cx.strokeStyle = MODE_COL[t.mode] || MODE_COL.move; cx.lineWidth = 3; cx.lineCap = "round"; cx.beginPath(); cx.moveTo(a, base); cx.lineTo(b, base); cx.stroke();
        S.hits.push({ type: "daily", t: t, x0: a, x1: b, y: base, lane: ln });
      });
    }
    /* the Spirit lane: the line rises above its baseline for high moments and dips below it, quieter, for hard ones */
    function drawWave(ln, g0) {
      if (!hasWave()) return;
      var c = S.col, base = ln.y, W = S.W, step = 1.5, pts = [];
      for (var x = g0; x <= W + step; x += step) pts.push([x, waveAt(x, step / 2)]);
      var fillSide = function (sign, col) {
        cx.save(); cx.beginPath(); if (sign > 0) cx.rect(g0, 0, W - g0, base); else cx.rect(g0, base, W - g0, S.H); cx.clip();
        cx.beginPath(); cx.moveTo(g0, base); pts.forEach(function (p) { cx.lineTo(p[0], base - p[1]); }); cx.lineTo(W, base); cx.closePath();
        cx.fillStyle = col; cx.globalAlpha = c.dark ? 0.2 : 0.14; cx.fill(); cx.globalAlpha = 1;
        cx.beginPath(); var on = false;
        pts.forEach(function (p) { if (Math.abs(p[1]) > 0.4 && (sign > 0 ? p[1] > 0 : p[1] < 0)) { if (!on) { cx.moveTo(p[0] - step, base); on = true; } cx.lineTo(p[0], base - p[1]); } else if (on) { cx.lineTo(p[0], base); on = false; } });
        cx.strokeStyle = col; cx.lineWidth = sign > 0 ? 2.5 : 2; cx.lineJoin = "round"; cx.lineCap = "round"; cx.stroke(); cx.restore();
      };
      fillSide(1, laneCol(ln)); fillSide(-1, c.low);
      if (S.curve) S.hits.push({ type: "spiritline", ln: ln, x0: g0, x1: W, y0: base - ln.A - 4, y1: base + ln.A + 4 });   // hover: that day's mood
      // periods: a station at each end of the plateau, and a hit to open the chapter
      S.wave.forEach(function (w) {
        if (w.kind !== "span") return;
        var a = X(w.s), b = X(w.e), yy = base - w.dir * w.amp / 3 * ln.A, col = w.dir < 0 ? c.low : laneCol(ln); if (b < g0 - 20 || a > W + 20) return;
        if (b - a > 12) { if (a >= g0) cap(a, yy, col, w.ch.importance); if (b <= W && w.ch.end) cap(b, yy, col, w.ch.importance); }
        S.hits.push({ type: "chapter", it: w.ch, x0: a, x1: b, y: yy, lane: ln });
      });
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
        var pri = h.type === "station" || h.type === "trips" ? 0 : h.type === "day" ? 0.5 : h.type === "tick" || h.type === "bundle" ? 3 : 1.5;
        if (dd + pri < bd) { bd = dd + pri; best = h; }
      });
      return best;
    }
    function tipFor(h) {
      if (!h) return null;
      if (h.type === "station") { var s = h.s, when = say(s.date, s.precision) + (s.ongoing ? " – still going" : s.until ? " – " + say(s.until, s.untilPrecision) : ""); return "<b>" + esc(s.title) + "</b><span>" + esc(when) + " · " + esc(s.lane.label) + (s.dir > 0 ? (s.e != null ? " · a high time" : " · a high moment") : s.dir < 0 ? (s.e != null ? " · a hard time" : " · a hard moment") : "") + (s.sub2 && !s.dir && !s.trip ? " · " + esc(s.sub2) : "") + (s.proposed ? " · proposed, not confirmed" : "") + "</span>" + (s.people && s.people.length ? "<span class=\"mt-names\">with " + esc(s.people.join(", ")) + "</span>" : "") + "<em>Click to zoom to " + (s.e != null ? "it" : "its day") + "</em>"; }
      if (h.type === "chapter" || h.type === "band") { var c = h.it || h.ch; return "<b>" + esc(c.title) + "</b><span>" + (c.direction ? (c.direction === "high" ? "A high time · " : "A hard time · ") : "") + esc(say(c.start, c.start_precision) + " – " + (c.end ? say(c.end, c.end_precision) : "now")) + (c.place ? " · " + esc(c.place) : "") + (c.proposed ? " · proposed, not confirmed" : "") + "</span><em>Click to open the chapter</em>"; }
      if (h.type === "project") return "<b>" + esc(h.it.title) + "</b><span>Project · " + esc(say(iso(h.it.s), "month") + " – " + (h.it.end ? say(iso(h.it.e), "month") : "now")) + "</span>";
      if (h.type === "health") return "<b>" + esc(h.it.title || "Not well") + "</b><span>" + esc(say(iso(h.it.s), "day") + " – " + say(iso(h.it.e), "day")) + "</span>";
      if (h.type === "trips") { var gm = h.g.m, lastT = gm.reduce(function (a, x) { return Math.max(a, x.e != null ? x.e : x.t); }, 0); return "<b>" + gm.length + " trips</b><span>" + esc(say(gm[0].date, "day")) + " – " + esc(say(iso(lastT), "day")) + "</span><span class=\"mt-names\">" + esc(gm.slice(0, 6).map(function (x) { return String(x.title).split(",")[0] + (x.people && x.people.length ? " (with " + x.people.join(", ") + ")" : ""); }).join(" · ") + (gm.length > 6 ? " · …" : "")) + "</span><em>Click to zoom in and see each one</em>"; }
      if (h.type === "bundle") return "<b>" + h.tk.n + " " + esc(TICK_WORD[h.tk.lane] || "marks") + "</b><span>" + esc(say(h.tk.month + "-01", "month")) + "</span>";
      if (h.type === "tick") return "<b>" + h.tk.n + " " + esc(TICK_WORD[h.tk.lane] || "marks") + "</b><span>" + esc(say(h.tk.date, "day")) + "</span><em>Click to open the day</em>";
      if (h.type === "day") return "<b>" + esc(say(h.date, "day")) + "</b><em>Click to open the Day page</em>";
      if (h.type === "admin") return "<b>" + esc(h.tk.title) + "</b><span>Admin task · " + esc(say(h.tk.date, "day")) + (h.tk.done ? " · done" : "") + "</span><em>Click to open the day</em>";
      if (h.type === "daily") return "<b>" + esc(h.t.label) + "</b><span>" + esc(say(h.t.date, "day")) + " · " + Math.max(1, Math.round((h.t.e - h.t.s) / 60000)) + " min</span>" + MAPBOX + "<em>Click to open the day</em>";
      if (h.type === "spiritline" && h.tk) { var dd2 = h.tk.day, mw = S.curve && S.curve.days[dd2]; return "<b>Spirit · " + esc(say(dd2, "day")) + "</b><span>" + (mw ? "Mood that day: " + esc(mw) : S.curve && S.curve.moodFrom && ms(dd2) >= S.curve.moodFrom ? "No mood logged that day" : "No daily mood yet: the line follows your high and low moments") + "</span>"; }
      if (h.type === "bandline") return "<b>" + esc(h.ln.label) + "</b><span>" + esc(h.label) + ", a quiet weekly band</span>";
      return null;
    }
    var MAPBOX = '<div class="mt-map" aria-hidden="true"></div><button type="button" class="mt-open" data-openmap>Open on map</button>';
    /* which hits get a small map: a place segment (where I lived), a trip, a day's or month's everyday movement */
    function previewOf(h) {
      if (!h || !o.preview) return null;
      if ((h.type === "chapter" || h.type === "band") && (h.it || h.ch).kind === "place") { var c = h.it || h.ch; return { kind: "residence", place: c.place, title: c.title, from: iso(c.s), to: c.end ? iso(c.e) : null }; }
      if (h.type === "station" && h.s.trip) return { kind: "trip", title: h.s.title, from: h.s.date, to: h.s.until || h.s.date, id: h.s.id };
      // V2.7: a bundle of trips: the places of all of them on one small map
      if (h.type === "trips") return { kind: "trips", title: h.g.m.length + " trips", trips: h.g.m.map(function (x) { return { from: x.date, to: x.until || x.date, title: x.title }; }), from: h.g.m[0].date, to: iso(h.g.m.reduce(function (a, x) { return Math.max(a, x.e != null ? x.e : x.t); }, 0)) };
      if (h.type === "daily") return { kind: "daily", from: h.t.date, to: h.t.date };
      if ((h.type === "tick" || h.type === "bundle") && h.tk.lane === "places.daily") return h.type === "tick" ? { kind: "daily", from: h.tk.date, to: h.tk.date } : { kind: "daily", from: h.tk.month + "-01", to: h.tk.month + "-31" };
      return null;
    }
    var TICK_WORD = { "people.main": "contacts with a partner", "places.daily": "places with a stay", "health.training": "workouts and activities", "people.friends": "contacts with close friends", "people.family": "contacts with family", "money.loans": "big payments", places: "day summaries", study: "work and study tasks", people: "contacts, meetings and tasks", health: "workouts and health tasks", money: "transactions and money tasks", spirit: "notes and check-ins", projects: "tasks done" };
    var mini = null, tipHit = null, tipTimer = 0;
    function showTip(h, px, py) {
      var html = tipFor(h), pv = previewOf(h); if (!html) { hideTip(); return; }
      if (pv && html.indexOf("mt-map") < 0) html = html.replace(/(<em>[^<]*<\/em>)?$/, MAPBOX + "$1");
      if (tipHit && h && tipHit.type === h.type && (tipHit.s || tipHit.it || tipHit.ch || tipHit.t || tipHit.tk) === (h.s || h.it || h.ch || h.t || h.tk) && !tip.hidden) return;
      tipHit = h; clearTimeout(tipTimer);
      if (mini) { try { mini.remove(); } catch (e) { /* gone */ } mini = null; }
      tip.innerHTML = html; tip.hidden = false; tip.classList.toggle("act", !!pv); tip._pv = pv;
      if (pv) { var box = tip.querySelector(".mt-map"); Promise.resolve(o.preview(pv)).then(function (r) { if (tip._pv !== pv || !box || !box.isConnected || !window.L || !r || !r.points || !r.points.length) { if (box && (!r || !r.points || !r.points.length)) box.outerHTML = '<p class="mt-nomap">No location data for this time.</p>'; return; }
        var Lf = window.L, base = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/" + (S.col.dark ? "World_Dark_Gray" : "World_Light_Gray");
        mini = Lf.map(box, { zoomControl: false, attributionControl: true, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false, touchZoom: false }); if (mini.attributionControl) mini.attributionControl.setPrefix(false);
        // V2.7: the same basemap as the Places page (the base and its labels)
        Lf.tileLayer(base + "_Base/MapServer/tile/{z}/{y}/{x}", { maxNativeZoom: 16, attribution: "Tiles © Esri, HERE, Garmin, © OpenStreetMap contributors" }).addTo(mini);
        Lf.tileLayer(base + "_Reference/MapServer/tile/{z}/{y}/{x}", { maxNativeZoom: 16, opacity: 0.85 }).addTo(mini);
        r.points.forEach(function (q) { Lf.circleMarker(q, { radius: r.points.length > 30 ? 2.5 : 5, color: "#fff", weight: 1, fillColor: laneCol(S.L.places), fillOpacity: 0.9 }).addTo(mini); });
        if (mini.attributionControl) mini.attributionControl.setPosition("bottomright");
        if (r.points.length === 1) mini.setView(r.points[0], r.zoom || 11); else mini.fitBounds(Lf.latLngBounds(r.points).pad(0.25), { maxZoom: 14 });
      }); }
      var tw2 = tip.offsetWidth, th = tip.offsetHeight, x = Math.max(4, Math.min(S.W - tw2 - 4, px - tw2 / 2)), y = py - th - 14; if (y < 2) y = py + 16;
      tip.style.left = x + "px"; tip.style.top = y + "px";
    }
    function hideTip() { tip.hidden = true; tipHit = null; if (mini) { try { mini.remove(); } catch (e) { /* gone */ } mini = null; } }
    tip.addEventListener("pointerenter", function () { clearTimeout(tipTimer); });
    tip.addEventListener("pointerleave", function () { tipTimer = setTimeout(hideTip, 250); });
    tip.addEventListener("click", function (e) { var b = e.target.closest("[data-openmap]"); if (b && tip._pv && o.onOpenMap) { o.onOpenMap(tip._pv); hideTip(); } });
    function act(h) {
      if (!h) return;
      if (h.type === "daily") { if (o.onDay) o.onDay(h.t.date); return; }
      if (h.type === "station") { S.sel = h.s.id; var t = h.s.t, te = h.s.e != null ? Math.max(h.s.e, t) : t, pd = Math.max(15 * DAY, (te - t) * 0.15); setView(u(t - pd), u(te + pd), true); if (o.onStation) o.onStation(h.s); return; }
      if (h.type === "chapter" || h.type === "band") { var c = h.it || h.ch; if (o.onChapter) o.onChapter(c.id); return; }
      if (h.type === "day") { if (o.onDay) o.onDay(h.date); return; }
      if (h.type === "tick" || h.type === "admin") { if (o.onDay) o.onDay(h.tk.date); return; }
      if (h.type === "trips") { var ta = h.g.m[0].t, tb = h.g.m[h.g.m.length - 1].t; setView(u(ta - 20 * DAY), u(tb + 20 * DAY), true); return; }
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
      var h = hitAt(p[0], p[1]); if (h && h.type === "spiritline") h = Object.assign({}, h, { tk: { day: iso(tAtX(p[0])) } }); var hs = h && h.type === "station" ? h.s : null; if (hs !== S.hover) { S.hover = hs; req(); }
      cv.style.cursor = h ? "pointer" : "grab"; showTip(h, p[0], p[1]);
    });
    var up = function (e) {
      var p = pt(e), wasDrag = S.drag && S.drag.moved; delete S.pointers[e.pointerId];
      if (S.pinch) { if (Object.keys(S.pointers).length < 2) { S.pinch = null; emit(); } S.drag = null; return; }
      S.drag = null; cv.style.cursor = "grab";
      if (wasDrag) { emit(); return; }
      if (e.type === "pointerup") {
        var hh2 = hitAt(p[0], p[1]);
        // a tap on a place, trip or daily trip first shows its preview (with Open on map); a second tap acts
        if (e.pointerType === "touch" && previewOf(hh2) && (!tipHit || tip.hidden || tipHit.type !== hh2.type || (tipHit.s || tipHit.it || tipHit.ch || tipHit.t || tipHit.tk) !== (hh2.s || hh2.it || hh2.ch || hh2.t || hh2.tk))) { showTip(hh2, p[0], p[1]); return; }
        act(hh2);
      }
    };
    cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
    cv.addEventListener("pointerleave", function () { if (!S.drag) { if (tip.classList.contains("act")) tipTimer = setTimeout(hideTip, 350); else hideTip(); if (S.hover) { S.hover = null; req(); } } });
    cv.addEventListener("wheel", function (e) {
      // V2.9.9 (DECISIONS "The wheel scrolls"): an up/down wheel scrolls the page; a sideways swipe pans; Ctrl/⌘ + wheel
      // or a touchpad pinch zooms (the + and - keys and the buttons too)
      var side = Math.abs(e.deltaX) > Math.abs(e.deltaY) && !e.ctrlKey;
      if (!side && !e.ctrlKey && !e.metaKey) return;
      e.preventDefault(); var p = pt(e);
      if (side) { pan(e.deltaX / S.W); return; }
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
      if (b.dataset.st != null) { var s = S.stations[+b.dataset.st]; S.focus = s; var x = X(s.t); if (x < 20 || x > S.W - 20) { var span = S.u1 - S.u0, uu = u(s.t); setView(uu - span / 2, uu + span / 2); } draw(); var x2 = X(s.t), yy = sy(s); showTip({ type: "station", s: s }, x2, yy); }
      else if (b.dataset.ch) { var c = S.chapters.filter(function (x3) { return x3.id === b.dataset.ch; })[0]; if (c) { S.focus = null; var a = X(c.s), bb = X(c.e); if (bb < 0 || a > S.W) range(iso(c.s), iso(c.e)); draw(); showTip({ type: "chapter", it: c }, Math.max(20, Math.min(S.W - 20, (Math.max(0, X(c.s)) + Math.min(S.W, X(c.e))) / 2)), S.layout.L[M.chapterLane(c)].y); } }
    });
    list.addEventListener("focusout", function () { S.focus = null; hideTip(); req(); });
    list.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      if (b.dataset.st != null) act({ type: "station", s: S.stations[+b.dataset.st] });
      else if (b.dataset.ch) act({ type: "chapter", it: S.chapters.filter(function (x) { return x.id === b.dataset.ch; })[0] });
    });
    var ro = window.ResizeObserver ? new ResizeObserver(function () { req(); }) : null; if (ro) ro.observe(wrap);
    var onWin = function () { req(); }; window.addEventListener("resize", onWin);

    function whole(animate) { setView(-U() * 0.01, u(o.mode === "future" ? S.d.end : S.d.today) + U() * 0.015, animate); }
    var api = {
      setData: function (d, keep) {
        var had = !!S.d, a = had ? iso(dateAt(S.u0)) : null, b = had ? iso(dateAt(S.u1)) : null;
        S.d = d; colours(); build(); size();
        if (had && keep) { S.u0 = u(a); S.u1 = u(b); clamp(); req(); }
        else if (o.mode === "future") { var t = ms(d.today); S.u0 = u(t - 240 * DAY); S.u1 = u(d.end) + U() * 0.01; clamp(); req(); emit(); }
        // V2.7: on a phone the whole life does not fit in 300 px: open on the last two years (drag sideways, pinch to zoom)
        else if (S.W < 600) { var tp = ms(d.today); S.u0 = u(tp - 730 * DAY); S.u1 = u(tp + 30 * DAY); clamp(); req(); emit(); }
        else whole(false);
      },
      scale: function (sc) { if (sc === S.scale) return; var a = dateAt(S.u0), b = dateAt(S.u1); S.scale = sc; build(); S.u0 = u(a); S.u1 = u(b); clamp(); req(); emit(); },
      zoomBy: function (f) { zoomAt(f); }, pan: pan, whole: function () { whole(true); }, range: function (a, b) { range(a, b, true); },
      focusDate: function (date, days) { var t = ms(date); days = days || 30; setView(u(t - days / 2 * DAY), u(t + days / 2 * DAY), true); },
      select: function (id) { S.sel = id; req(); },
      toggleRow: function (k) { toggleRow(k); }, openRows: function (keys) { (S.lanes || []).forEach(function (l) { if (!l.sub) S.open[l.key] = keys.indexOf(l.key) >= 0; }); (S.lanes || []).forEach(function (l) { if (l.sub) { l.tf = subOn(l); l.f = l.tf; } }); try { localStorage.setItem("pp.life.open", JSON.stringify(S.open)); } catch (e) { /* this browser only */ } S.layout = null; req(); },
      theme: function () { colours(); req(); },
      view: function () { return { from: iso(dateAt(S.u0)), to: iso(dateAt(S.u1)), scale: S.scale }; },
      state: function () {
        var ppd2 = S.d ? pxPerDay((dateAt(S.u0) + dateAt(S.u1)) / 2) : 0;
        return { scale: S.scale, from: iso(dateAt(S.u0)), to: iso(dateAt(S.u1)), stations: (S.stations || []).length, pxPerDay: ppd2, labels: (S.hits || []).filter(function (h) { return h.type === "station" && h.x0 != null; }).map(function (h) { return { id: h.s.id, x0: h.x0, x1: h.x1, y0: h.y0, y1: h.y1 }; }), width: S.W, height: S.H, lanes: S.layout ? S.layout.lanes.map(function (l) { return { key: l.key, row: l.row, sub: l.sub, y: l.y, n: l.n, first: l.first ? iso(l.first) : null, A: l.A, hasData: l.hasData, shown: true }; }) : [], allLanes: (S.lanes || []).map(function (l) { return { key: l.key, row: l.row, sub: l.sub, hasData: !!l.hasData, shown: l.shown !== false && (!l.sub || l.f > 0.01) }; }), open: Object.keys(S.open).filter(function (k) { return S.open[k]; }), openable: (S.lanes || []).filter(function (l) { return !l.sub && S.lanes.some(function (q) { return q.sub && q.row === l.key && (q.hasData || q.always); }); }).map(function (l) { return l.key; }), bandEnds: S.bandEnds || {}, tints: S.tints || [], adminDrawn: S.adminDrawn || 0, colours: { chapters: (S.chapters || []).filter(function (c2) { return c2.colour; }).map(function (c2) { return { id: c2.id, colour: c2.colour }; }), stations: (S.stations || []).filter(function (s2) { return s2.colour; }).map(function (s2) { return { id: s2.id, colour: s2.colour, t: iso(s2.t) }; }) }, stationAt: function (id) { var s3 = (S.stations || []).filter(function (x) { return x.id === id; })[0]; return s3 ? iso(s3.t) : null; }, wave: (S.wave || []).length, names: (S.hits || []).length,
          // V2.7: stretches (milestones with an end or ongoing), the Spirit curve, trip bundles and stretch bars drawn
          stretches: (S.stations || []).filter(function (s) { return s.e != null && !s.twin; }).map(function (s) { return { id: s.id, from: s.date, until: s.until, ongoing: s.ongoing, trip: s.trip, people: s.people || [], x0: X(s.t), x1: X(s.e + DAY) }; }),
          curve: S.curve ? { from: iso(S.curve.t0), n: S.curve.v.length, any: S.curve.any } : null, tripBundles: (S.hits || []).filter(function (h) { return h.type === "trips"; }).map(function (h) { return { n: h.g.m.length, x0: h.g.x0, x1: h.g.x1, x: h.x, y: h.y }; }),
          bars: (S.hits || []).filter(function (h) { return h.type === "station" && h.x0 != null && h.y0 == null; }).length, together: (S.stations || []).filter(function (s) { return /^tp:/.test(String(s.id)); }).length, curveAt: function (date) { if (!S.curve) return null; var i = Math.round((ms(date) - S.curve.t0) / DAY); return S.curve.v[i] == null ? null : S.curve.v[i]; } };
      },
      _x: function (date) { return X(date); }, _hit: function (x, y) { return hitAt(x, y); },
      destroy: function () { window.removeEventListener("resize", onWin); if (ro) ro.disconnect(); cancelAnimationFrame(S.raf); cancelAnimationFrame(S.anim); el.innerHTML = ""; }
    };
    return api;
  };
})();
