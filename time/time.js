/* Time (Planner V2). The stat is free hours this week. Three pages on one line: Past, Present, Future.
   Past ends at today, where Present begins, and Future continues after it.
   Every number comes from PPTime (supabase/functions/_shared/time.js), the same code the connector uses, so the page
   and Claude always agree. The page draws; every save goes through the callbacks the host passes in.
   Missing values show "—", never 0. Hours that come from a default duration are marked. */
(function () {
  var T = window.PPTime, P = window.PPTimePage = {};
  var TABS = [["past", "Past"], ["present", "Present"], ["future", "Future"]];
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var h1 = function (min) { if (min == null) return "—"; var h = Math.round(min / 6) / 10; return String(h).replace(".", ",") + " h"; };
  var hNum = function (h) { return h == null ? "—" : String(Math.round(h * 10) / 10).replace(".", ","); };
  var dt = function (s) { return new Date(s + "T12:00:00"); };
  var dmy = function (s) { return s ? dt(s).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—"; };
  var dm = function (s) { return s ? dt(s).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "—"; };
  var wd = function (s) { return dt(s).toLocaleDateString("en-GB", { weekday: "short" }); };
  var KEYOF = function (a) { return T.areaKey(a); };
  var areaVars = function (a) { var k = KEYOF(a); return "--c:var(--area-" + k + (k === "sol" ? "-ink" : "") + ");--cs:var(--area-" + k + "-soft);--ct:var(--area-" + k + "-text)"; };
  var KIND_LABEL = { place: "Where I lived", education: "Education", work: "Work", relationship: "Relationship", other: "Chapter" };
  var MS_KINDS = ["education", "work", "move", "travel", "personal", "health", "other"], CH_KINDS = ["place", "education", "work", "relationship", "other"];
  var AREAS = ["Career", "Finance", "Maintenance", "Health", "Growth", "Relationships", "Sol"];
  var DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  var daysText = function (list) { var d = (list || []).slice().sort(function (x, y) { return x - y; }); if (!d.length) return "no work days"; var run = d.every(function (n, i) { return !i || n === d[i - 1] + 1; }); return run && d.length > 2 ? DAYS[d[0] - 1] + "–" + DAYS[d[d.length - 1] - 1] : d.map(function (n) { return DAYS[n - 1]; }).join(", "); };
  var I = function (d) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + "</svg>"; };
  var IC = { minus: I('<path d="M6 12h12"/>'), plus: I('<path d="M12 6v12M6 12h12"/>'), back: I('<path d="M15 6l-6 6 6 6"/>'), fwd: I('<path d="M9 6l6 6-6 6"/>'), x: I('<path d="M6 6l12 12M18 6L6 18"/>') };

  P.mount = function (host, o) {
    o = o || {};
    var root = host.shadowRoot || host.attachShadow({ mode: "open" });
    var S = { tab: o.tab || "past", raw: null, sel: null, form: null, msg: "", loading: true, err: "", unblur: false, level: "life", settings: false }, theme = o.theme || "light";
    var tl = null, todayHandle = null, tlMode = null;
    root.innerHTML = (o.areasCss ? '<link rel="stylesheet" href="' + esc(o.areasCss) + '">' : "") + '<link rel="stylesheet" href="' + esc(o.css || "time/time.css") + '"><div class="tm" data-theme="' + theme + '"><div class="wrap"><p class="none" style="padding:40px 0">Reading your time…</p></div></div>';
    var tm = root.querySelector(".tm"), $ = function (q) { return root.querySelector(q); };
    [].forEach.call(root.querySelectorAll("link"), function (l) { l.addEventListener("load", function () { if (tl) tl.theme(); }); });
    var call = function (name) { var a = [].slice.call(arguments, 1); return Promise.resolve(o[name] ? o[name].apply(null, a) : null); };

    /* ---------- derived ---------- */
    function model() {
      var raw = S.raw, today = raw.today, s = T.settings(raw.settings), M = { today: today, s: s, win: T.sleepWindow(raw) };
      var firsts = (raw.chapters || []).map(function (c) { return c.start_date; }).concat((raw.milestones || []).map(function (m) { return T.milestoneDate(m); })).filter(Boolean).sort();
      M.birth = s.birthDate || firsts[0] || T.add(today, -365 * 30);
      var G = T.goals(raw); M.goals = G;
      var far = G.dated.length ? G.dated[G.dated.length - 1].due : today, end = [T.add(today, 365 * 4), "2030-12-31", far].sort().pop(); M.end = end;
      var near = T.add(today, 183), es = T.entries(raw, M.birth, near).concat(T.entries(Object.assign({}, raw, { habits: [] }), T.add(near, 1), end));
      M.entries = es; M.days = T.byDay(es);
      var L = T.lanes(raw.chapters, today); M.lanes = L.lanes;
      M.chapters = L.chapters.map(function (c) { return { id: c.id, title: c.title, start: c.start, end: c.end, ongoing: c.ongoing, lane: c.lane, kind: c.kind, area: c.area ? T.area(c.area) : null, colour: c.colour || null, proposed: c.source === "proposed", sub: span(c) + (c.place ? " · " + c.place : "") + (c.source === "proposed" ? " · proposed" : "") }; });
      M.milestones = (raw.milestones || []).filter(function (m) { return !m.archived_at && T.milestoneDate(m); }).map(function (m) { return { id: m.id, title: m.title, date: T.milestoneDate(m), precision: T.milestonePrecision(m), kind: m.kind, proposed: m.source === "proposed" }; }).filter(function (m) { return m.date <= today; }).sort(function (a, b) { return a.date < b.date ? -1 : 1; });
      var tlf = T.timeline(raw, today, end, "year"), pins = [];
      (tlf.events || []).forEach(function (e) { pins.push({ id: "e:" + e.id + e.date, title: e.title, date: e.date, kind: "event", precision: "day", sub: dmy(e.date) + (e.time ? " · " + e.time : e.all_day ? " · all day" : "") + " · " + e.area }); });
      (tlf.deadlines || []).forEach(function (d) { pins.push({ id: "d:" + d.id + d.date, title: d.title, date: d.date, kind: d.project ? "due" : "deadline", precision: "day", sub: dmy(d.date) + (d.project ? " · project due" : " · deadline") + " · " + d.area }); });
      (raw.milestones || []).forEach(function (m) { var d = T.milestoneDate(m); if (!m.archived_at && d && d > today) pins.push({ id: m.id, title: m.title, date: d, kind: m.kind, precision: T.milestonePrecision(m), proposed: m.source === "proposed" }); });
      M.pins = pins.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
      M.goalBands = G.dated.slice(0, 6).map(function (x, i) { return { id: x.id, title: x.title, start: today, end: x.due, lane: i, area: x.area, progress: x.progress, sub: "due " + dmy(x.due) + (x.progress != null ? " · " + x.progress + "% along" : "") }; });
      M.week = T.week(raw, T.monday(today)); M.stat = T.stat(raw);
      M.weeks = T.weeksByArea(raw, 12); M.load = T.load(raw, 12);
      M.top = T.top(raw, today.slice(0, 8) + "01", today, 6);
      M.streak = T.streak(raw.workouts, raw.sessionsMin || 2, today, raw.paused || []);
      return M;
    }
    function span(c) {
      var a = T.sayDate(c.start || String(c.start_date).slice(0, 10), c.start_precision || "day"), b = c.ongoing || !c.end_date ? "now" : T.sayDate(String(c.end_date).slice(0, 10), c.end_precision || "day");
      return a + " – " + b;
    }
    function tlData(M) { return { today: M.today, birth: M.birth, end: M.end, chapters: M.chapters, lanes: M.lanes, milestones: M.milestones, pins: M.pins, goalBands: M.goalBands, days: M.days }; }

    /* ---------- header: the stat ---------- */
    function header(M) {
      var st = M.stat, assumed = [];
      if (st.assumed.work) assumed.push("Work hours are assumed (" + daysText(M.s.workDays) + " " + T.hhmm(M.s.workStart) + "–" + T.hhmm(M.s.workEnd) + ").");
      if (st.sleep_source === "garmin") assumed.push("The sleep window comes from Garmin (" + T.hhmm(M.win.start) + "–" + T.hhmm(M.win.end) + ")."); else if (st.sleep_source === "default") assumed.push("The sleep window is assumed (" + T.hhmm(M.win.start) + "–" + T.hhmm(M.win.end) + ").");
      var max = Math.max.apply(null, M.week.days.map(function (d) { return d.available; }).concat([60]));
      var cols = M.week.days.map(function (d) {
        var isT = d.date === M.today, past = d.date < M.today, free = isT ? d.left : d.free, pl = isT ? d.plannedLeft : d.planned;
        return '<div class="wd' + (isT ? " today" : "") + (past ? " past" : "") + '" title="' + esc(wd(d.date) + " " + dm(d.date) + ": " + h1(free) + " free" + (pl ? ", " + h1(pl) + " planned" : "") + (past ? " (passed)" : "")) + '"><div class="wb" style="height:' + Math.round(d.free / max * 46) + 'px"><i style="height:' + (d.free ? Math.round(d.planned / d.free * 100) : 0) + '%"></i></div><span>' + wd(d.date).slice(0, 2) + "</span></div>";
      }).join("");
      return '<header class="top"><div><p class="eyebrow">Time</p><h1>' + hNum(st.free_hours_left) + ' <small>free hours left this week</small></h1>' +
        '<p class="sub"><span><b>' + hNum(st.planned_hours_left) + " h</b> of them already planned</span><span>" + hNum(st.free_hours) + " h free in the whole week, " + hNum(st.planned_hours) + " h planned</span></p>" +
        '<p class="quiet">After sleep, work and booked commitments.' + (assumed.length ? " " + esc(assumed.join(" ")) : "") + ' <button class="link" data-act="settings" aria-expanded="' + S.settings + '">' + (assumed.length ? "Set my hours" : "Change") + "</button></p></div>" +
        '<div class="weekbar" role="img" aria-label="Free hours per day this week. ' + esc(M.week.days.map(function (d) { return wd(d.date) + " " + h1(d.free) + " free, " + h1(d.planned) + " planned"; }).join("; ")) + '">' + cols + '<p class="key"><span><i class="k free"></i>free</span><span><i class="k pl"></i>planned</span></p></div></header>' +
        (S.settings ? settingsForm(M) : "");
    }
    function settingsForm(M) {
      var s = M.s, raw = S.raw.settings || {}, t5 = function (m, d) { return m == null ? d : T.hhmm(m); };
      return '<form class="card form" data-form="settings"><div class="sh"><h2>My hours</h2><button type="button" class="btn sm" data-act="settings">Close</button></div>' +
        '<p class="quiet">Free hours are the day minus this sleep window, minus work on these days, minus booked commitments.' + (s.workSource !== "set" ? " The work hours below are an assumption until you save them." : "") + (M.win.source === "garmin" ? " The sleep window is the middle of your synced nights." : M.win.source === "default" ? " The sleep window is an assumption." : "") + "</p>" +
        '<fieldset class="days"><legend>Work days</legend>' + DAYS.map(function (d, i) { return '<label><input type="checkbox" name="wd" value="' + (i + 1) + '"' + (s.workDays.indexOf(i + 1) >= 0 ? " checked" : "") + "><span>" + d + "</span></label>"; }).join("") + "</fieldset>" +
        '<div class="row"><label>Work from<input type="time" name="work_start" value="' + t5(s.workStart, "09:00") + '" required></label><label>until<input type="time" name="work_end" value="' + t5(s.workEnd, "18:00") + '" required></label>' +
        '<label>Asleep from<input type="time" name="sleep_start" value="' + T.hhmm(M.win.start) + '" required></label><label>until<input type="time" name="sleep_end" value="' + T.hhmm(M.win.end) + '" required></label></div>' +
        '<div class="acts"><button class="btn pri">Save my hours</button>' + (S.msg ? '<span class="msg" role="status">' + esc(S.msg) + "</span>" : "") + "</div></form>";
    }
    function rail(M) {
      return '<nav class="rail" role="tablist" aria-label="Time">' + TABS.map(function (t) {
        var sub = t[0] === "past" ? "since " + M.birth.slice(0, 4) : t[0] === "present" ? "today, " + dt(M.today).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }) : "to " + M.end.slice(0, 4);
        return '<button role="tab" id="tab-' + t[0] + '" data-tab="' + t[0] + '" aria-selected="' + (S.tab === t[0]) + '" tabindex="' + (S.tab === t[0] ? 0 : -1) + '" class="' + t[0] + (S.tab === t[0] ? " on" : "") + '"><i class="dot"></i><b>' + t[1] + "</b><span>" + esc(sub) + "</span></button>";
      }).join("") + "</nav>";
    }

    /* ---------- the timeline card (Past and Future share it) ---------- */
    function tlCard(title, sub) {
      return '<section class="card tlcard"><div class="sh"><div><h2>' + title + '</h2><p class="quiet">' + sub + '</p></div><div class="zoom" role="group" aria-label="Zoom">' +
        [["life", S.tab === "future" ? "All" : "Life"], ["year", "Year"], ["week", "Week"]].map(function (z) { return '<button class="seg' + (S.level === z[0] ? " on" : "") + '" data-zoom="' + z[0] + '" aria-pressed="' + (S.level === z[0]) + '">' + z[1] + "</button>"; }).join("") +
        '<button class="seg" data-act="day" title="Open the Day page">Day</button><span class="gap"></span><button class="ic" data-zoomby="0.55" aria-label="Zoom out" title="Zoom out ( − )">' + IC.minus + '</button><button class="ic" data-zoomby="1.8" aria-label="Zoom in" title="Zoom in ( + )">' + IC.plus + '</button></div></div>' +
        '<div id="tl" class="tl"></div>' +
        '<p class="legend"><span><i class="k fill"></i>happened</span><span><i class="k out"></i>planned</span><span><i class="k hatch"></i>default duration</span>' + (S.tab === "past" ? '<span><i class="k prop"></i>proposed, not confirmed</span>' : "") + '<span class="keys">drag to move · scroll or pinch to zoom · arrows and + − on the keyboard</span></p></section>';
    }

    /* ---------- Past ---------- */
    function past(M) {
      var html = tlCard("My life so far", "From " + dmy(M.birth) + " to today. Click a chapter to open it, a milestone to go to its day, a day to open its page.");
      html += '<div id="panel">' + panel(M) + "</div>";
      html += '<section class="two">' + spentCard(M) + '<div class="stack">' + streakCard(M) + topCard(M) + "</div></section>";
      return html;
    }
    function chapterById(id) { return (S.raw.chapters || []).filter(function (c) { return c.id === id; })[0]; }
    function panel(M) {
      if (S.form) return formHTML(M);
      var c = S.sel ? chapterById(S.sel) : null, raw = S.raw;
      if (!c) {
        var prop = (raw.chapters || []).filter(function (x) { return !x.archived_at && x.source === "proposed"; }).length + (raw.milestones || []).filter(function (x) { return !x.archived_at && x.source === "proposed"; }).length;
        return '<section class="card"><div class="sh"><h2>Chapters and milestones</h2><div class="acts"><button class="btn" data-act="new-chapter">+ Chapter</button><button class="btn" data-act="new-milestone">+ Milestone</button></div></div>' +
          (prop ? '<p class="msg">' + prop + " of these were proposed from your own milestone notes and are not confirmed yet. Open one to confirm, change or archive it, or tell Claude what to correct." + ' <button class="link" data-act="confirm-all">Confirm all as they are</button></p>' : "") +
          (M.chapters.length ? '<ul class="chips">' + M.chapters.map(function (x) { return '<li><button data-chapter="' + esc(x.id) + '" class="chip' + (x.proposed ? " prop" : "") + '"><b>' + esc(x.title) + "</b><span>" + esc(x.sub.replace(/ · proposed$/, "")) + "</span></button></li>"; }).join("") + "</ul>" : '<p class="none">No chapters yet. Add one here, or tell Claude: “add a chapter: Lisbon, March 2010 to June 2014”.</p>') +
          (M.milestones.length ? '<p class="lab">Milestones</p><ul class="mlist">' + M.milestones.map(function (m) { return '<li><button data-ms="' + esc(m.id) + '" data-date="' + m.date + '"><time>' + esc(T.sayDate(m.date, m.precision)) + "</time><span>" + esc(m.title) + (m.proposed ? ' <em class="tag">proposed</em>' : "") + '</span></button><button class="link" data-edit-ms="' + esc(m.id) + '">edit</button></li>'; }).join("") + "</ul>" : "") + "</section>";
      }
      var a = String(c.start_date).slice(0, 10), b = c.end_date ? String(c.end_date).slice(0, 10) : M.today, yA = +a.slice(0, 4), yB = +b.slice(0, 4);
      var others = M.chapters.filter(function (x) { return x.id !== c.id && x.start <= b && x.end >= a; });
      var lived = others.filter(function (x) { return x.kind === "place"; }), did = others.filter(function (x) { return x.kind !== "place"; });
      var ms = (raw.milestones || []).filter(function (m) { var d = T.milestoneDate(m); return !m.archived_at && d && (m.chapter_id === c.id || (d >= a && d <= b)); }).sort(function (x, y) { return T.milestoneDate(x) < T.milestoneDate(y) ? -1 : 1; });
      var people = (raw.people || []).filter(function (p) { return p.year_met && p.year_met >= yA && p.year_met <= yB; }).sort(function (x, y) { return x.year_met - y.year_met; });
      var links = Array.isArray(c.links) ? c.links : [], titles = raw.linkTitles || {};
      var notes = links.filter(function (l) { return l.kind === "note"; }).map(function (l) { return { id: l.id, title: titles[l.id] || "Linked note", linked: true }; });
      (raw.notes || []).forEach(function (n) { if (n.date >= a && n.date <= b && !notes.some(function (x) { return x.id === n.id; }) && !/^Milestone:/.test(n.title || "")) notes.push({ id: n.id, title: n.title || "Note", date: n.date }); });
      var docs = links.filter(function (l) { return l.kind === "doc"; }).map(function (l) { return { id: l.id, title: titles[l.id] || "Linked document" }; });
      var list = function (items, empty) { return items.length ? "<ul>" + items.join("") + "</ul>" : '<p class="none">' + empty + "</p>"; };
      return '<section class="card chapter" style="' + (c.area ? areaVars(c.area) : "") + '"><div class="sh"><div><p class="lab">' + esc(KIND_LABEL[c.kind] || "Chapter") + (c.source === "proposed" ? ' · <span class="tag">proposed from your notes</span>' : "") + "</p><h2>" + esc(c.title) + '</h2><p class="sub"><span>' + esc(span(Object.assign({ start: a, ongoing: !c.end_date }, c))) + "</span>" + (c.place ? "<span>" + esc(c.place) + "</span>" : "") + (c.area ? '<span class="dotl"><i></i>' + esc(T.area(c.area)) + "</span>" : "") + '</p></div>' +
        '<div class="acts">' + (c.source === "proposed" ? '<button class="btn pri" data-confirm="chapter" data-id="' + esc(c.id) + '">Confirm</button>' : "") + '<button class="btn" data-edit-chapter="' + esc(c.id) + '">Edit</button><button class="btn" data-archive="chapter" data-id="' + esc(c.id) + '">Archive</button><button class="ic" data-act="close-panel" aria-label="Close chapter">' + IC.x + "</button></div></div>" +
        (c.summary ? '<p class="sum">' + esc(c.summary) + "</p>" : "") +
        '<div class="cols"><div><p class="lab">' + (c.kind === "place" ? "What I did" : "Where I lived") + "</p>" + list((c.kind === "place" ? did : lived).map(function (x) { return '<li><button data-chapter="' + esc(x.id) + '"><b>' + esc(x.title) + "</b><span>" + esc(x.sub) + "</span></button></li>"; }), c.kind === "place" ? "No work or education chapter overlaps this time yet." : "No place chapter overlaps this time yet.") + (c.kind !== "place" && did.length ? '<p class="lab">At the same time</p>' + list(did.map(function (x) { return '<li><button data-chapter="' + esc(x.id) + '"><b>' + esc(x.title) + "</b><span>" + esc(x.sub) + "</span></button></li>"; }), "") : "") + "</div>" +
        '<div><p class="lab">Milestones</p>' + list(ms.map(function (m) { var d = T.milestoneDate(m); return '<li><button data-ms="' + esc(m.id) + '" data-date="' + d + '"><b>' + esc(m.title) + "</b><span>" + esc(T.sayDate(d, T.milestonePrecision(m))) + "</span></button></li>"; }), "None in this time yet.") + "</div>" +
        '<div><p class="lab">People from that time</p>' + (people.length ? '<p class="people">' + people.slice(0, 40).map(function (p) { return '<button data-person="' + esc(p.id) + '" title="met ' + p.year_met + '">' + esc(p.name) + "</button>"; }).join("") + (people.length > 40 ? '<span class="quiet">+' + (people.length - 40) + " more</span>" : "") + '</p><p class="quiet">People whose “year met” falls in these years.</p>' : '<p class="none">Nobody has a “year met” in these years.</p>') + "</div>" +
        '<div><p class="lab">Notes and documents</p>' + list(docs.map(function (x) { return '<li><button data-doc="' + esc(x.id) + '"><b>' + esc(x.title) + "</b><span>document</span></button></li>"; }).concat(notes.slice(0, 8).map(function (n) { return '<li><button data-note="' + esc(n.id) + '"><b>' + esc(n.title) + "</b><span>" + (n.linked ? "linked note" : "note · " + dmy(n.date)) + "</span></button></li>"; })), "Nothing linked yet. Tell Claude what belongs here, for example “link my thesis to this chapter”.") + (notes.length > 8 ? '<p class="quiet">+' + (notes.length - 8) + " more notes from this time</p>" : "") + "</div></div></section>";
    }
    function formHTML(M) {
      var f = S.form, v = f.values || {}, isCh = f.type === "chapter", val = function (k, d) { return esc(v[k] != null ? v[k] : d || ""); };
      var opt = function (list, cur, labels) { return list.map(function (x) { return '<option value="' + esc(x) + '"' + (String(x) === String(cur == null ? "" : cur) ? " selected" : "") + ">" + esc((labels && labels[x]) || x) + "</option>"; }).join(""); };
      var head = '<form class="card form" data-form="' + f.type + '"><div class="sh"><h2>' + (f.id ? "Edit " : "New ") + (isCh ? "chapter" : "milestone") + '</h2><button type="button" class="btn sm" data-act="cancel-form">Cancel</button></div>';
      if (isCh) return head +
        '<div class="row"><label class="grow">Title<input name="title" value="' + val("title") + '" required maxlength="120"></label><label>Kind<select name="kind">' + opt(CH_KINDS, v.kind || "place", { place: "Where I lived", education: "Education", work: "Work", relationship: "Relationship", other: "Other" }) + '</select></label><label>Place<input name="place" value="' + val("place") + '" maxlength="120"></label></div>' +
        '<div class="row"><label>From<input type="date" name="start_date" value="' + val("start_date") + '" required></label><label>Exact to the<select name="start_precision">' + opt(["day", "month", "year"], v.start_precision || "day") + '</select></label>' +
        '<label>Until<input type="date" name="end_date" value="' + val("end_date") + '"></label><label>Exact to the<select name="end_precision">' + opt(["day", "month", "year"], v.end_precision || "day") + '</select></label><label>Area<select name="area"><option value="">None</option>' + opt(AREAS, v.area ? T.area(v.area) : "") + "</select></label></div>" +
        '<p class="quiet">Leave “Until” empty while the chapter is still going on.</p>' +
        '<label>Short summary<textarea name="summary" rows="2" maxlength="600">' + val("summary") + "</textarea></label>" +
        '<div class="acts"><button class="btn pri">Save chapter</button>' + (S.msg ? '<span class="msg" role="alert">' + esc(S.msg) + "</span>" : "") + "</div></form>";
      return head +
        '<div class="row"><label class="grow">Title<input name="title" value="' + val("title") + '" required maxlength="160"></label><label>Kind<select name="kind">' + opt(MS_KINDS, v.kind || "personal") + "</select></label></div>" +
        '<div class="row"><label>Exact date<input type="date" name="date" value="' + val("date") + '"></label><span class="or">or only</span><label>Year<input type="number" name="year" min="1900" max="2200" value="' + val("year") + '" inputmode="numeric"></label><label>Month<select name="month"><option value="">not known</option>' + ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].map(function (m, i) { return '<option value="' + (i + 1) + '"' + (+v.month === i + 1 ? " selected" : "") + ">" + m + "</option>"; }).join("") + "</select></label>" +
        '<label>Chapter<select name="chapter_id"><option value="">None</option>' + M.chapters.map(function (c) { return '<option value="' + esc(c.id) + '"' + (v.chapter_id === c.id ? " selected" : "") + ">" + esc(c.title) + "</option>"; }).join("") + "</select></label></div>" +
        '<label>Note<textarea name="note" rows="2" maxlength="600">' + val("note") + "</textarea></label>" +
        '<div class="acts"><button class="btn pri">Save milestone</button>' + (f.id ? '<button type="button" class="btn" data-archive="milestone" data-id="' + esc(f.id) + '">Archive</button>' + (v.source === "proposed" ? '<button type="button" class="btn" data-confirm="milestone" data-id="' + esc(f.id) + '">Confirm as it is</button>' : "") : "") + (S.msg ? '<span class="msg" role="alert">' + esc(S.msg) + "</span>" : "") + "</div></form>";
    }
    function spentCard(M) {
      var W = M.weeks, max = Math.max.apply(null, W.weeks.map(function (w) { return w.total; }).concat([120])), cur = W.current, order = T.AREAS;
      var bars = W.weeks.map(function (w, i) {
        var segs = order.filter(function (a) { return w.by[a]; }).map(function (a) { return '<i style="height:' + Math.max(2, Math.round(w.by[a] / max * 132)) + "px;" + areaVars(a) + '"></i>'; }).join("");
        var label = "Week of " + dm(w.week) + ": " + h1(w.total) + (order.filter(function (a) { return w.by[a]; }).length ? " (" + order.filter(function (a) { return w.by[a]; }).map(function (a) { return a + " " + h1(w.by[a]); }).join(", ") + ")" : "") + (w.def ? ", " + h1(w.def) + " from default durations" : "");
        return '<button class="wk' + (i === W.weeks.length - 1 ? " cur" : "") + '" data-week="' + w.week + '" title="' + esc(label) + '" aria-label="' + esc(label) + '"><span class="col">' + (segs || '<i class="zero"></i>') + "</span><span class=\"x\">" + (i % 2 === (W.weeks.length - 1) % 2 ? dm(w.week) : "") + "</span></button>";
      }).join("");
      var areas = order.filter(function (a) { return cur.by[a] || W.average[a]; });
      var rows = areas.map(function (a) {
        var now = cur.by[a] || 0, avg = W.average[a], d = avg != null ? now - avg : null;
        return '<tr style="' + areaVars(a) + '"><th scope="row"><i class="sw"></i>' + esc(a) + "</th><td>" + h1(now) + "</td><td>" + (avg != null ? h1(avg) : "—") + '</td><td class="' + (d == null ? "" : d > 15 ? "up" : d < -15 ? "dn" : "") + '">' + (d == null ? "—" : Math.abs(d) <= 15 ? "about the same" : (d > 0 ? "▲ " : "▼ ") + h1(Math.abs(d)) + (d > 0 ? " more" : " less")) + "</td></tr>";
      }).join("");
      var defShare = cur.total ? Math.round(cur.def / cur.total * 100) : 0, guess = M.entries.filter(function (e) { return e.dated === "task_date" && e.date >= W.weeks[0].week; }).length;
      return '<section class="card"><div class="sh"><div><h2>Where the hours went</h2><p class="quiet">Hours per area per week: done tasks, events, ticked habits and workouts. The last 12 weeks.</p></div><div class="tot">' + h1(cur.total) + "<small>this week so far</small></div></div>" +
        '<div class="weeks" role="group" aria-label="Hours per week by area">' + bars + "</div>" +
        (rows ? '<table class="cmp"><caption class="sr">This week against your average week</caption><thead><tr><th scope="col">Area</th><th scope="col">This week</th><th scope="col">Average week</th><th scope="col">Difference</th></tr></thead><tbody>' + rows + "</tbody></table>" : '<p class="none">Nothing recorded in these weeks yet.</p>') +
        '<p class="quiet">' + (W.averageWeeks ? "The average is over the " + W.averageWeeks + " full weeks before this one. " : "") + (cur.def ? "<b>" + h1(cur.def) + "</b> of this week (" + defShare + " %) comes from default durations, not from durations you set. " : "") + (guess ? guess + " done tasks in these weeks have no recorded finish time and count on their planned date." : "") + "</p></section>";
    }
    function streakCard(M) {
      return '<section class="card" style="' + areaVars("Health") + '"><p class="lab ar">Training weeks in a row</p><p class="big">' + M.streak + " <small>" + (M.streak === 1 ? "week" : "weeks") + '</small></p><p class="quiet">Weeks with at least ' + (S.raw.sessionsMin || 2) + ' sessions, from Health. <button class="link" data-go="health">Open Health</button></p></section>';
    }
    function topCard(M) {
      var mon = dt(M.today).toLocaleDateString("en-GB", { month: "long" });
      return '<section class="card"><h2>What took the most time in ' + mon + "</h2>" + (M.top.length ? '<ol class="toplist">' + M.top.map(function (x) { return '<li style="' + areaVars(x.area) + '"><i class="sw"></i><span><b>' + esc(x.title) + "</b><small>" + esc(x.area) + " · " + x.kind + (x.times > 1 ? " · " + x.times + " times" : "") + (x.def ? " · default duration" : "") + "</small></span><em>" + h1(x.min) + "</em></li>"; }).join("") + "</ol>" : '<p class="none">Nothing recorded this month yet.</p>') + "</section>";
    }

    /* ---------- Present ---------- */
    function present(M) {
      var raw = S.raw, hd = raw.healthToday || {}, d = M.week.days.filter(function (x) { return x.date === M.today; })[0] || {};
      var sm = hd.sleep_minutes != null ? Math.floor(hd.sleep_minutes / 60) + " h " + ("0" + (hd.sleep_minutes % 60)).slice(-2) : null;
      var energy = hd.body_battery_now != null ? [String(hd.body_battery_now), "Body Battery now"] : hd.training_readiness != null ? [String(hd.training_readiness), "readiness"] : hd.body_battery_high != null ? [String(hd.body_battery_high), "Body Battery, today's high"] : ["—", "no energy reading today"];
      var spend = raw.spendToday, tiles = [
        ["health", "Energy", energy[0], energy[1], "health"], ["health", "Sleep", sm || "—", sm ? (hd.sleep_score != null ? "score " + hd.sleep_score : "last night") : "no sleep synced yet", "health"],
        ["none", "Free left today", h1(d.left != null ? d.left : null), d.plannedLeft ? h1(d.plannedLeft) + " of it planned" : "nothing planned in it", null],
        ["task", "Spent today", spend == null ? "—" : new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(spend), spend == null ? "no transactions read for today" : "tap to show", "finance", spend != null]];
      return '<section class="strip" aria-label="Today in numbers">' + tiles.map(function (t) { return "<" + (t[4] ? 'button data-go="' + t[4] + '"' : "div") + ' class="tile" style="--c:var(--area-' + t[0] + ");--ct:var(--area-" + t[0] + '-text)"><span class="lab ar">' + t[1] + '</span><b class="v' + (t[5] && !S.unblur ? " blur" : "") + '"' + (t[5] ? ' data-blur="1"' : "") + ">" + esc(t[2]) + '</b><span class="quiet">' + esc(t[3]) + "</span></" + (t[4] ? "button" : "div") + ">"; }).join("") + "</section>" +
        '<div id="todaySlot" class="todayslot"><p class="none" style="padding:24px">Loading today…</p></div>';
    }

    /* ---------- Future ---------- */
    function future(M) {
      var html = tlCard("What's ahead", "From today to " + M.end.slice(0, 4) + ". Goals are bars from now to their due date; pins are deadlines, events and trips. Click anywhere far ahead to zoom in.");
      var und = M.goals.undated;
      html += '<section class="card"><div class="sh"><div><h2>Goals without a due date</h2><p class="quiet">' + (und.length ? und.length + " of " + (und.length + M.goals.dated.length) + " goals have no date, so they cannot sit on the line. Give one a due date and it becomes a bar." : "Every goal has a due date.") + "</p></div></div>" +
        (und.length ? '<ul class="undated">' + und.map(function (x) { return '<li style="' + areaVars(x.area) + '"><button data-goal="' + esc(x.id) + '"><i class="sw"></i><b>' + esc(x.title) + "</b><span>" + esc(x.area) + (x.progress != null ? " · " + x.progress + " %" : "") + '</span>' + (x.progress != null ? '<span class="pg"><i style="width:' + Math.max(0, Math.min(100, x.progress)) + '%"></i></span>' : "") + "</button></li>"; }).join("") + "</ul>" : "") + "</section>";
      html += '<section class="two">' + loadCard(M) + aheadCard(M) + "</section>";
      return html;
    }
    function loadCard(M) {
      var L = M.load, max = Math.max.apply(null, L.map(function (w) { return Math.max(w.free, w.planned); }).concat([10])), over = L.filter(function (w) { return w.over; });
      var cols = L.map(function (w, i) {
        var label = (i === 0 ? "This week (what is left)" : "Week of " + dm(w.week)) + ": " + hNum(w.planned) + " h planned, " + hNum(w.free) + " h free" + (w.over ? ". Overloaded by " + hNum(w.planned - w.free) + " h" : "");
        return '<button class="lw' + (w.over ? " over" : "") + '" data-loadweek="' + w.week + '" title="' + esc(label) + '" aria-label="' + esc(label) + '"><span class="col"><span class="cap" style="height:' + Math.round(w.free / max * 132) + 'px"></span><span class="pl" style="height:' + Math.round(w.planned / max * 132) + 'px"></span></span>' + (w.over ? '<span class="flag">over</span>' : "") + '<span class="x">' + (i % 2 === 0 ? dm(w.week) : "") + "</span></button>";
      }).join("");
      return '<section class="card"><div class="sh"><div><h2>Load per week</h2><p class="quiet">Hours already planned (tasks and habits) against the free hours in each week.</p></div>' + (over.length ? '<div class="tot warn">' + over.length + "<small>" + (over.length === 1 ? "week is" : "weeks are") + " overloaded</small></div>" : '<div class="tot">0<small>overloaded weeks</small></div>') + "</div>" +
        '<div class="loads" role="group" aria-label="Planned and free hours for the next 12 weeks">' + cols + '</div><p class="legend"><span><i class="k cap"></i>free hours</span><span><i class="k plf"></i>planned</span><span><i class="k ov"></i>more planned than free</span></p>' +
        (over.length ? '<ul class="overs">' + over.map(function (w) { return "<li><b>Week of " + dm(w.week) + "</b> " + hNum(w.planned) + " h planned, " + hNum(w.free) + " h free</li>"; }).join("") + "</ul>" : "") + "</section>";
    }
    function aheadCard(M) {
      var next = M.pins.slice(0, 9);
      return '<section class="card"><h2>Next on the line</h2>' + (next.length ? '<ul class="mlist ahead">' + next.map(function (p) { return '<li><button data-pin="' + p.date + '"><time>' + esc(T.sayDate(p.date, p.precision || "day")) + "</time><span>" + esc(p.title) + ' <em class="tag">' + (p.kind === "due" ? "project due" : esc(p.kind)) + "</em></span></button></li>"; }).join("") + "</ul>" : '<p class="none">No deadlines, events or trips are on the line yet. Add an event or a deadline in the Command Center, or a future milestone here.</p>') +
        '<div class="acts" style="margin-top:10px"><button class="btn" data-act="new-milestone">+ Milestone</button><button class="btn" data-go="command">Open the Command Center</button></div></section>';
    }

    /* ---------- render ---------- */
    function render(keepTl) {
      tm.dataset.theme = theme;
      if (S.loading && !S.raw) return;
      if (S.err && !S.raw) { tm.innerHTML = '<div class="wrap"><section class="card empty"><h2>Time could not be read</h2><p class="none">' + esc(S.err) + '</p><div class="acts"><button class="btn" data-act="reload">Try again</button></div></section></div>'; return; }
      var M = S.M = model(), body = S.tab === "past" ? past(M) : S.tab === "future" ? future(M) : present(M);
      if (keepTl && tl && $("#view") && S.tab !== "present") {              // keep the canvas (and where it is zoomed to); redraw the rest
        $("#head").innerHTML = header(M); var pn = $("#panel"); if (pn) pn.innerHTML = panel(M);
        tl.setData(tlData(M)); return;
      }
      if (tl) { tl.destroy(); tl = null; }
      if (todayHandle && todayHandle.destroy) { todayHandle.destroy(); } todayHandle = null;
      tm.innerHTML = '<div class="wrap"><div id="head">' + header(M) + "</div>" + rail(M) + '<main id="view" class="page" role="tabpanel" aria-labelledby="tab-' + S.tab + '">' + body + "</main></div>";
      if (S.tab !== "present") {
        tl = window.PPTimeline.mount($("#tl"), { mode: S.tab,
          onBand: function (id, type) { if (type === "goal") return call("onOpenGoal", id); openChapter(id); },
          onPin: function () {}, onDay: function (date) { call("onOpenDay", date); },
          onView: function (v) { if (v.level !== S.level) { S.level = v.level; [].forEach.call(root.querySelectorAll("[data-zoom]"), function (b) { var on = b.dataset.zoom === S.level; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); }); } } });
        tl.setData(tlData(M)); S.level = tl.state().level;
        [].forEach.call(root.querySelectorAll("[data-zoom]"), function (b) { var on = b.dataset.zoom === S.level; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
      } else if (o.mountToday) { var slot = $("#todaySlot"); Promise.resolve(o.mountToday(slot)).then(function (h) { todayHandle = h || null; }).catch(function () { slot.innerHTML = '<p class="none" style="padding:24px">Today could not be loaded. It is still in the Command Center.</p>'; }); }
    }
    function openChapter(id) {
      S.sel = id; S.form = null; S.msg = ""; var c = chapterById(id); if (!c) return;
      if (tl) { tl.select(id); tl.range(String(c.start_date).slice(0, 10), c.end_date ? String(c.end_date).slice(0, 10) : S.raw.today); }
      var pn = $("#panel"); if (pn) { pn.innerHTML = panel(S.M); var h = pn.querySelector("h2"); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); } if (pn.getBoundingClientRect().top > window.innerHeight - 120) pn.scrollIntoView({ behavior: "smooth", block: "nearest" }); }
    }
    function load(keep) {
      S.loading = true;
      return call("load").then(function (raw) { S.loading = false; S.err = ""; if (!raw) throw new Error("No data came back."); S.raw = raw; render(keep); }).catch(function (e) { S.loading = false; S.err = (e && e.message) || "Check your connection and open the page again."; if (!S.raw) render(); });
    }
    function setTab(t, focus) { if (t === S.tab) return; S.tab = t; S.sel = null; S.form = null; S.msg = ""; S.level = "life"; render(); call("onTab", t); if (focus) { var b = $("#tab-" + t); if (b) b.focus(); } }
    function formValues(f) { var out = {}; [].forEach.call(f.elements, function (el) { if (!el.name || el.type === "checkbox") return; out[el.name] = el.value.trim(); }); return out; }
    function saved(p, okMsg) { return Promise.resolve(p).then(function () { S.form = null; S.msg = okMsg || ""; return load(true); }).catch(function (e) { S.msg = (e && e.message) || "That could not be saved."; var pn = $("#panel"); if (pn) pn.innerHTML = panel(S.M); }); }

    root.addEventListener("click", function (e) {
      var t = e.target.closest("button,[data-blur]"); if (!t) return; var d = t.dataset;
      if (d.blur && !S.unblur) { S.unblur = true; t.classList.remove("blur"); e.stopPropagation(); e.preventDefault(); return; }
      if (d.tab) return setTab(d.tab);
      if (d.zoom && tl) { tl.level(d.zoom); return; }
      if (d.zoomby && tl) { tl.zoomBy(+d.zoomby); return; }
      if (d.chapter) return openChapter(d.chapter);
      if (d.ms) { if (tl) { tl.select(d.ms); tl.focus(d.date, "week"); $("#tl").scrollIntoView({ behavior: "smooth", block: "nearest" }); } return; }
      if (d.pin || d.loadweek || d.week) { if (tl) { tl.focus(d.pin || T.add(d.loadweek || d.week, 3), "week"); $("#tl").scrollIntoView({ behavior: "smooth", block: "nearest" }); } return; }
      if (d.editMs) { var m = (S.raw.milestones || []).filter(function (x) { return x.id === d.editMs; })[0]; if (m) { S.form = { type: "milestone", id: m.id, values: { title: m.title, kind: m.kind, date: m.date ? String(m.date).slice(0, 10) : "", year: m.date ? "" : m.year, month: m.date ? "" : m.month, chapter_id: m.chapter_id, note: m.note, source: m.source } }; S.msg = ""; $("#panel").innerHTML = panel(S.M); focusForm(); } return; }
      if (d.editChapter) { var c = chapterById(d.editChapter); if (c) { S.form = { type: "chapter", id: c.id, values: { title: c.title, kind: c.kind, place: c.place, start_date: String(c.start_date).slice(0, 10), start_precision: c.start_precision, end_date: c.end_date ? String(c.end_date).slice(0, 10) : "", end_precision: c.end_precision, area: c.area, summary: c.summary } }; S.msg = ""; $("#panel").innerHTML = panel(S.M); focusForm(); } return; }
      if (d.confirm) return void saved(call("onConfirm", d.confirm, d.id));
      if (d.archive) { if (d.archive === "chapter") S.sel = null; return void saved(call("onArchive", d.archive, d.id)); }
      if (d.person) return void call("onOpenPerson", d.person);
      if (d.note) return void call("onOpenNote", d.note);
      if (d.doc) return void call("onOpenDoc", d.doc);
      if (d.goal) return void call("onOpenGoal", d.goal);
      if (d.go) return void call("onGo", d.go);
      var a = d.act;
      if (a === "settings") { S.settings = !S.settings; S.msg = ""; $("#head").innerHTML = header(S.M); if (S.settings) { var f = $('[data-form="settings"] input'); if (f) f.focus(); } }
      else if (a === "new-chapter" || a === "new-milestone") { S.form = { type: a === "new-chapter" ? "chapter" : "milestone", values: {} }; S.msg = ""; var pn = $("#panel"); if (!pn) { S.tab = "past"; render(); call("onTab", "past"); } else pn.innerHTML = panel(S.M); focusForm(); }
      else if (a === "cancel-form") { S.form = null; S.msg = ""; $("#panel").innerHTML = panel(S.M); }
      else if (a === "close-panel") { S.sel = null; if (tl) { tl.select(null); } $("#panel").innerHTML = panel(S.M); }
      else if (a === "confirm-all") saved(call("onConfirm", "all"));
      else if (a === "day") call("onOpenDay", tl ? centreDay() : S.raw.today);
      else if (a === "reload") load();
    });
    function centreDay() { var v = tl.view(), a = T.ms(v.from), b = T.ms(v.to), c = T.iso((a + b) / 2); return c > S.raw.today && S.tab === "past" ? S.raw.today : c; }
    function focusForm() { var pn = $("#panel"), f = pn && pn.querySelector("input"); if (f) { f.focus(); if (pn.getBoundingClientRect().top > window.innerHeight - 160) pn.scrollIntoView({ behavior: "smooth", block: "nearest" }); } }
    root.addEventListener("submit", function (e) {
      var f = e.target.closest("form"); if (!f) return; e.preventDefault(); var kind = f.dataset.form, v = formValues(f);
      if (kind === "settings") {
        var days = [].map.call(f.querySelectorAll('input[name="wd"]:checked'), function (x) { return +x.value; });
        if (v.work_end <= v.work_start) { S.msg = "Work must end after it starts."; $("#head").innerHTML = header(S.M); return; }
        Promise.resolve(call("onSaveSettings", { work_days: days, work_start: v.work_start, work_end: v.work_end, sleep_start: v.sleep_start, sleep_end: v.sleep_end })).then(function () { S.settings = false; S.msg = ""; return load(true); }).catch(function (x) { S.msg = (x && x.message) || "That could not be saved."; $("#head").innerHTML = header(S.M); });
        return;
      }
      if (kind === "chapter") {
        if (v.end_date && v.end_date < v.start_date) { S.msg = "The end is before the start."; $("#panel").innerHTML = panel(S.M); return; }
        var id = S.form && S.form.id; S.form.values = v;
        return void saved(call("onSaveChapter", { id: id || null, title: v.title, kind: v.kind, place: v.place || null, start_date: v.start_date, start_precision: v.start_precision, end_date: v.end_date || null, end_precision: v.end_precision, area: v.area || null, summary: v.summary || null }).then(function (row) { if (row && row.id) S.sel = row.id; }));
      }
      if (kind === "milestone") {
        if (!v.date && !v.year) { S.msg = "Give an exact date, or at least the year."; S.form.values = v; $("#panel").innerHTML = panel(S.M); return; }
        var mid = S.form && S.form.id; S.form.values = v;
        return void saved(call("onSaveMilestone", { id: mid || null, title: v.title, kind: v.kind, date: v.date || null, year: v.date ? null : +v.year, month: v.date || !v.month ? null : +v.month, chapter_id: v.chapter_id || null, note: v.note || null }));
      }
    });
    root.addEventListener("keydown", function (e) {
      var t = e.target.closest ? e.target.closest('[role="tab"]') : null; if (!t) return;
      var i = TABS.map(function (x) { return x[0]; }).indexOf(S.tab), n = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? 2 : -1;
      if (n < 0 || n > 2 || n === i) return; e.preventDefault(); setTab(TABS[n][0], true);
    });

    load();
    return {
      update: function (d) { d = d || {}; if (d.theme && d.theme !== theme) { theme = d.theme; tm.dataset.theme = theme; if (tl) setTimeout(function () { tl.theme(); }, 30); } if (d.tab && d.tab !== S.tab) setTab(d.tab); if (d.refresh) load(true); else if (d.todayData && todayHandle && todayHandle.update) todayHandle.update(d.todayData); },
      show: function (tab) { if (tab) setTab(tab); },
      state: function () { return { tab: S.tab, level: S.level, sel: S.sel, loading: S.loading, form: S.form && S.form.type, timeline: tl ? tl.state() : null, hasRaw: !!S.raw }; },
      timeline: function () { return tl; }, today: function () { return todayHandle; },
      destroy: function () { if (tl) tl.destroy(); if (todayHandle && todayHandle.destroy) todayHandle.destroy(); }
    };
  };
})();
