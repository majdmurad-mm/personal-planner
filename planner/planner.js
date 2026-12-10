/* The Planner page (Planner V2, 3 Dec): one page. On top the weekly planner: the date range in big light numerals,
   five counters with small ring gauges, and seven day columns of cards in their pillar colour (every task, event,
   habit, workout and work block of the week). Below, the open admin projects as cards; each opens in the standard
   project template. The week comes from PPPlan (supabase/functions/_shared/planner.js), the same code as the connector.
   Writes go through the host (opts.onStatus, onMove, onAdd, onNewProject, onSetIcon, onUploadIcon): a change touches
   one card, by its id; every move can be undone. Mounted into a shadow root on the shared look. */
(function () {
  "use strict";
  var PP = window.PPPlanPage = {};
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var NAME = { health: "Health", money: "Money", time: "Time", work: "Work", people: "People", spirit: "Spirit", admin: "Admin", planner: "Admin", skills: "Skills" };
  var KIND = { task: "Task", event: "Event", habit: "Habit", workout: "Workout", work: "Work block" };
  var DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var PAD = function (n) { return (n < 10 ? "0" : "") + n; };
  var hm = function (m) { m = ((Math.round(m) % 1440) + 1440) % 1440; return Math.floor(m / 60) + ":" + PAD(m % 60); };
  var dur = function (min) { return min >= 60 ? (Math.round(min / 6) / 10 + " h").replace(".", ",") : Math.round(min) + " min"; };
  var add = function (d, n) { var x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  var monday = function (d) { var x = new Date(d + "T12:00:00Z"), k = (x.getUTCDay() + 6) % 7; return add(d, -k); };
  var dname = function (d, long) { return new Date(d + "T12:00:00").toLocaleDateString("en-GB", long ? { weekday: "long", day: "numeric", month: "long" } : { weekday: "short", day: "numeric", month: "short" }); };
  var SICON = {
    open: '<circle cx="8" cy="8" r="5.5"/>',
    waiting: '<circle cx="8" cy="8" r="5.5"/><path d="M8 5v3.2l2 1.3"/>',
    done: '<circle cx="8" cy="8" r="5.5" class="f"/><path d="M5.4 8.2l1.8 1.8 3.4-3.6" class="ck"/>'
  };
  var sicon = function (s) { return '<svg class="si" viewBox="0 0 16 16" aria-hidden="true">' + SICON[s] + "</svg>"; };
  var MAX = 6;   // cards shown per day before "+ n more"

  PP.mount = function (host, o) {
    o = o || {};
    var root = host.shadowRoot || host.attachShadow({ mode: "open" }), ui = o.uiBase || "shared/ui/", q = o.ver ? "?v=" + o.ver : "";
    if (!document.getElementById("ppuiFonts")) { var fl = document.createElement("link"); fl.id = "ppuiFonts"; fl.rel = "stylesheet"; fl.href = ui + "fonts.css" + q; document.head.appendChild(fl); }
    root.innerHTML = '<link rel="stylesheet" href="' + ui + 'tokens.css' + q + '"><link rel="stylesheet" href="' + ui + 'components.css' + q + '"><link rel="stylesheet" href="' + esc(o.treeCss || "shared/tree.css") + '"><link rel="stylesheet" href="' + esc(o.css || "planner/planner.css") + '">' +
      '<div class="pl ppui" data-theme="' + (o.theme || "light") + '"><p class="none" style="padding:40px 24px">Reading your week…</p></div>';
    var el = root.querySelector(".pl"), $ = function (s) { return el.querySelector(s); };
    var S = { raw: null, today: o.today, mon: o.week ? monday(o.week) : monday(o.today), filter: null, more: {}, day: null, adding: null, menu: null, picker: null, older: false, newProj: false, urls: {}, narrow: false, focusKey: null, view: "week", tree: null, wlay: "timeline" };
    try { var wl = localStorage.getItem("pp_admin_wlay"); if (wl === "cards" || wl === "timeline") S.wlay = wl; } catch (e) { /* no storage */ }
    try { var sv = localStorage.getItem("pp_admin_view"); if (/^(week|projects|everything)$/.test(sv || "")) S.view = sv; } catch (e) { /* no storage */ }
    if (o.view && /^(week|projects|everything)$/.test(o.view)) S.view = o.view;
    var say = function (m) { if (o.toast) o.toast(m); };
    var P = function () { return window.PPPlan; };

    function load() { return Promise.resolve(o.load ? o.load() : null).then(function (raw) { if (raw) { S.raw = raw; S.urls = raw.iconUrls || S.urls; S.today = raw.today || S.today; } }); }

    /* ---------- pieces ---------- */
    function ring(c) {
      var r = 15, C = 2 * Math.PI * r, f = c.fraction || 0;
      return '<svg class="ring" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="' + r + '" class="rt"/><circle cx="20" cy="20" r="' + r + '" class="rv" stroke-dasharray="' + (C * f).toFixed(1) + " " + C.toFixed(1) + '" transform="rotate(-90 20 20)"/></svg>';
    }
    function counters(W) {
      return '<div class="ctrs" role="group" aria-label="This week, by pillar. Choose one to show only its cards.">' + W.counters.map(function (c) {
        var on = S.filter === c.pillar;
        return '<button type="button" class="ctr p-' + c.pillar + '" data-filter="' + c.pillar + '" aria-pressed="' + on + '" aria-label="' + esc(NAME[c.pillar] + ": " + c.label + " " + c.display + (c.set ? ", target not set" : "") + (on ? ". Showing only these; choose again to show all" : ". Show only these")) + '">' + ring(c) +
          '<span class="cv"><b>' + esc(c.display) + '</b><span class="cl">' + esc(c.label) + (c.set ? ' · <i>set</i>' : "") + "</span></span></button>";
      }).join("") + "</div>";
    }
    function card(c, W) {
      var miss = S.filter && c.pillar !== S.filter, task = c.kind === "task", od = c.overdue;
      var label = [KIND[c.kind], c.time != null ? hm(c.time) : null, c.title, NAME[c.pillar] || "No pillar", c.parent, dur(c.min) + (c.def ? " (default)" : ""), c.status, od ? "overdue" : null].filter(Boolean).join(", ");
      var h = '<article class="cd k-' + c.kind + " p-" + (c.pillar || "none") + " st-" + c.status + (od ? " od" : "") + (c.block ? " blk" : "") + (miss ? " miss" : "") + '" data-key="' + esc(c.key) + '"' + (c.movable ? ' draggable="true"' : "") + ' aria-label="' + esc(label) + '">';
      if (od) h += '<span class="odm" title="Overdue"><span class="pp-sr">overdue</span></span>';
      h += '<div class="c1">' + (c.time != null && !c.block ? '<span class="tm">' + hm(c.time) + "</span>" : "") + '<span class="pn">' + esc(NAME[c.pillar] || "No pillar") + "</span>" + (c.kind !== "task" ? '<span class="kd">' + esc(KIND[c.kind]) + "</span>" : "") + "</div>";
      h += (task || c.kind === "event") && c.id ? '<button type="button" class="tt" data-open="' + esc(c.id) + '">' + esc(c.title) + "</button>" : '<b class="tt">' + esc(c.title) + "</b>";
      h += '<div class="sub">' + (c.parent ? '<span class="par">' + esc(c.parent) + "</span>" : "") + "<span>" + dur(c.min) + (c.def ? ' <i>default</i>' : "") + "</span></div>";
      if (task) h += '<div class="ops"><button type="button" class="stb" data-st="' + esc(c.key) + '" aria-label="' + esc("Status " + c.status + ". " + (c.status === "done" ? "Mark open" : "Mark done") + ": " + c.title) + '">' + sicon(c.status) + '<span class="stl">' + c.status + "</span></button>" +
        '<button type="button" class="mn" data-menu="' + esc(c.key) + '" aria-haspopup="menu" aria-expanded="' + (S.menu === c.key) + '" aria-label="' + esc("More for " + c.title + ": status, move to another day") + '">⋯</button></div>';
      else if (c.movable) h += '<div class="ops"><span class="stl q">' + (c.status === "done" ? "past" : "planned") + '</span><button type="button" class="mn" data-menu="' + esc(c.key) + '" aria-haspopup="menu" aria-expanded="' + (S.menu === c.key) + '" aria-label="' + esc("Move " + c.title + " to another day") + '">⋯</button></div>';
      else h += '<div class="ops"><span class="stl q">' + (c.repeats ? "repeats" : c.block ? "work block" : c.status === "done" ? "done" : "planned") + "</span></div>";
      if (S.menu === c.key) h += menu(c, W);
      return h + "</article>";
    }
    function menu(c, W) {
      var h = '<div class="menu" role="menu" aria-label="' + esc(c.title) + '">';
      if (c.kind === "task") h += '<div class="mh">Status</div>' + ["open", "waiting", "done"].map(function (s) { return '<button type="button" role="menuitemradio" aria-checked="' + (c.status === s) + '" data-set="' + s + '" data-k="' + esc(c.key) + '">' + sicon(s) + s + "</button>"; }).join("");
      if (c.movable) {
        h += '<div class="mh">Move to</div>' + W.dates.map(function (d, i) { return d === c.date ? "" : '<button type="button" role="menuitem" data-move="' + d + '" data-k="' + esc(c.key) + '">' + DOW[i] + " " + (+d.slice(8)) + (d === S.today ? " · today" : "") + "</button>"; }).join("") +
          '<button type="button" role="menuitem" data-move="' + add(W.monday, 7) + '" data-k="' + esc(c.key) + '">Next Monday</button>' + (c.kind === "task" && c.pillar === "admin" && c.date ? '<button type="button" role="menuitem" data-move="" data-k="' + esc(c.key) + '">No date</button>' : "");
      }
      return h + "</div>";
    }
    function dayCol(d, i, W) {
      var list = W.byDay[d] || [], shown = S.more[d] ? list : list.slice(0, MAX), rest = list.length - shown.length, isT = d === S.today;
      var h = '<section class="col' + (isT ? " today" : "") + (d < S.today ? " past" : "") + '" data-day="' + d + '" aria-label="' + esc(dname(d, true) + (isT ? ", today" : "") + ", " + list.length + (list.length === 1 ? " card" : " cards")) + '">' +
        '<header><span class="dw">' + DOW[i] + '</span><span class="dn">' + (+d.slice(8)) + "</span>" + (isT ? '<span class="tdy">today</span>' : "") + "</header><div class=\"cards\">" + shown.map(function (c) { return card(c, W); }).join("") + "</div>";
      if (rest > 0) h += '<button type="button" class="more" data-more="' + d + '" aria-expanded="false">+ ' + rest + " more</button>";
      else if (S.more[d] && list.length > MAX) h += '<button type="button" class="more" data-more="' + d + '" aria-expanded="true">Show fewer</button>';
      h += S.adding === d ? '<form class="addf" data-addf="' + d + '"><input name="t" maxlength="200" required aria-label="New Admin task on ' + esc(dname(d, true)) + '" placeholder="call the landlord 10:00"><div class="row"><button class="pp-btn br sm primary">Add</button><button type="button" class="pp-btn br sm" data-act="cancel-add">Cancel</button></div></form>'
        : '<button type="button" class="addb" data-add="' + d + '" aria-label="Add an Admin task on ' + esc(dname(d, true)) + '">+</button>';
      return h + "</section>";
    }
    /* ---------- V2.9.3: the week as a timeline ----------
       Seven day columns (one on a phone) on a vertical time axis, morning to evening: dated Admin tasks (and tasks with no
       pillar), deadlines and appointments (events) at their time; items with no time in a strip at the top of each day.
       Work hours (from settings: the week model's work blocks) are a light band behind; a red line marks now on today;
       done items are faded, overdue ones marked. Drag an item to another day or time (15-minute steps) to reschedule it
       (date and time_of_day on the row, through o.onMove(card, date, "HH:MM" | null)); the strip takes the time away. */
    var TL_ITEM = function (c) { return c.kind === "event" || (c.kind === "task" && (c.pillar === "admin" || c.pillar === "planner" || !c.pillar)); };
    var hhmm = function (m) { return PAD(Math.floor(m / 60)) + ":" + PAD(m % 60); };
    function tlRange(W, dates) {
      var t0 = 7 * 60, t1 = 21 * 60;
      dates.forEach(function (d) { (W.byDay[d] || []).forEach(function (c) { if (c.time == null || !(TL_ITEM(c) || c.kind === "work")) return; t0 = Math.min(t0, Math.floor(c.time / 60) * 60); t1 = Math.max(t1, Math.min(1440, Math.ceil((c.time + Math.max(c.min || 0, 30)) / 60) * 60)); }); });
      return { t0: t0, t1: t1 };
    }
    function tlItem(c, R, lane) {
      var span = R.t1 - R.t0, top = (c.time - R.t0) / span * 100, h = Math.max(c.min || 30, 15) / span * 100, miss = S.filter && c.pillar !== S.filter;
      var label = [KIND[c.kind], c.deadline ? "deadline" : null, hm(c.time), c.title, NAME[c.pillar] || "No pillar", c.parent, c.status, c.overdue ? "overdue" : null].filter(Boolean).join(", ");
      return '<article class="cd tli k-' + c.kind + " p-" + (c.pillar || "none") + " st-" + c.status + (c.overdue ? " od" : "") + (miss ? " miss" : "") + (c.deadline ? " dl" : "") + '" data-key="' + esc(c.key) + '"' + (c.movable ? ' draggable="true"' : "") + ' aria-label="' + esc(label) + '" style="top:' + top.toFixed(3) + "%;height:" + Math.min(h, 100 - top).toFixed(3) + "%;left:calc(" + (lane.i / lane.n * 100).toFixed(2) + "% + 2px);width:calc(" + (100 / lane.n).toFixed(2) + '% - 4px)">' +
        (c.overdue ? '<span class="odm" title="Overdue"><span class="pp-sr">overdue</span></span>' : "") +
        '<time>' + hm(c.time) + (c.deadline ? " · due" : "") + "</time>" + ((c.kind === "task" || c.kind === "event") && c.id ? '<button type="button" class="tt" data-open="' + esc(c.id) + '">' + esc(c.title) + "</button>" : '<b class="tt">' + esc(c.title) + "</b>") + "</article>";
    }
    function tlLanes(list) {   // overlapping items share the column side by side
      var out = [], cl = [], end = -1;
      var flush = function () { var cols = []; cl.forEach(function (c) { var i = 0; while (cols[i] != null && cols[i] > c.time) i++; cols[i] = c.time + Math.max(c.min || 30, 15); c._i = i; }); cl.forEach(function (c) { out.push({ c: c, i: c._i, n: cols.length }); }); cl = []; };
      list.slice().sort(function (a, b) { return a.time - b.time || (b.min || 0) - (a.min || 0); }).forEach(function (c) { if (cl.length && c.time >= end) { flush(); end = -1; } cl.push(c); end = Math.max(end, c.time + Math.max(c.min || 30, 15)); });
      if (cl.length) flush(); return out;
    }
    function timeline(W, dates) {
      var R = tlRange(W, dates), span = R.t1 - R.t0, now = new Date(), nowM = now.getHours() * 60 + now.getMinutes(), hrs = "", lines = "";
      for (var hh = R.t0 / 60; hh <= R.t1 / 60; hh++) { var y = ((hh * 60 - R.t0) / span * 100).toFixed(3); if (hh < R.t1 / 60) hrs += '<span class="tlhr" style="top:' + y + '%">' + PAD(hh) + ":00</span>"; lines += '<i class="tlln" style="top:' + y + '%"></i>'; }
      var head = '<div class="tlhead" style="--n:' + dates.length + '"><span></span>' + dates.map(function (d) {
        var i = W.dates.indexOf(d), isT = d === S.today, all = (W.byDay[d] || []).filter(function (c) { return TL_ITEM(c) && c.time == null; });
        return '<div class="tlday' + (isT ? " today" : "") + (d < S.today ? " past" : "") + '"><header><span class="dw">' + DOW[i] + '</span><span class="dn">' + (+d.slice(8)) + "</span>" + (isT ? '<span class="tdy">today</span>' : "") +
          '<button type="button" class="addb" data-add="' + d + '" aria-label="Add an Admin task on ' + esc(dname(d, true)) + '">+</button></header>' +
          '<div class="tlall" data-day="' + d + '" data-strip="1" aria-label="' + esc(dname(d, true) + ": no set time, " + all.length) + '">' + all.map(function (c) { var miss = S.filter && c.pillar !== S.filter; return '<span class="cd tlc p-' + (c.pillar || "none") + " st-" + c.status + (c.overdue ? " od" : "") + (miss ? " miss" : "") + '" data-key="' + esc(c.key) + '"' + (c.movable ? ' draggable="true"' : "") + ">" + (c.deadline ? '<i class="dlt">due</i>' : "") + ((c.kind === "task" || c.kind === "event") && c.id ? '<button type="button" class="tt" data-open="' + esc(c.id) + '">' + esc(c.title) + "</button>" : "<b>" + esc(c.title) + "</b>") + (c.kind === "task" ? '<button type="button" class="stb sm" data-st="' + esc(c.key) + '" aria-label="' + esc((c.status === "done" ? "Mark open: " : "Mark done: ") + c.title) + '">' + sicon(c.status) + "</button>" : "") + "</span>"; }).join("") +
          (S.adding === d ? '<form class="addf" data-addf="' + d + '"><input name="t" maxlength="200" required aria-label="New Admin task on ' + esc(dname(d, true)) + '" placeholder="call the landlord 10:00"><div class="row"><button class="pp-btn br sm primary">Add</button><button type="button" class="pp-btn br sm" data-act="cancel-add">Cancel</button></div></form>' : "") + "</div></div>";
      }).join("") + "</div>";
      var body = '<div class="tlbody" style="--n:' + dates.length + '"><div class="tlhrs" aria-hidden="true">' + hrs + "</div>" + dates.map(function (d) {
        var isT = d === S.today, list = (W.byDay[d] || []).filter(function (c) { return TL_ITEM(c) && c.time != null; }), work = (W.byDay[d] || []).filter(function (c) { return c.kind === "work" && c.time != null; });
        return '<div class="tlcol' + (isT ? " today" : "") + (d < S.today ? " past" : "") + '" data-day="' + d + '" data-tl="1" data-t0="' + R.t0 + '" data-t1="' + R.t1 + '" aria-label="' + esc(dname(d, true) + (isT ? ", today" : "") + ", " + list.length + " at a set time") + '">' + lines +
          work.map(function (c) { return '<span class="tlwork" style="top:' + ((c.time - R.t0) / span * 100).toFixed(3) + "%;height:" + ((c.min || 0) / span * 100).toFixed(3) + '%" title="' + esc(c.title) + '"></span>'; }).join("") +
          tlLanes(list).map(function (x) { return tlItem(x.c, R, x); }).join("") +
          (isT && nowM >= R.t0 && nowM <= R.t1 ? '<span class="tlnow" style="top:' + ((nowM - R.t0) / span * 100).toFixed(3) + '%"><span>' + hm(nowM) + "</span></span>" : "") + "</div>";
      }).join("") + "</div>";
      return '<div class="tl' + (dates.length === 1 ? " one" : "") + '" role="region" aria-label="The week as a timeline. Drag an item to another day or time.">' + head + body + "</div>";
    }
    function fitTimeline() {
      var b = el.querySelector(".tlbody"); if (!b) return;
      var top = b.getBoundingClientRect().top;
      var min = S.narrow ? 520 : 300, hgt = Math.max(min, Math.floor((window.innerHeight || 800) - Math.max(0, top) - 20)); b.style.height = hgt + "px";
      /* V2.9.3 (lead): the side column (carried over + unscheduled) is as tall as the timeline and scrolls inside itself */
      var side = el.querySelector(".wkside"), tl = b.closest(".tl"); if (side && tl && !S.narrow) side.style.maxHeight = Math.max(300, Math.round(tl.getBoundingClientRect().height)) + "px";
    }
    function tray(W) {
      return '<aside class="tray" data-day="" aria-label="No date: Admin tasks without a day. Drag one onto a day, or use its menu.">' +
        '<header><span class="dw">No date</span><span class="cnt">' + W.tray.length + "</span></header><div class=\"cards\">" + (W.tray.length ? W.tray.map(function (c) { return card(c, W); }).join("") : '<p class="empty">Every Planner task has a day.</p>') + "</div></aside>";
    }
    /* V2.9.2: one-tap options for a carried-over or unscheduled task: today, tomorrow, pick a day, someday */
    function quick(c) {
      var k = esc(c.key), t = esc(c.title);
      return '<div class="qt" role="group" aria-label="' + esc("Plan " + c.title) + '"><button type="button" class="qb" data-qt="today" data-k="' + k + '" aria-label="' + t + ': today">Today</button><button type="button" class="qb" data-qt="tomorrow" data-k="' + k + '" aria-label="' + t + ': tomorrow">Tomorrow</button>' +
        '<label class="qb qpick">Pick a day<input type="date" data-qpick="' + k + '" aria-label="' + t + ': pick a day"></label>' + (c.someday ? "" : '<button type="button" class="qb" data-qt="someday" data-k="' + k + '" aria-label="' + t + ': someday">Someday</button>') + "</div>";
    }
    function qrow(c, sub) {
      return '<li class="qr cd p-' + (c.pillar || "none") + (c.overdue ? " od" : "") + '" data-key="' + esc(c.key) + '" draggable="true"><div class="qh"><button type="button" class="tt" data-open="' + esc(c.id) + '">' + esc(c.title) + "</button>" +
        '<span class="qs">' + esc(sub) + "</span></div>" + quick(c) + "</li>";
    }
    function carried(W) {
      if (!W.older.length) return "";
      return '<section class="carry" aria-labelledby="carryh"><header><h2 id="carryh">Carried over</h2><span class="cnt">' + W.older.length + '</span><span class="cn">open from before this week: give each a day</span></header><ul class="ql">' +
        W.older.map(function (c) { return qrow(c, (NAME[c.pillar] || "No pillar") + (c.parent ? " · " + c.parent : "") + " · was " + dname(c.date)); }).join("") + "</ul></section>";
    }
    function unscheduled(W) {
      var groups = W.unscheduled || [], n = groups.reduce(function (s2, g) { return s2 + g.tasks.length; }, 0);
      return '<aside class="unsch" data-day="" aria-labelledby="unh"><header><h2 id="unh">Unscheduled</h2><span class="cnt">' + n + '</span></header><p class="cn">Every open Admin task without a date. Drag one onto a day, or tap an option.</p>' +
        (n ? groups.map(function (g) { return '<section class="ug"><h3>' + esc(g.project || "No project") + ' <i>' + g.tasks.length + '</i></h3><ul class="ql">' + g.tasks.map(function (c) { return qrow(c, [c.goal ? "goal: " + c.goal : g.project ? "" : "no project", c.someday ? "someday" : "", c.priority === "P0" ? "P0" : ""].filter(Boolean).join(" · ")); }).join("") + "</ul></section>"; }).join("") : '<p class="empty">Every Admin task has a day.</p>') + "</aside>";
    }
    /* V2.9.2: Projects (Admin goals and projects as the Work tree, in Admin yellows) and Everything (every pillar on a canvas) */
    function projectsView() {
      var nop = window.PPWork ? window.PPWork.noPillarProjects(S.raw) : [];
      return '<section class="projs" aria-labelledby="ph"><div class="sh"><h2 class="pp-rule" id="ph">Admin goals and projects</h2><button type="button" class="pp-btn br sm" data-act="newproj">+ Project</button></div>' +
        (S.newProj ? '<form class="addf np" data-newproj="1"><input name="t" maxlength="160" required aria-label="New admin project" placeholder="Name of the project"><div class="row"><button class="pp-btn br sm primary">Create</button><button type="button" class="pp-btn br sm" data-act="newproj">Cancel</button></div></form>' : "") +
        '<p class="note">Sorted by priority, then due date. A project shows here when its pillar is Admin (or Admin is one of its second pillars, marked “also”).' + (nop.length ? " " + nop.length + (nop.length === 1 ? " project has no pillar and lands" : " projects have no pillar and land") + " here; move them by voice." : "") + '</p><div id="ptree" class="ptree"></div></section>';
    }
    function mountTree() {
      var W2 = window.PPWork, box = el.querySelector(S.view === "projects" ? "#ptree" : "#evtree"); if (!W2 || !window.PPTree || !box) return;
      if (S.tree) S.tree.destroy();
      var ev = S.view === "everything";
      if (ev) { var top = box.getBoundingClientRect().top; box.style.height = Math.max(440, (window.innerHeight || 800) - Math.max(0, top) - 24) + "px"; }
      var reload = function () { return load().then(render); };
      S.tree = window.PPTree.mount(box, { mode: ev ? "canvas" : "flow", theme: el.dataset.theme || "light", storeKey: ev ? "pp_tree_all" : "pp_tree_admin", nextTask: !ev, iconUrls: function () { return S.urls; }, empty: "No Admin goals or projects yet. Add one, or tell Claude.",
        onOpenProject: function (id) { if (o.onOpenProject) o.onOpenProject(id); }, onOpenGoal: o.onOpenGoal ? function (id) { o.onOpenGoal(id); } : null, onOpenTask: function (id) { if (o.onOpenItem) o.onOpenItem(id); },
        onTick: function (id, done) { return Promise.resolve(o.onTick ? o.onTick(id, done) : null).then(reload, function (e) { say((e && e.message) || "That could not be saved."); throw e; }); },
        onAddTask: function (to, title) { return Promise.resolve(o.onAddUnder ? o.onAddUnder(to, title) : null).then(function () { say("Added " + title + "."); return reload(); }, function (e) { say((e && e.message) || "That could not be added."); }); },
        // V2.9.3: a card's width (drag its edge), kept on the row so every device shows the same
        onCardWidth: o.onCardWidth ? function (kind, id, w) { (S.raw[kind === "goal" ? "goals" : "projects"] || []).forEach(function (r) { if (r.id === id) r.card_width = w; }); return o.onCardWidth(kind, id, w); } : null });
      // V2.9.3: Everything shows second pillars too (marked also) and an eighth branch, No pillar, so nothing is hidden
      S.tree.set(W2.tree(S.raw, S.today, ev ? { sort: "priority", second: true, noPillar: true } : { pillars: ["admin"], sort: "priority" }), el.dataset.theme || "light");
    }
    function olderBox(W) {
      if (!W.older.length) return "";
      return '<div class="older"><button type="button" class="pp-btn br sm od-b" data-act="older" aria-expanded="' + S.older + '">' + W.older.length + " overdue from earlier</button>" +
        (S.older ? '<div class="olist">' + W.older.map(function (c) { return card(c, W); }).join("") + "</div>" : "") + "</div>";
    }

    /* ---------- admin projects ---------- */
    function projects() {
      var R = S.raw, goals = {}; (R.goals || []).forEach(function (g) { goals[g.id] = g; });
      var mine = (R.projects || []).filter(function (p) { if (p.archived_at) return false; var g = goals[p.goal_id]; return /^(admin|planner)$/.test(p.pillar || "") || (!p.pillar && g && /^(admin|planner)$/.test(g.pillar || "")); });
      var tasksOf = function (id) { return (R.actions || []).filter(function (a) { return !a.archived_at && a.parent_type === "project" && a.parent_id === id; }); };
      var isDone = function (p) { return p.status === "done" || p.done; };
      var open = mine.filter(function (p) { return !isDone(p); }), done = mine.filter(isDone);
      var I = window.PPWorkIcons;
      var cardP = function (p) {
        var ts = tasksOf(p.id), dn = ts.filter(function (a) { return a.done; }).length, op = ts.filter(function (a) { return !a.done; });
        var next = op.map(function (a) { return a.date ? String(a.date).slice(0, 10) : null; }).filter(Boolean).concat(p.due ? [String(p.due).slice(0, 10)] : []).filter(function (d) { return d >= S.today; }).sort()[0];
        var st = isDone(p) ? "done" : p.status === "waiting" ? "waiting" : p.status === "paused" ? "paused" : "active", wait = op.filter(function (a) { return a.status === "waiting"; })[0];
        var g = goals[p.goal_id], pct = isDone(p) ? 100 : ts.length ? Math.round(dn / ts.length * 100) : 0;   // V2.9.10: a done project is complete
        return '<article class="pc st-' + st + '" data-proj="' + esc(p.id) + '"><div class="ph"><button type="button" class="pico" data-icon="' + esc(p.id) + '" aria-label="' + esc("Change the icon of " + p.title) + '" aria-expanded="' + (S.picker === p.id) + '">' + (I ? I.projectIcon(p, S.urls) : "") + "</button>" +
          '<span class="sring s-' + st + '" aria-hidden="true"></span><span class="pp-label">' + st + "</span></div>" +
          '<button type="button" class="pt" data-proj-open="' + esc(p.id) + '">' + esc(p.title) + "</button>" + (g ? '<p class="pg">' + esc(g.title) + "</p>" : "") +
          (st === "waiting" ? '<p class="wo">Waiting on: ' + esc(wait ? wait.title : "not noted yet") + "</p>" : "") +
          '<dl><div><dt>Next</dt><dd>' + (next ? esc(dname(next)) : "—") + "</dd></div><div><dt>Open</dt><dd>" + op.length + "</dd></div></dl>" +
          '<div class="pbar" role="img" aria-label="' + (isDone(p) ? "Complete" : dn + " of " + ts.length + " tasks done") + '"><i style="width:' + pct + '%"></i></div><p class="pp">' + (isDone(p) ? "Complete · 100 %" : dn + " of " + ts.length + " done") + "</p>" +
          (S.picker === p.id && I ? '<div class="pick">' + I.picker("project", p.id, p.map_icon || "") + "</div>" : "") + "</article>";
      };
      return '<section class="projs" aria-labelledby="ph"><div class="sh"><h2 class="pp-rule" id="ph">Admin projects</h2><button type="button" class="pp-btn br sm" data-act="newproj">+ Project</button></div>' +
        (S.newProj ? '<form class="addf np" data-newproj="1"><input name="t" maxlength="160" required aria-label="New admin project" placeholder="Name of the project"><div class="row"><button class="pp-btn br sm primary">Create</button><button type="button" class="pp-btn br sm" data-act="newproj">Cancel</button></div></form>' : "") +
        (open.length ? '<div class="pgrid">' + open.map(cardP).join("") + "</div>" : '<p class="empty">No open admin project. Add one, or tell Claude.</p>') +
        (done.length ? '<details class="pdone"><summary>Done (' + done.length + ")</summary><div class=\"pgrid\">" + done.map(cardP).join("") + "</div></details>" : "") + "</section>";
    }

    /* ---------- render ---------- */
    function render() {
      if (!S.raw || !P()) return;
      S.narrow = (host.getBoundingClientRect().width || 1200) < 760;
      var W = P().week(S.raw, S.mon), a = W.dates[0], b = W.dates[6];
      if (!S.day || W.dates.indexOf(S.day) < 0) S.day = W.dates.indexOf(S.today) >= 0 ? S.today : a;
      var focus = root.activeElement, fsel = focus && focus.getAttribute ? (focus.getAttribute("data-st") ? '[data-st="' + focus.getAttribute("data-st") + '"]' : focus.getAttribute("data-menu") ? '[data-menu="' + focus.getAttribute("data-menu") + '"]' : focus.getAttribute("data-filter") ? '[data-filter="' + focus.getAttribute("data-filter") + '"]' : focus.getAttribute("data-wk") ? '[data-wk="' + focus.getAttribute("data-wk") + '"]' : null) : null;
      var mo = a.slice(5, 7) === b.slice(5, 7) ? MON[+a.slice(5, 7) - 1] : MON[+a.slice(5, 7) - 1] + " – " + MON[+b.slice(5, 7) - 1];
      var h = (S.raw.sample ? '<div class="sample"><b>SAMPLE</b> · made-up week.</div>' : "") +
        '<header class="top"><div class="ttl"><div class="pp-label">Admin</div>' + (S.view === "week" ? '<h1 class="range"><span class="big">' + a.slice(8) + ' <i aria-hidden="true">→</i><span class="pp-sr"> to </span> ' + b.slice(8) + '</span><span class="mo">' + mo + " " + b.slice(0, 4) + "</span></h1>" : '<h1 class="range"><span class="big vt">' + (S.view === "projects" ? "Projects" : "Everything") + "</span></h1>") + "</div>" +
        '<div class="pp-tabs vsw" role="group" aria-label="Admin view">' + [["week", "Week"], ["projects", "Projects"], ["everything", "Everything"]].map(function (v) { return '<button type="button" class="pp-tab" data-view="' + v[0] + '" aria-pressed="' + (S.view === v[0]) + '">' + v[1] + "</button>"; }).join("") + "</div>" +
        (S.view !== "week" ? "" : '<div class="wnav" role="group" aria-label="Week"><button type="button" class="pp-btn icon" data-wk="-7" aria-label="Previous week">‹</button><button type="button" class="pp-btn br" data-wk="0"' + (W.dates.indexOf(S.today) >= 0 ? ' aria-pressed="true"' : "") + '>today</button><button type="button" class="pp-btn icon" data-wk="7" aria-label="Next week">›</button></div>') + "</header>" + '<pp-scorebar pillar="admin" class="pl-score"></pp-scorebar>';   // V2.9.3: the Admin score bar (shared/scorebar.js)
      if (S.view !== "week") { h += S.view === "projects" ? projectsView() : '<div class="evwrap"><div id="evtree" class="evtree"></div></div>'; el.innerHTML = h; mountTree(); var fv = S.focusKey ? el.querySelector(S.focusKey) : null; S.focusKey = null; if (fv) fv.focus(); return; }
      if (S.tree) { S.tree.destroy(); S.tree = null; }
      h += counters(W) + (W.workSet ? "" : '<p class="note">Work blocks show once your work hours are set in Time › My week (or tell Claude).</p>');
      var tlOn = S.wlay === "timeline";
      h += '<div class="pp-tabs wlay" role="group" aria-label="Week layout">' + [["timeline", "Timeline"], ["cards", "Cards"]].map(function (v) { return '<button type="button" class="pp-tab" data-wlay="' + v[0] + '" aria-pressed="' + (S.wlay === v[0]) + '">' + v[1] + "</button>"; }).join("") + "</div>";
      if (S.narrow) {
        var i = W.dates.indexOf(S.day);
        h += '<div class="dnav"><button type="button" class="pp-btn icon" data-dd="-1" aria-label="Previous day"' + (i <= 0 ? " disabled" : "") + '>‹</button><b>' + esc(dname(S.day, true)) + '</b><button type="button" class="pp-btn icon" data-dd="1" aria-label="Next day"' + (i >= 6 ? " disabled" : "") + ">›</button></div>" +
          carried(W) + (tlOn ? '<div class="week one tlw">' + timeline(W, [S.day]) + "</div>" : '<div class="week one">' + dayCol(S.day, i, W) + "</div>") + unscheduled(W);
      } else h += '<div class="wkgrid"><div class="wkleft">' + (tlOn ? timeline(W, W.dates) : '<div class="week">' + W.dates.map(function (d, i) { return dayCol(d, i, W); }).join("") + "</div>") + "</div>" +
        /* V2.9.3 (lead): the carried-over strip and the unscheduled list sit beside the week, so the timeline gets the height and the page fits one screen */
        '<div class="wkside">' + carried(W) + unscheduled(W) + "</div></div>";
      el.innerHTML = h;
      if (tlOn) fitTimeline();
      var f = S.focusKey ? el.querySelector(S.focusKey) : fsel ? el.querySelector(fsel) : null; S.focusKey = null;
      if (f) f.focus();
      if (S.menu && S.menuFocus) { var m = el.querySelector(".menu button"); if (m) m.focus(); } S.menuFocus = false;
      if (S.adding != null) { var inp = el.querySelector(".addf input"); if (inp) inp.focus(); }
    }

    /* ---------- writes (one card, by id) ---------- */
    function findCard(key) { var W = P().week(S.raw, S.mon), un = [].concat.apply([], (W.unscheduled || []).map(function (g) { return g.tasks; })); return W.cards.concat(W.tray, W.older, un).filter(function (c) { return c.key === key; })[0]; }
    function act(id) { return (S.raw.actions || []).filter(function (a) { return a.id === id; })[0]; }
    function setStatus(c, st) {
      var a = act(c.id); if (!a) return;
      var before = JSON.stringify(a);
      if (c.occurrence) { var dn = (a.recurrence_done || []).slice(), i = dn.indexOf(c.occurrence); if (st === "done" && i < 0) dn.push(c.occurrence); if (st !== "done" && i >= 0) dn.splice(i, 1); a.recurrence_done = dn; }
      else { a.done = st === "done"; a.done_at = st === "done" ? (a.done_at || new Date().toISOString()) : null; a.status = st === "waiting" ? "waiting" : "open"; }
      S.menu = null; S.focusKey = '[data-st="' + c.key.replace(/"/g, "") + '"]'; render();
      Promise.resolve(o.onStatus ? o.onStatus(c, st) : null).then(function () { say(c.title + ": " + st + "."); }, function (e) { Object.assign(a, JSON.parse(before)); render(); say((e && e.message) || "That could not be saved."); });
    }
    function move(c, date) {
      var row = c.kind === "event" ? (S.raw.events || []).filter(function (e) { return e.id === c.id; })[0] : act(c.id); if (!row || c.date === date) return;
      var was = row.date, wasS = row.someday; row.date = date || null; if (date) row.someday = false; S.menu = null; render();
      Promise.resolve(o.onMove ? o.onMove(c, date || null) : null).then(function () { say("Moved " + c.title + (date ? " to " + dname(date) : " to No date") + ". Undo is in the bar."); }, function (e) { row.date = was; row.someday = wasS; render(); say((e && e.message) || "That could not be moved."); });
    }
    function moveTime(c, date, time) {   // V2.9.3: the timeline: a day and a start time (minutes), or null for the all-day strip
      var row = c.kind === "event" ? (S.raw.events || []).filter(function (e) { return e.id === c.id; })[0] : act(c.id); if (!row || !date) return;
      var t = time == null ? null : hhmm(time), cur = row.time_of_day ? String(row.time_of_day).slice(0, 5) : null;
      if (c.date === date && cur === t && !(t && row.all_day)) return;
      var was = { date: row.date, time_of_day: row.time_of_day, someday: row.someday, all_day: row.all_day };
      row.date = date; row.time_of_day = t ? t + ":00" : null; if (t) row.all_day = false; row.someday = false; S.menu = null; render();
      Promise.resolve(o.onMove ? o.onMove(c, date, t) : null).then(function () { say("Moved " + c.title + " to " + dname(date) + (t ? " " + t.replace(/^0/, "") : ", no set time") + ". Undo is in the bar."); }, function (e) { Object.assign(row, was); render(); say((e && e.message) || "That could not be moved."); });
    }
    function someday(c) {
      var row = act(c.id); if (!row) return; var was = row.date, wasS = row.someday; row.date = null; row.someday = true; render();
      Promise.resolve(o.onSomeday ? o.onSomeday(c) : null).then(function () { say("Moved " + c.title + " to someday. Undo is in the bar."); }, function (e) { row.date = was; row.someday = wasS; render(); say((e && e.message) || "That could not be moved."); });
    }
    function addTask(d, text) {
      var p = P().parseAdd(text); if (!p.title) return;
      var tmp = { id: "tmp" + Date.now(), title: p.title, date: d, time_of_day: p.time ? p.time + ":00" : null, pillar: "admin", parent_type: "none", kind: "task", done: false };
      S.raw.actions.push(tmp); S.adding = null; render();
      Promise.resolve(o.onAdd ? o.onAdd(d, p.title, p.time) : null).then(function (row) { if (row && row.id) tmp.id = row.id; say("Added " + p.title + "."); }, function (e) { S.raw.actions = S.raw.actions.filter(function (a) { return a !== tmp; }); render(); say((e && e.message) || "That could not be added."); });
    }

    /* ---------- events ---------- */
    el.addEventListener("click", function (e) {
      var t = e.target, b = t.closest("button"); if (!b) return;
      var d = function (k) { return b.getAttribute("data-" + k); };
      if (d("view")) { S.view = d("view"); try { localStorage.setItem("pp_admin_view", S.view); } catch (x) { /* fine */ } S.focusKey = '[data-view="' + S.view + '"]'; render(); if (o.onView) o.onView(S.view); return; }
      if (d("qt")) { var cq = findCard(d("k")); if (!cq) return; if (d("qt") === "someday") someday(cq); else move(cq, d("qt") === "today" ? S.today : add(S.today, 1)); return; }
      if (d("wk") != null) { S.mon = d("wk") === "0" ? monday(S.today) : add(S.mon, +d("wk")); S.more = {}; S.menu = null; render(); return; }
      if (d("filter")) { S.filter = S.filter === d("filter") ? null : d("filter"); render(); return; }
      if (d("wlay")) { S.wlay = d("wlay"); try { localStorage.setItem("pp_admin_wlay", S.wlay); } catch (x) { /* fine */ } S.focusKey = '[data-wlay="' + S.wlay + '"]'; render(); return; }
      if (d("dd")) { var W = P().week(S.raw, S.mon), i = W.dates.indexOf(S.day) + +d("dd"); if (i >= 0 && i < 7) { S.day = W.dates[i]; render(); } return; }
      if (d("more")) { S.more[d("more")] = !S.more[d("more")]; render(); return; }
      if (d("add")) { S.adding = d("add"); render(); return; }
      if (d("act") === "cancel-add") { var back = S.adding; S.adding = null; S.focusKey = '[data-add="' + back + '"]'; render(); return; }
      if (d("act") === "older") { S.older = !S.older; render(); return; }
      if (d("act") === "newproj") { S.newProj = !S.newProj; render(); if (S.newProj) { var ni = el.querySelector(".np input"); if (ni) ni.focus(); } return; }
      if (d("st")) { var c = findCard(d("st")); if (c) setStatus(c, c.status === "done" ? "open" : "done"); return; }
      if (d("menu")) { S.menu = S.menu === d("menu") ? null : d("menu"); S.menuFocus = !!S.menu; render(); return; }
      if (d("set")) { var c2 = findCard(d("k")); if (c2) setStatus(c2, d("set")); return; }
      if (d("move") != null) { var c3 = findCard(d("k")); if (c3) move(c3, d("move")); return; }
      if (d("open")) { if (o.onOpenItem) o.onOpenItem(d("open")); return; }
      if (d("proj-open")) { if (o.onOpenProject) o.onOpenProject(d("proj-open")); return; }
      if (d("icon")) { S.picker = S.picker === d("icon") ? null : d("icon"); render(); return; }
      if (b.hasAttribute("data-pick-icon")) {
        var id = d("pick-id"), v = d("pick-icon"), p = (S.raw.projects || []).filter(function (x) { return x.id === id; })[0]; S.picker = null;
        if (p) { p.map_icon = v || null; render(); Promise.resolve(o.onSetIcon ? o.onSetIcon("project", id, v) : null).catch(function (er) { say((er && er.message) || "The icon could not be saved."); }); }
        return;
      }
      if (d("act") === "close-picker") { var pid = S.picker; S.picker = null; S.focusKey = '[data-icon="' + pid + '"]'; render(); return; }
    });
    el.addEventListener("change", function (e) {
      var t = e.target;
      if (t.hasAttribute && t.hasAttribute("data-qpick")) { var cp = findCard(t.getAttribute("data-qpick")); if (cp && t.value) move(cp, t.value); return; }
      if (!t.hasAttribute || !t.hasAttribute("data-pick-upload")) return;
      var f = t.files && t.files[0], id = t.getAttribute("data-pick-id"); if (!f) return; S.picker = null;
      Promise.resolve(o.onUploadIcon ? o.onUploadIcon("project", id, f) : null).then(function () { return load(); }).then(render, function (er) { say((er && er.message) || "The image could not be uploaded."); });
    });
    el.addEventListener("submit", function (e) {
      var f = e.target; e.preventDefault();
      var v = String(new FormData(f).get("t") || "").trim(); if (!v) return;
      if (f.hasAttribute("data-addf")) return addTask(f.getAttribute("data-addf"), v);
      if (f.hasAttribute("data-newproj")) { S.newProj = false; Promise.resolve(o.onNewProject ? o.onNewProject(v) : null).then(function () { return load(); }).then(function () { render(); say("Created " + v + "."); }, function (er) { render(); say((er && er.message) || "That could not be created."); }); }
    });
    el.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        if (S.menu) { var k = S.menu; S.menu = null; S.focusKey = '[data-menu="' + k + '"]'; render(); return; }
        if (S.adding) { var a = S.adding; S.adding = null; S.focusKey = '[data-add="' + a + '"]'; render(); return; }
        if (S.picker) { var p = S.picker; S.picker = null; S.focusKey = '[data-icon="' + p + '"]'; render(); return; }
      }
      if (e.target.closest && e.target.closest(".menu") && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
        e.preventDefault(); var items = [].slice.call(el.querySelectorAll(".menu button")), i = items.indexOf(e.target); var n = items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]; if (n) n.focus();
      }
    });
    // drag a card onto a day (or the No date tray); only that card moves
    var dragKey = null;
    el.addEventListener("dragstart", function (e) { if (e.target.closest && e.target.closest("input,label")) return; var c = e.target.closest && e.target.closest(".cd[draggable]"); if (!c) return; dragKey = c.getAttribute("data-key"); e.dataTransfer.effectAllowed = "move"; try { e.dataTransfer.setData("text/plain", dragKey); } catch (x) { /* fine */ } c.classList.add("drag"); });
    el.addEventListener("dragend", function (e) { var c = e.target.closest && e.target.closest(".cd"); if (c) c.classList.remove("drag"); [].forEach.call(el.querySelectorAll(".over"), function (x) { x.classList.remove("over"); }); dragKey = null; });
    el.addEventListener("dragover", function (e) { var col = e.target.closest && e.target.closest("[data-day]"); if (!col || !dragKey) return; e.preventDefault(); e.dataTransfer.dropEffect = "move"; [].forEach.call(el.querySelectorAll(".over"), function (x) { if (x !== col) x.classList.remove("over"); }); col.classList.add("over"); });
    el.addEventListener("drop", function (e) {
      var col = e.target.closest && e.target.closest("[data-day]"); if (!col) return; e.preventDefault();
      var key = dragKey || (e.dataTransfer && e.dataTransfer.getData("text/plain")), c = key && findCard(key); dragKey = null;
      col.classList.remove("over"); if (!c || !c.movable) return;
      var to = col.getAttribute("data-day") || "";
      if (col.hasAttribute("data-tl")) { var rb = col.getBoundingClientRect(), t0 = +col.getAttribute("data-t0"), t1 = +col.getAttribute("data-t1"), m = t0 + (e.clientY - rb.top) / (rb.height || 1) * (t1 - t0); m = Math.max(t0, Math.min(t1 - 15, Math.round(m / 15) * 15)); moveTime(c, to, m); return; }
      if (col.hasAttribute("data-strip")) { moveTime(c, to, null); return; }
      if (!to && !(c.kind === "task" && c.pillar === "admin")) { say("Only Admin tasks can go to No date."); return; }
      move(c, to);
    });
    // swipe between days on a phone
    var sx = null;
    el.addEventListener("pointerdown", function (e) { if (S.narrow && e.target.closest(".week.one")) sx = e.clientX; });
    el.addEventListener("pointerup", function (e) { if (S.narrow && sx != null && Math.abs(e.clientX - sx) > 60) { var W = P().week(S.raw, S.mon), i = W.dates.indexOf(S.day) + (e.clientX < sx ? 1 : -1); if (i >= 0 && i < 7) { S.day = W.dates[i]; render(); } } sx = null; });
    var ro = window.ResizeObserver ? new ResizeObserver(function () { if (S.raw && ((host.getBoundingClientRect().width || 1200) < 760) !== S.narrow) render(); else fitTimeline(); }) : null; if (ro) ro.observe(host);
    window.addEventListener("resize", fitTimeline);

    load().then(render, function (e) { console.warn(e); el.innerHTML = '<p class="none" style="padding:40px 24px">Admin could not be read. Check your connection and open it again.</p>'; });
    return {
      update: function (p) { p = p || {}; if (p.theme) el.dataset.theme = p.theme; if (p.today) S.today = p.today; if (p.week) S.mon = monday(p.week); if (p.refresh) load().then(render); else render(); },
      state: function () { return S; }
    };
  };
})();
