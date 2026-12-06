/* Time (Planner V2), in the planner's new look (shared/ui). One line: Past · Present · Future.
   Past has three zoom tabs: Life (the life as a metro map, edge to edge: time/metro.js), Year (the Time Matrix:
   time/matrix.js) and Week (cards: time/week.js). Present is today. Future continues the metro map past today, with
   goals as bars and the load per week. Clicking a day anywhere opens the Day page.
   Chapters and milestones are edited by voice (the connector's chapter and milestone tools), not on the page; the page
   reads them again by itself, so an edit shows without a reload. Proposed items have a dashed outline until confirmed.
   Every number comes from PPTime (supabase/functions/_shared/time.js), the same code the connector uses.
   Work hours count only once they are set in "My week"; until then free hours say "assumed". Missing values show "—". */
(function () {
  var T = window.PPTime, P = window.PPTimePage = {};
  var TABS = [["past", "Past"], ["present", "Present"], ["future", "Future"], ["places", "Places"]], ZOOMS = [["life", "Life"], ["year", "Year"]];   // the Week moved to the Planner pillar (3 Dec): a week link opens the Planner
  var LAYERS = [["all", "All"], ["health", "Health"], ["money", "Money"], ["time", "Time and Place"], ["work", "Work"], ["people", "People"], ["spirit", "Spirit"], ["admin", "Admin"]], VIEWS = [["mood", "Mood"], ["energy", "Energy"], ["places", "Places"]];
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var h1 = function (min) { if (min == null) return "—"; var h = Math.round(min / 6) / 10; return String(h).replace(".", ",") + " h"; };
  var hNum = function (h) { return h == null ? "—" : String(Math.round(h * 10) / 10).replace(".", ","); };
  var dt = function (s) { return new Date(s + "T12:00:00"); };
  var dmy = function (s) { return s ? dt(s).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—"; };
  var dm = function (s) { return s ? dt(s).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "—"; };
  var day10 = function (v) { return v ? String(v).slice(0, 10) : null; };
  var KIND_LABEL = { place: "Where I lived", education: "Education", work: "Work", relationship: "Relationship", other: "Chapter" };
  var DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  var daysText = function (list) { var d = (list || []).slice().sort(function (x, y) { return x - y; }); if (!d.length) return "no work days"; var run = d.every(function (n, i) { return !i || n === d[i - 1] + 1; }); return run && d.length > 2 ? DAYS[d[0] - 1] + "–" + DAYS[d[d.length - 1] - 1] : d.map(function (n) { return DAYS[n - 1]; }).join(", "); };
  var pv = function (p) { return "--c:var(--p-" + (p || "none") + ")"; };

  P.mount = function (host, o) {
    o = o || {};
    var root = host.shadowRoot || host.attachShadow({ mode: "open" });
    var placesH = null;   // V2.4: the Places view
    var wantWeek = o.zoom === "week"; if (wantWeek) setTimeout(function () { call("onOpenPlanner", null); }, 0);
    var S = { tab: o.tab || "past", zoom: o.zoom && o.zoom !== "week" ? o.zoom : "life", raw: null, loading: true, err: "", panel: null, msg: "", msgBad: false, layer: o.layer || "all", year: o.year || null, weekOff: 0, scale: "compressed", myweek: !!o.myweek, unblur: false };
    try { var sc = localStorage.getItem("pp.time.scale"); if (sc === "even") S.scale = "even"; } catch (e) { /* private window */ }
    var theme = o.theme || "light", ui = o.uiBase || "shared/ui/", q = o.ver ? "?v=" + o.ver : "";
    if (!document.getElementById("ppuiFonts")) { var fl = document.createElement("link"); fl.id = "ppuiFonts"; fl.rel = "stylesheet"; fl.href = ui + "fonts.css" + q; document.head.appendChild(fl); }
    root.innerHTML = (o.leafletCss ? '<link rel="stylesheet" href="' + esc(o.leafletCss) + '">' : "") + '<link rel="stylesheet" href="' + ui + 'tokens.css' + q + '"><link rel="stylesheet" href="' + ui + 'components.css' + q + '"><link rel="stylesheet" href="' + esc(o.css || "time/time.css") + '"><div class="tm ppui" data-theme="' + theme + '"><div class="tm-wrap"><p class="none" style="padding:40px 0">Reading your time…</p></div></div>';
    var tm = root.querySelector(".tm"), $ = function (s) { return root.querySelector(s); };
    var metro = null, matrix = null, week = null, todayHandle = null, scoreCache = {};
    [].forEach.call(root.querySelectorAll("link"), function (l) { l.addEventListener("load", function () { if (metro) metro.theme(); }); });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { if (metro) metro.theme(); });   // the legend may wrap differently once the fonts are in: fit again
    var call = function (name) { var a = [].slice.call(arguments, 1); return Promise.resolve(o[name] ? o[name].apply(null, a) : null); };

    /* ---------- derived ---------- */
    function model() {
      var raw = S.raw, today = raw.today, s = T.settings(raw.settings), ix = T.index(raw), M = { today: today, s: s, win: T.sleepWindow(raw), garmin: T.garminWindow ? T.garminWindow(raw) : null, ix: ix };   // V2.9.3: Garmin's own times, for comparison
      var firsts = (raw.chapters || []).map(function (c) { return day10(c.start_date); }).concat((raw.milestones || []).map(function (m) { return T.milestoneDate(m); })).filter(Boolean).sort();
      M.birth = s.birthDate || firsts[0] || T.add(today, -365 * 30);
      var G = T.goals(raw); M.goals = G;
      (raw.goals || []).forEach(function (g) { var x = G.dated.concat(G.undated).filter(function (r) { return r.id === g.id; })[0]; if (x) x.pillar = T.pillarOfGoal(g); });
      var far = G.dated.length ? G.dated[G.dated.length - 1].due : today; M.end = [T.add(today, 365 * 4), "2030-12-31", far].sort().pop();
      // V2.3: where the owner was each day (home, around Berlin, travelling), from the location history
      M.places = raw.location && window.PPPlaces ? window.PPPlaces.days(raw.location).days : null;
      M.week = T.week(raw, T.monday(today)); M.stat = T.stat(raw); M.load = T.load(raw, 12);
      M.proposed = (raw.chapters || []).filter(function (c) { return !c.archived_at && c.source === "proposed"; }).map(function (c) { return { type: "Chapter", title: c.title, when: span(c), id: c.id }; })
        .concat((raw.milestones || []).filter(function (m) { return !m.archived_at && m.source === "proposed"; }).map(function (m) { return { type: "Milestone", title: m.title, when: T.sayDate(T.milestoneDate(m), T.milestonePrecision(m)), id: m.id }; }));
      return M;
    }
    function span(c) {
      var a = T.sayDate(day10(c.start_date) || c.start, c.start_precision || "day"), b = !c.end_date ? "now" : T.sayDate(day10(c.end_date), c.end_precision || "day");
      return a + " – " + b;
    }
    /* what the metro map draws. V2.5: every chapter, milestone, tick, band and trip sits on a line of its row:
       places.residence / places.trips / places.daily, work.main / work.courses / work.projects, people.main /
       people.friends / people.family, health.main / health.training / health.sleep, spirit.main / spirit.experiences /
       spirit.mood, money.main / money.loans / money.networth (a row's main line has the row's own key in metro.js). */
    var LINE_OF_KIND = { place: "places.residence", education: "work.main", work: "work.main", relationship: "people.main", money: "money.main", spirit: "spirit.main", other: "spirit.main" };
    var MS_LINE = function (m) { return m.line || (m.legacy_table === "location" ? "places.trips" : m.kind === "move" ? "places.residence" : m.kind === "travel" ? "places.trips" : m.kind === "education" || m.kind === "work" ? "work.main" : m.kind === "health" ? "health.main" : m.kind === "money" ? "money.main" : m.kind === "personal" ? "people.main" : "spirit.main"); };
    function metroData(M, future) {
      var raw = S.raw, today = M.today, ix = M.ix;
      var chapters = (raw.chapters || []).filter(function (c) { return !c.archived_at && c.start_date; }).map(function (c) { return { id: c.id, title: c.title, kind: c.kind, line: c.line || LINE_OF_KIND[c.kind] || "spirit.main", start: T.anchor(c.start_date, c.start_precision), end: c.end_date ? T.anchor(c.end_date, c.end_precision) : null, start_precision: c.start_precision || "day", end_precision: c.end_precision || "day", colour: c.colour || (c.subtype && window.PPColour && window.PPColour.SUBTYPE[c.subtype]) || null, subtype: c.subtype || null, place: c.place || null, proposed: c.source === "proposed", direction: c.direction || null, strength: c.strength || null, importance: c.importance || null, pillar: c.kind === "education" || c.kind === "work" ? "work" : c.kind === "place" ? "time" : c.kind === "money" ? "money" : c.kind === "spirit" ? "spirit" : "people" }; });
      // V2.7: the people on each milestone (milestone_people), by name
      var pName = {}; (raw.people || []).forEach(function (p) { pName[p.id] = p.name; }); var onMs = {}; (raw.msPeople || []).forEach(function (l) { if (pName[l.person_id]) (onMs[l.milestone_id] = onMs[l.milestone_id] || []).push({ id: l.person_id, name: pName[l.person_id], role: l.role }); });
      var ms = (raw.milestones || []).filter(function (m) { return !m.archived_at && T.milestoneDate(m); }).map(function (m) { var ln = MS_LINE(m); return { id: m.id, title: m.title, date: T.milestoneDate(m), precision: T.milestonePrecision(m), kind: m.kind, line: ln, chapter_id: m.chapter_id || null, proposed: m.source === "proposed", direction: m.direction || null, strength: m.strength || null, importance: m.importance || null, sub: m.kind, trip: ln === "places.trips", lane: null, note: m.note || null, colour: m.colour || null,
        until: m.ongoing ? null : day10(m.until) || null, until_precision: m.until_precision || "day", ongoing: !!m.ongoing, people: (onMs[m.id] || []).map(function (x) { return x.name; }) }; });   // V2.7: a milestone can last, and has its people
      // V2.9.2: year-only dates sit mid-year, and a milestone that marks a chapter change sits on that border (labels still say the year)
      T.snapMilestones(ms, chapters); ms.forEach(function (m) { if (m.drawn_at) m.date = m.drawn_at; });
      // experiences (concerts, nice moments, travel highlights) are purple stations on Spirit › Experiences, sized by how big
      (raw.experiences || []).forEach(function (e) { if (e.archived_at || e.status === "planned" || !e.date) return; var xs = T.stretchOf(e.date, e.end_date);   // V2.9.2 add-on: an experience with an end date is a stretch (a bar), the dot sized by how big it was
        ms.push({ id: "x:" + e.id, title: e.title || "An experience", date: day10(e.date), precision: "day", kind: "spirit", line: "spirit.experiences", size: e.size || "medium", sub: e.type || "experience", experience: true, until: xs ? xs.end : null, until_precision: "day", people: (e.people || []).map(function (id) { return pName[id]; }).filter(Boolean) }); });
      if (future) {
        var tl = T.timeline(raw, today, M.end, "year");
        (tl.events || []).forEach(function (e) { if (e.date > today) { var trip = /trip|travel|flight|urlaub|holiday/i.test(e.title); ms.push({ id: "e:" + e.id + e.date, title: e.title, date: e.date, precision: "day", kind: trip ? "travel" : "event", line: trip ? "places.trips" : "people.main", pillar: T.areaPillar(e.area) || "people", trip: trip, sub: "event" }); } });
        (tl.deadlines || []).forEach(function (d) { ms.push({ id: "d:" + d.id + d.date, title: d.title, date: d.date, precision: "day", kind: d.project ? "due" : "deadline", line: "work.projects", pillar: T.areaPillar(d.area) || "work", sub: d.project ? "project due" : "deadline" }); });
      }
      var ticks = [], entries = T.entries(Object.assign({}, raw, { habits: [] }), M.birth, today);
      entries.forEach(function (e) {
        if (e.planned || e.kind === "work") return;
        if (e.kind === "workout") ticks.push({ date: e.date, lane: "health.training" });
        else if (e.kind === "task") { var tl2 = e.pillar === "work" || e.pillar === "skills" ? "study" : e.pillar === "money" ? "money" : e.pillar === "health" ? "health" : e.pillar === "people" ? "people" : e.pillar === "spirit" ? "spirit" : null; if (tl2) ticks.push({ date: e.date, lane: tl2 }); }
        else if (e.kind === "event" && e.pillar === "people") ticks.push({ date: e.date, lane: "people" });
      });
      (raw.activities || []).forEach(function (a) { if (a.date && !a.archived_at) ticks.push({ date: day10(a.date), lane: "health.training" }); });
      (raw.notes || []).forEach(function (n) { if (n.date) ticks.push({ date: day10(n.date), lane: "spirit" }); });
      (raw.checkins || []).forEach(function (c) { if (c.date) ticks.push({ date: day10(c.date), lane: "spirit" }); });
      (raw.tx || []).forEach(function (t) {   // counts only, never amounts; a big payment also marks Loans and big payments
        if (!t.date || t.internal || t.kind === "internal") return;
        ticks.push({ date: day10(t.date), lane: "money" });
        if (Math.abs(+t.amount) >= 1500) ticks.push({ date: day10(t.date), lane: "money.loans" });
      });
      // People: close friends (Friend, inner or close band) and family, from contacts and moments; others on the main line
      var who = {}; (raw.peopleKinds || []).forEach(function (p) { who[p.id] = p.relationship === "Family" ? "people.family" : p.relationship === "Friend" ? "people.friends" : /^(partner|girlfriend|boyfriend|wife|husband|spouse|fianc)/i.test(p.relationship || "") ? "people.main" : "people"; });   // V2.9.2: Family, Friends, Relationships
      (raw.contacts || []).forEach(function (c) { ticks.push({ date: c.date, lane: (c.person && who[c.person]) || "people" }); });
      (raw.moments || []).forEach(function (m) { if (m.archived_at || m.kind === "change" || !m.person_id) return; var l = who[m.person_id]; if (l && l !== "people") ticks.push({ date: day10(m.date), lane: l }); });
      // V2.7: a trip shared with someone is a small marker on that person's line of the People row (friends, family, else the main line)
      (raw.milestones || []).forEach(function (m) { if (m.archived_at || MS_LINE(m) !== "places.trips" || !onMs[m.id]) return; var d0 = T.milestoneDate(m); if (!d0) return;
        onMs[m.id].forEach(function (x) { var l = who[x.id] && who[x.id] !== "people" ? who[x.id] : "people.main"; ms.push({ id: "tp:" + m.id + ":" + x.id, title: String(m.title).split(",")[0] + " with " + x.name, date: d0, precision: "day", kind: "personal", line: l, importance: "small", sub: "trip together", together: true }); }); });
      // Places › Daily trips: one tick per distinct spot with a stay that day (zoomed out it bundles per month)
      var daily = [];
      if (raw.location && window.PPPlaces) {
        var PL = window.PPPlaces, seenP = {}, addP = function (t, lat, lng) { var dd = PL.date(t), k = dd + "|" + PL.key(lat, lng); if (seenP[k]) return; seenP[k] = 1; ticks.push({ date: dd, lane: "places.daily" }); };
        (raw.location.visits || []).forEach(function (v) { addP(v.start_time, v.lat, v.lng); });
        PL.group(raw.location.pings || []).stays.forEach(function (st) { addP(st.start, st.lat, st.lng); });
        (raw.location.trips || []).forEach(function (t) { if (t.archived_at) return; daily.push({ s: PL.ms(t.start_time), e: PL.ms(t.end_time), mode: PL.mode(t.mode).k, label: PL.mode(t.mode).label, date: PL.date(t.start_time) }); });
      }
      var projects = (raw.projects || []).filter(function (p) { return !p.archived_at; }).map(function (p) {
        var start = day10(p.start_date) || day10(p.created_at); if (!start) return null;
        var end = day10(p.end_date) || (p.done ? day10(p.done_at) || day10(p.due) || day10(p.updated_at) : null);
        return { id: p.id, title: p.title, start: start, end: end && end > start ? end : null, pillar: T.pillarOfProject(p, ix) || "work", line: T.projectLine(p, ix) };   // V2.9.2: Work projects or Personal projects
      }).filter(Boolean);
      var health = (raw.status || []).filter(function (h) { return h.status === "sick" || h.status === "injured"; }).map(function (h) { return { start: day10(h.start_date), end: day10(h.end_date), title: h.status === "sick" ? "Sick" : "Injured" }; });
      // Money › Loans: each loan as a period (from its start to its end or payoff)
      var loans = (raw.loans || []).filter(function (l) { return l.start_date; }).map(function (l, i) { return { id: "loan:" + i, title: l.lender || "Loan", start: day10(l.start_date), end: day10(l.end_date) || null, line: "money.loans" }; });
      // quiet bands: a value 0–1 per week (sleep and stress, mood) or per balance date (net worth); drawn without numbers
      var weekly = function (pts) { var b = {}; pts.forEach(function (p) { var d = new Date(p[0] + "T12:00:00Z"), k = T.monday(p[0]); (b[k] = b[k] || []).push(p[1]); }); return Object.keys(b).sort().map(function (k) { var a = b[k]; return [k, a.reduce(function (x, y) { return x + y; }, 0) / a.length]; }); };
      var sl = []; (raw.health || []).forEach(function (h) { var v = [], sc = h.sleep_score, st = h.stress_avg; if (sc != null) v.push(+sc / 100); if (st != null) v.push(1 - +st / 100); if (v.length) sl.push([day10(h.date), v.reduce(function (x, y) { return x + y; }, 0) / v.length]); });
      var md = []; (raw.moods || []).forEach(function (m) { if (m.amplitude != null) md.push([day10(m.date), (+m.amplitude + 2) / 4]); }); (raw.checkins || []).forEach(function (c) { if (c.mood != null) md.push([day10(c.date), (+c.mood - 1) / 4]); else if (c.energy != null) md.push([day10(c.date), (+c.energy - 1) / 4]); });
      var nw = (raw.networth || []).filter(function (r) { return r.as_of && r.net_worth != null; }).map(function (r) { return [day10(r.as_of), +r.net_worth]; }).sort(function (a, b) { return a[0] < b[0] ? -1 : 1; });
      if (nw.length) { var lo = Math.min.apply(null, nw.map(function (x) { return x[1]; })), hi = Math.max.apply(null, nw.map(function (x) { return x[1]; })); nw = nw.map(function (x) { return [x[0], hi > lo ? (x[1] - lo) / (hi - lo) : 0.5]; }); }
      var bands = [];
      if (sl.length) bands.push(Object.assign({ lane: "health.sleep", label: "sleep and stress" }, T.metricLine(sl, { maxGap: 2, window: 7 })));   // V2.9.2 add-on: daily, gaps of 1-2 days bridged, ends on the last data day (was weekly, keyed by Monday)
      // V2.7: mood is no longer a band: it is the Spirit main curve (spiritCurve below)
      if (nw.length) bands.push(Object.assign({ lane: "money.networth", label: "net worth (shape only)" }, T.metricLine(nw, { maxGap: Infinity, window: 1 })));   // balance dates are sparse snapshots: never broken
      return { adminTasks: T.adminTasks(raw, M.birth, M.end || today), rowTints: (raw.settings && raw.settings.life_row_tints) || {}, laneColours: (raw.settings && raw.settings.life_lane_colours) || {}, today: today, birth: M.birth, end: M.end, chapters: chapters.concat(loans.map(function (l) { return Object.assign({ kind: "money", pillar: "money", start_precision: "day", end_precision: "day" }, l); })), milestones: ms, ticks: ticks.filter(function (t) { return t.date && t.date >= M.birth; }), projects: projects, health: health, bands: bands, daily: daily, spirit: spiritCurve(M) };
    }
    /* V2.7: the Spirit row's main curve, from the shared PPSpirit.curve (the Spirit page and get_spirit_stat use the same):
       daily mood where logged, otherwise the high and low moments with their stretches. One value per day. */
    function spiritCurve(M) {
      var SP = window.PPSpirit, raw = S.raw; if (!SP || !SP.curve) return null;
      var moods = SP.moods({ moods: raw.moods, checkins: raw.checkins, summaries: raw.summaries, journal: raw.notes, health: raw.health });
      var mo = SP.moments(raw.milestones, raw.chapters), starts = mo.map(function (m) { return m.start; }).concat(Object.keys(moods)).sort();
      if (!starts.length) return null;
      var from = T.add(starts[0] < M.birth ? M.birth : starts[0], -40), cv = SP.curve({ moods: moods, moments: mo, from: from, to: M.today, today: M.today });
      var md = Object.keys(moods).sort()[0] || null, days = {};
      // the raw day on hover: its mood in words and where it came from (no numbers)
      Object.keys(moods).forEach(function (d) { var m = moods[d]; if (m && m.amplitude != null) days[d] = (SP.AMP_LONG[String(m.amplitude)] || "") + (m.emotion ? ", " + m.emotion : "") + " (" + (m.source === "you" || m.source === "check-in" ? "your word" : m.source === "sleep and stress" ? "from sleep and stress" : "from conversation") + ")"; });
      return { from: from, vals: cv.map(function (x) { return x.value; }), moodFrom: md, days: days };
    }

    /* ---------- header ---------- */
    /* V2.9.3: the Time score bar (shared/scorebar.js) sits right under this header, outside #head so a refresh keeps it */
    function header(M) {
      var st = M.stat, date = dt(M.today).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
      var note = !M.s.workSet ? '<p class="tm-assume"><span><b>Free hours are assumed</b><span class="tm-more">: your work hours are not set, so work is not counted yet.</span></span> <button type="button" class="pp-btn br sm" data-act="myweek">Set <span class="tm-more">your </span>work hours</button></p>'
        : '<p class="tm-sub2">Work ' + esc(daysText(M.s.workDays) + " " + T.hhmm(M.s.workStart) + "–" + T.hhmm(M.s.workEnd)) + " · sleep " + esc(T.hhmm(M.win.start) + "–" + T.hhmm(M.win.end)) + (M.win.source === "garmin" ? " (from Garmin)" : M.win.source === "default" ? " (assumed)" : " (set by you" + (M.garmin ? "; Garmin " + T.hhmm(M.garmin.start) + "–" + T.hhmm(M.garmin.end) : "") + ")") + ' <button type="button" class="pp-btn quiet sm" data-act="myweek">My week</button></p>';
      return '<header class="tm-top"><div><h1 class="tm-t" tabindex="-1">Time and Place <span class="tm-date">' + esc(date) + '</span></h1><p class="tm-stat"><b>' + hNum(st.free_hours_left) + " h</b> free left this week" + (M.s.workSet ? "" : " <em>assumed</em>") + " · " + hNum(st.planned_hours_left) + " h of it planned</p></div>" + note + "</header>" +
        (S.myweek ? myWeekForm(M) : "");
    }
    function myWeekForm(M) {
      var s = M.s, raw = S.raw.settings || {};
      return '<form class="pp-frame tm-myweek" data-form="myweek"><span class="pp-frame-l">My week</span><p class="quiet">Work hours count as work, and come out of free hours, only once you save them here (or tell Claude: “I work Monday to Friday, 9 to 5:30”). Nothing is assumed before that.</p>' +
        '<fieldset class="tm-days"><legend>Work days</legend>' + DAYS.map(function (d, i) { return '<label><input type="checkbox" name="wd" value="' + (i + 1) + '"' + (s.workSet ? (s.workDays.indexOf(i + 1) >= 0 ? " checked" : "") : (i < 5 ? " checked" : "")) + "><span>" + d + "</span></label>"; }).join("") + "</fieldset>" +
        '<div class="tm-row"><label>Work starts<input class="pp-input" type="time" name="work_start" value="' + (s.workSet ? T.hhmm(s.workStart) : "") + '" required></label><label>Work ends<input class="pp-input" type="time" name="work_end" value="' + (s.workSet ? T.hhmm(s.workEnd) : "") + '" required></label>' +
        '<label>Asleep from<input class="pp-input" type="time" name="sleep_start" value="' + T.hhmm(M.win.start) + '" required></label><label>until<input class="pp-input" type="time" name="sleep_end" value="' + T.hhmm(M.win.end) + '" required></label>' +
        '<label>Work counts from <small>(optional)</small><input class="pp-input" type="date" name="work_since" value="' + esc(day10(raw.work_since) || "") + '"></label></div>' +
        '<p class="quiet">“Work counts from” is where past work hours begin; left empty, they begin at the start of your current work chapter.</p>' +
        '<div class="tm-acts"><button class="pp-btn br primary">Save my week</button><button type="button" class="pp-btn br" data-act="myweek">Close</button>' + (S.msg ? '<span class="tm-msg' + (S.msgBad ? " pp-bad" : "") + '" role="status">' + esc(S.msg) + "</span>" : "") + "</div></form>";
    }
    function rail(M) {
      return '<nav class="tm-rail" role="tablist" aria-label="Time and Place">' + TABS.map(function (t) {
        var sub = t[0] === "places" ? "where you've been" : t[0] === "past" ? "since " + M.birth.slice(0, 4) : t[0] === "present" ? dt(M.today).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }) : "to " + M.end.slice(0, 4);
        return '<button role="tab" id="tab-' + t[0] + '" data-tab="' + t[0] + '" aria-selected="' + (S.tab === t[0]) + '" tabindex="' + (S.tab === t[0] ? 0 : -1) + '" class="tm-rt' + (S.tab === t[0] ? " on" : "") + '"><i></i><b>' + t[1] + "</b><span>" + esc(sub) + "</span></button>";
      }).join('<span class="tm-rl" aria-hidden="true"></span>') + "</nav>";
    }
    function zooms() { return '<div class="tm-zooms" role="tablist" aria-label="Zoom">' + ZOOMS.map(function (z) { return '<button type="button" role="tab" class="pp-tab" data-zoom="' + z[0] + '" aria-selected="' + (S.zoom === z[0]) + '" tabindex="' + (S.zoom === z[0] ? 0 : -1) + '">' + z[1] + "</button>"; }).join("") + "</div>"; }

    /* ---------- Past › Life ---------- */
    function lifeTools(M, future) {
      return '<div class="tm-tools"><div class="tm-tg" role="group" aria-label="Move and zoom"><button type="button" class="pp-btn icon" data-m="out" aria-label="Zoom out">−</button><button type="button" class="pp-btn icon" data-m="in" aria-label="Zoom in">+</button><button type="button" class="pp-btn br sm" data-m="whole">' + (future ? "All ahead" : "Whole life") + '</button><button type="button" class="pp-btn br sm" data-m="today">Today</button></div>' +
        '<div class="tm-tg"><span class="tm-scale">' + (S.scale === "even" ? "Even scale" : "<b>Compressed scale</b>: busy years get more width") + '</span><button type="button" class="pp-btn br sm" data-m="scale" aria-pressed="' + (S.scale === "even") + '">Even scale</button>' +
        (!future && M.proposed.length ? '<button type="button" class="pp-btn br sm tm-prop" data-act="proposed" aria-expanded="' + (S.panel && S.panel.type === "proposed") + '">' + M.proposed.length + " proposed</button>" : "") + "</div></div>";
    }
    function lifeLegend() {
      return '<p class="pp-legend tm-legend"><span><i class="lg st3"></i>turning point</span><span><i class="lg st2"></i>milestone</span><span><i class="lg st1"></i>small</span><span><i class="lg dash"></i>proposed</span><span><i class="lg tick"></i>activity per month</span><span><i class="lg hi"></i><i class="lg lo"></i>' + esc((window.PPSpirit && window.PPSpirit.CURVE_LEGEND) || "Spirit: daily mood where logged, otherwise your high and low moments.") + '</span><span><i class="lg bar"></i>a stretch: from its first to its last day</span><span><i class="lg exp"></i>experience</span><span class="tm-keys">drag · scroll to zoom · ← → + −</span></p>';
    }
    function past(M) {
      var h = zooms();
      if (S.zoom === "life") h = '<div class="tm-lifebar">' + h + lifeTools(M) + '</div><div class="tm-bleed"><div id="metro" class="tm-metro"></div></div>' + lifeLegend() + '<div id="panel" aria-live="polite">' + panel(M) + "</div>";
      else if (S.zoom === "year") h += yearPage(M);
      else h += weekPage(M);
      return h;
    }
    function chapterById(id) { return (S.raw.chapters || []).filter(function (c) { return c.id === id; })[0]; }
    var VOICE = '<p class="tm-voice">To change this, tell Claude, for example “this chapter started in March, not April”, or “confirm it as it is”. The map updates by itself.</p>';
    function panel(M) {
      var p = S.panel; if (!p) return "";
      if (p.type === "proposed") return '<section class="pp-frame tm-panel"><span class="pp-frame-l">Proposed · ' + M.proposed.length + '</span><button type="button" class="pp-btn icon sm tm-x" data-act="close" aria-label="Close">×</button><p class="quiet">Taken from your own milestone notes and not confirmed yet. They show with a dashed outline on the map.</p><ul class="tm-plist">' +
        M.proposed.map(function (x) { return "<li><span>" + esc(x.type) + "</span><b>" + esc(x.title) + "</b><time>" + esc(x.when) + "</time></li>"; }).join("") + "</ul>" + '<p class="tm-voice">To confirm or change them, tell Claude: “confirm all proposed chapters”, or “my first degree started in October, not September”.</p></section>';
      if (p.type === "station") {
        var s = p.s, m = (S.raw.milestones || []).filter(function (x) { return x.id === s.id; })[0];
        return '<section class="pp-frame tm-panel"><span class="pp-frame-l">' + esc(s.sub2 || s.kind || "Station") + '</span><button type="button" class="pp-btn icon sm tm-x" data-act="close" aria-label="Close">×</button><h2 class="tm-h2" tabindex="-1">' + esc(s.title) + '</h2><p class="tm-sub">' + esc(T.sayDate(s.date, s.precision)) + (s.proposed ? ' · <span class="tm-tag">proposed</span>' : "") + "</p>" +
          (s.people && s.people.length ? '<p class="tm-sub"><b>With</b> ' + esc(s.people.join(", ")) + "</p>" : "") + (s.until || s.ongoing ? '<p class="tm-sub">' + esc(T.sayDate(s.date, s.precision) + " – " + (s.ongoing ? "still going" : T.sayDate(s.until, s.untilPrecision || "day"))) + "</p>" : "") + (m && m.note ? '<p class="tm-sum">' + esc(m.note) + "</p>" : "") + '<div class="tm-acts"><button type="button" class="pp-btn br" data-open-day="' + esc(s.date) + '">Open ' + esc(dm(s.date)) + "</button></div>" + (m ? VOICE : "") + "</section>";
      }
      var c = chapterById(p.id), raw = S.raw; if (!c) return "";
      var a = day10(c.start_date), b = c.end_date ? day10(c.end_date) : M.today, yA = +a.slice(0, 4), yB = +b.slice(0, 4);
      var all = (raw.chapters || []).filter(function (x) { return !x.archived_at && x.id !== c.id && day10(x.start_date) <= b && (day10(x.end_date) || M.today) >= a; });
      var lived = all.filter(function (x) { return x.kind === "place"; }), did = all.filter(function (x) { return x.kind !== "place"; });
      var ms = (raw.milestones || []).filter(function (x) { var d = T.milestoneDate(x); return !x.archived_at && d && (x.chapter_id === c.id || (d >= a && d <= b)); }).sort(function (x, y) { return T.milestoneDate(x) < T.milestoneDate(y) ? -1 : 1; });
      var people = (raw.people || []).filter(function (x) { return x.year_met && x.year_met >= yA && x.year_met <= yB; }).sort(function (x, y) { return x.year_met - y.year_met; });
      var links = Array.isArray(c.links) ? c.links : [], titles = raw.linkTitles || {};
      var notes = links.filter(function (l) { return l.kind === "note"; }).map(function (l) { return { id: l.id, title: titles[l.id] || "Linked note", linked: true }; });
      (raw.notes || []).forEach(function (n) { if (n.date >= a && n.date <= b && !notes.some(function (x) { return x.id === n.id; }) && !/^Milestone:/.test(n.title || "")) notes.push({ id: n.id, title: n.title || "Note", date: n.date }); });
      var docs = links.filter(function (l) { return l.kind === "doc"; }).map(function (l) { return { id: l.id, title: titles[l.id] || "Linked document" }; });
      var list = function (items, empty) { return items.length ? "<ul>" + items.join("") + "</ul>" : '<p class="none">' + empty + "</p>"; };
      var row = function (x) { return '<li><button type="button" data-chapter="' + esc(x.id) + '"><b>' + esc(x.title) + "</b><span>" + esc(span(x)) + "</span></button></li>"; };
      return '<section class="pp-frame tm-panel tm-chapter' + (c.source === "proposed" ? " prop" : "") + '"><span class="pp-frame-l">' + esc(KIND_LABEL[c.kind] || "Chapter") + (c.source === "proposed" ? " · proposed" : "") + '</span><button type="button" class="pp-btn icon sm tm-x" data-act="close" aria-label="Close">×</button>' +
        '<h2 class="tm-h2" tabindex="-1">' + esc(c.title) + '</h2><p class="tm-sub">' + esc(span(c)) + (c.place ? " · " + esc(c.place) : "") + "</p>" + (c.summary ? '<p class="tm-sum">' + esc(c.summary) + "</p>" : "") +
        '<div class="tm-cols"><div><p class="lab">' + (c.kind === "place" ? "What I did" : "Where I lived") + "</p>" + list((c.kind === "place" ? did : lived).map(row), "Nothing on the timeline overlaps this time yet.") + (c.kind !== "place" && did.length ? '<p class="lab">At the same time</p>' + list(did.map(row), "") : "") + "</div>" +
        '<div><p class="lab">Milestones</p>' + list(ms.map(function (x) { var d = T.milestoneDate(x); return '<li><button type="button" data-open-day="' + d + '"><b>' + esc(x.title) + "</b><span>" + esc(T.sayDate(d, T.milestonePrecision(x))) + (x.source === "proposed" ? " · proposed" : "") + "</span></button></li>"; }), "None in this time yet.") + "</div>" +
        '<div><p class="lab">People</p>' + (people.length ? '<p class="tm-people">' + people.slice(0, 40).map(function (x) { return '<button type="button" class="pp-chip" data-person="' + esc(x.id) + '" title="met ' + x.year_met + '">' + esc(x.name) + "</button>"; }).join("") + (people.length > 40 ? '<span class="quiet">+' + (people.length - 40) + " more</span>" : "") + '</p><p class="quiet">People whose “year met” falls in these years.</p>' : '<p class="none">Nobody has a “year met” in these years.</p>') + "</div>" +
        '<div><p class="lab">Notes and documents</p>' + list(docs.map(function (x) { return '<li><button type="button" data-doc="' + esc(x.id) + '"><b>' + esc(x.title) + "</b><span>document</span></button></li>"; }).concat(notes.slice(0, 8).map(function (n) { return '<li><button type="button" data-note="' + esc(n.id) + '"><b>' + esc(n.title) + "</b><span>" + (n.linked ? "linked note" : "note · " + dmy(n.date)) + "</span></button></li>"; })), "Nothing linked yet.") + (notes.length > 8 ? '<p class="quiet">+' + (notes.length - 8) + " more notes from this time</p>" : "") + "</div></div>" + VOICE + "</section>";
    }

    /* ---------- Past › Year ---------- */
    function yearPage(M) {
      var y = S.year || +M.today.slice(0, 4), first = +M.birth.slice(0, 4);
      return '<div class="tm-yhead"><div class="tm-ysw" role="group" aria-label="Year"><button type="button" class="pp-btn icon" data-year="-1" aria-label="Previous year"' + (y <= first ? " disabled" : "") + '>‹</button><b class="tm-yr">' + y + '</b><button type="button" class="pp-btn icon" data-year="1" aria-label="Next year"' + (y >= +M.today.slice(0, 4) ? " disabled" : "") + ">›</button></div>" +
        '<div class="tm-layers" role="group" aria-label="Layer">' + LAYERS.map(function (l) { return '<button type="button" class="pp-btn sm' + (l[0] !== "all" ? " tm-ly" : "") + '" data-layer="' + l[0] + '" aria-pressed="' + (S.layer === l[0]) + '" style="' + pv(l[0] === "all" ? "time" : l[0]) + '">' + (l[0] !== "all" ? '<i class="tm-sw"></i>' : "") + l[1] + "</button>"; }).join("") +
        '<span class="tm-sep" aria-hidden="true"></span>' + VIEWS.map(function (l) { return '<button type="button" class="pp-btn sm" data-layer="' + l[0] + '" aria-pressed="' + (S.layer === l[0]) + '">' + l[1] + "</button>"; }).join("") + "</div></div>" +
        '<div id="matrix" class="tm-matrix"></div>' + yearLegend() + '<div class="tm-below">' + spentCard(M) + "</div>";
    }
    function yearLegend() {
      if (S.layer === "places") return '<p class="pp-legend tm-legend"><span><i class="lg sq faded" style="--c:var(--p-time)"></i>home all day</span><span><i class="lg sq" style="--c:var(--p-time)"></i>around Berlin</span><span><i class="lg sq" style="--c:var(--p-people)"></i>travelling (more than 50 km from Home)</span><span><i class="lg hatch"></i>no location data (before March 2025, or a gap)</span><span class="tm-keys">hover or focus a day for where you were</span></p>';
      if (S.layer === "all") return '<p class="pp-legend tm-legend">' + T.PILLARS.filter(function (p) { return p !== "skills"; }).map(function (p) { return '<span><i class="lg sq" style="' + pv(p) + '"></i>' + T.pillarName(p) + "</span>"; }).join("") + '<span><i class="lg plain"></i>nothing recorded</span><span class="tm-keys">strip width = share of the day’s hours · lighter = fewer hours · hover for the numbers</span></p>';
      var nm = S.layer === "mood" ? "Mood" : S.layer === "energy" ? "Energy" : T.pillarName(S.layer), col = S.layer === "mood" ? "spirit" : S.layer === "energy" ? "health" : S.layer;
      return '<p class="pp-legend tm-legend">' + (S.layer === "money" ? '<span><i class="lg sq" style="--c:var(--p-money)"></i>more received</span><span><i class="lg sq" style="--c:color-mix(in srgb,var(--p-bad) 50%,var(--p-money))"></i>both</span><span><i class="lg sq" style="--c:var(--p-bad)"></i>more spent</span><span><i class="lg sq faded" style="--c:var(--p-money)"></i>little moved</span>'
        : '<span><i class="lg sq" style="' + pv(col) + '"></i>strong ' + esc(nm.toLowerCase()) + ' day</span><span><i class="lg sq faded" style="' + pv(col) + '"></i>quiet</span><span><i class="lg sq bad"></i>bad day</span>') + '<span><i class="lg hatch"></i>no data</span><span class="tm-keys">hover or focus a day for its numbers · how the score is worked out: Decisions</span></p>';
    }
    function spentCard(M) {
      var Wk = T.weeksByArea(S.raw, 12), max = Math.max.apply(null, Wk.weeks.map(function (w) { return w.total; }).concat([120]));
      var bars = Wk.weeks.map(function (w, i) {
        var pil = w.pil || {}, keys = T.PILLARS.concat(["none"]).filter(function (k) { return pil[k]; });
        var label = "Week of " + dm(w.week) + ": " + h1(w.total) + (keys.length ? " (" + keys.map(function (k) { return T.pillarName(k) + " " + h1(pil[k]); }).join(", ") + ")" : "");
        return '<button type="button" class="tm-wk' + (i === Wk.weeks.length - 1 ? " cur" : "") + '" data-week="' + w.week + '" title="' + esc(label) + '" aria-label="' + esc(label + ". Open the week") + '"><span class="col">' + (keys.map(function (k) { return '<i style="height:' + Math.max(2, Math.round(pil[k] / max * 120)) + "px;" + pv(k) + '"></i>'; }).join("") || '<i class="zero"></i>') + '</span><span class="x">' + (i % 2 === (Wk.weeks.length - 1) % 2 ? dm(w.week) : "") + "</span></button>";
      }).join("");
      return '<section class="pp-frame tm-spent"><span class="pp-frame-l">Where the hours went · last 12 weeks</span><p class="quiet">Hours per pillar per week: the work block' + (M.s.workSet ? "" : " (not counted until your work hours are set)") + ", done tasks, events, ticked habits and workouts.</p><div class=\"tm-weeks\">" + bars + "</div></section>";
    }

    /* ---------- Past › Week ---------- */
    function weekPage(M) { return '<div id="week" class="tm-week"></div><div class="tm-below tm-two">' + streakCard(M) + topCard(M) + "</div>"; }
    function weekData(M) {
      var raw = S.raw, mon = T.add(T.monday(M.today), S.weekOff * 7), w = S.weekOff === 0 ? M.week : T.week(raw, mon), ix = M.ix, titleOf = {};
      (raw.projects || []).forEach(function (p) { titleOf[p.id] = p.title; }); (raw.goals || []).forEach(function (g) { titleOf[g.id] = g.title; });
      var habGoal = {}; (raw.habits || []).forEach(function (h) { if (h.goal_id) habGoal[h.id] = titleOf[h.goal_id]; });
      var dates = []; for (var i = 0; i < 7; i++) dates.push(T.add(mon, i));
      var cards = w.entries.filter(function (e) { return !e.inBlock || true; }).map(function (e) {
        return { date: e.date, time: e.time, min: e.min, title: e.title, kind: e.kind, pillar: e.pillar, done: !e.planned, def: e.def, assumed: e.dated === "task_date", parent: e.parent ? titleOf[e.parent] : e.kind === "habit" ? habGoal[e.id] : null };
      }).sort(function (a, b) { return (a.time == null ? 2000 : a.time) - (b.time == null ? 2000 : b.time) || a.title.localeCompare(b.title); });
      var sum = function (f) { return w.entries.filter(f).reduce(function (a, e) { return a + e.min; }, 0); };
      var past = function (e) { return !e.planned && !e.inBlock; };
      var workMin = sum(function (e) { return past(e) && e.pillar === "work"; }), workTarget = M.s.workSet ? (M.s.workEnd - M.s.workStart) * M.s.workDays.length : null;
      var sessions = w.entries.filter(function (e) { return e.kind === "workout" && !e.planned; }).length, contacts = (raw.contacts || []).filter(function (c) { return c.date >= mon && c.date <= dates[6]; }).length + w.entries.filter(function (e) { return e.kind === "event" && e.pillar === "people" && !e.planned; }).length;
      var learn = sum(function (e) { return past(e) && e.pillar === "skills"; });
      var spent = 0, any = false; (raw.tx || []).forEach(function (t) { var d = day10(t.date); if (d >= mon && d <= dates[6] && !t.internal && t.kind !== "internal" && t.kind !== "investment") { any = true; if (+t.amount < 0) spent -= +t.amount; } });
      var weeks = {}; (raw.tx || []).forEach(function (t) { var d = day10(t.date); if (!t.internal && t.kind !== "internal" && t.kind !== "investment" && +t.amount < 0 && d < T.monday(M.today)) { var k = T.monday(d); weeks[k] = (weeks[k] || 0) - +t.amount; } });
      var wk = Object.keys(weeks), avgSpent = wk.length ? wk.reduce(function (a, k) { return a + weeks[k]; }, 0) / wk.length : null;
      var eur = function (v) { return new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(v); };
      var counters = [
        { pillar: "work", label: "Work hours", value: workMin, target: workTarget, display: hNum(T.hours(workMin)), targetText: workTarget ? hNum(T.hours(workTarget)) + " h" : "", title: workTarget ? "Work hours this week against your work block" : "Work hours from tasks only: your work hours are not set" },
        { pillar: "health", label: "Training", value: sessions, target: raw.sessionsMin || 2, display: String(sessions), targetText: String(raw.sessionsMin || 2), title: "Training sessions against your weekly target" },
        { pillar: "people", label: "Contacts", value: contacts, target: 3, display: String(contacts), targetText: "3", title: "Contacts and social events; 3 a week is the ring" },
        { pillar: "money", label: "Spent", value: spent, target: avgSpent || null, display: any ? (S.unblur ? eur(spent) : "••••") : "—", targetText: avgSpent && S.unblur ? eur(avgSpent) : "", title: any ? "Money spent this week against your average week" + (S.unblur ? "" : " (hidden: click to show)") : "No transactions read for this week" },
        { pillar: "skills", label: "Learning", value: learn, target: 180, display: hNum(T.hours(learn)), targetText: "3 h", title: "Learning hours; 3 hours a week is the ring" }
      ];
      return { dates: dates, today: M.today, cards: cards, counters: counters, isThis: S.weekOff === 0, note: M.s.workSet ? null : 'The work block is not drawn: your work hours are not set. <button type="button" class="pp-btn br sm" data-act="myweek">Set your work hours</button>' };
    }
    function streakCard(M) {
      var n = T.streak(S.raw.workouts, S.raw.sessionsMin || 2, M.today, S.raw.paused || []);
      return '<section class="pp-frame tm-small" style="' + pv("health") + '"><span class="pp-frame-l">Training weeks in a row</span><p class="tm-big">' + n + " <small>" + (n === 1 ? "week" : "weeks") + '</small></p><p class="quiet">Weeks with at least ' + (S.raw.sessionsMin || 2) + ' sessions, from Health.</p></section>';
    }
    function topCard(M) {
      var top = T.top(S.raw, M.today.slice(0, 8) + "01", M.today, 6), mon = dt(M.today).toLocaleDateString("en-GB", { month: "long" });
      return '<section class="pp-frame tm-small"><span class="pp-frame-l">Most time in ' + esc(mon) + "</span>" + (top.length ? '<ol class="tm-top6">' + top.map(function (x) { return '<li style="' + pv(x.pillar) + '"><i class="tm-sw"></i><span><b>' + esc(x.title) + "</b><small>" + esc(T.pillarName(x.pillar)) + " · " + (x.kind === "work" ? "work block" : x.kind) + (x.times > 1 ? " · " + x.times + " times" : "") + "</small></span><em>" + h1(x.min) + "</em></li>"; }).join("") + "</ol>" : '<p class="none">Nothing recorded this month yet.</p>') + "</section>";
    }

    /* ---------- Present ---------- */
    function present(M) {
      var raw = S.raw, hd = raw.healthToday || {}, d = M.week.days.filter(function (x) { return x.date === M.today; })[0] || {};
      var sm = hd.sleep_minutes != null ? Math.floor(hd.sleep_minutes / 60) + " h " + ("0" + (hd.sleep_minutes % 60)).slice(-2) : null;
      var energy = hd.body_battery_now != null ? [String(hd.body_battery_now), "Body Battery now"] : hd.training_readiness != null ? [String(hd.training_readiness), "readiness"] : hd.body_battery_high != null ? [String(hd.body_battery_high), "Body Battery, today’s high"] : ["—", "no energy reading today"];
      var spend = raw.spendToday, eur = spend == null ? "—" : new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(spend);
      var tiles = [["health", "Energy", energy[0], energy[1]], ["health", "Sleep", sm || "—", sm ? (hd.sleep_score != null ? "score " + hd.sleep_score : "last night") : "no sleep synced yet"],
        ["time", "Free left today", h1(d.left != null ? d.left : null), (d.assumed ? "assumed · " : "") + (d.plannedLeft ? h1(d.plannedLeft) + " of it planned" : "nothing planned in it")], ["money", "Spent today", eur, spend == null ? "no transactions read for today" : S.unblur ? "today" : "click to show", true]];
      return '<section class="tm-strip" aria-label="Today in numbers">' + tiles.map(function (t) { return '<div class="tm-tile" style="' + pv(t[0]) + '"><span class="lab">' + t[1] + "</span><b" + (t[4] && spend != null && !S.unblur ? ' class="blur" data-blur="1" tabindex="0" role="button" aria-label="Spent today, hidden: show"' : "") + ">" + esc(t[2]) + '</b><span class="quiet">' + esc(t[3]) + "</span></div>"; }).join("") + "</section>" +
        '<div id="todaySlot" class="tm-today"><p class="none" style="padding:24px">Loading today…</p></div>';
    }

    /* ---------- Future ---------- */
    function future(M) {
      var h = lifeTools(M, true) + '<div class="tm-bleed"><div id="metro" class="tm-metro"></div></div><p class="pp-legend tm-legend"><span><i class="lg st2"></i>deadline or event</span><span><i class="lg st3"></i>turning point</span><span class="tm-keys">click a station to zoom to its day · click a day to open it</span></p>';
      h += goalBars(M) + '<div class="tm-below">' + loadCard(M) + "</div>";
      return h;
    }
    function goalBars(M) {
      var G = M.goals, total = G.dated.length + G.undated.length, a = T.ms(M.today), b = T.ms(G.dated.length ? G.dated[G.dated.length - 1].due : T.add(M.today, 365)), span2 = Math.max(1, b - a);
      var x = function (d) { return Math.max(0, Math.min(100, (T.ms(d) - a) / span2 * 100)); };
      var years = []; for (var yy = +M.today.slice(0, 4) + 1; yy <= +String(G.dated.length ? G.dated[G.dated.length - 1].due : M.today).slice(0, 4); yy++) years.push(yy);
      return '<section class="pp-frame tm-goals"><span class="pp-frame-l">Goals · from now to their due date</span>' +
        (G.dated.length ? '<div class="tm-gaxis" aria-hidden="true"><span style="left:0">today</span>' + years.filter(function (y) { return x(y + "-01-01") > 9; }).map(function (y) { return '<span style="left:' + x(y + "-01-01").toFixed(1) + '%">' + y + "</span>"; }).join("") + '</div><ul class="tm-glist">' + G.dated.map(function (g) {
          var w = x(g.due), lab = g.title + ", due " + dmy(g.due) + (g.progress != null ? ", " + g.progress + " % along" : "");
          return '<li style="' + pv(g.pillar) + '"><button type="button" data-goal="' + esc(g.id) + '" aria-label="' + esc(lab) + '"><span class="tm-gt">' + esc(g.title) + "</span>" + '<span class="tm-gtrack"><span class="tm-gbar" style="width:' + Math.max(2, w).toFixed(1) + '%"><i style="width:' + (g.progress != null ? Math.max(0, Math.min(100, g.progress)) : 0) + '%"></i></span></span><span class="tm-gd">' + esc(dmy(g.due)) + (g.progress != null ? " · " + g.progress + " %" : "") + "</span></button></li>";
        }).join("") + "</ul>" : '<p class="none">No goal has a due date yet.</p>') +
        '<p class="lab tm-ul">Undated</p><p class="tm-gentle">' + (G.undated.length ? G.undated.length + " of " + total + " goals have no due date, so they can’t sit on the line yet. Giving one a date turns it into a bar." : "Every goal has a due date.") + "</p>" +
        (G.undated.length ? '<ul class="tm-undated">' + G.undated.map(function (g) { return '<li style="' + pv(g.pillar) + '"><button type="button" class="pp-chip" data-goaldate="' + esc(g.id) + '" aria-label="' + esc(g.title + ": give it a due date") + '" title="Give it a due date"><i class="tm-sw"></i>' + esc(g.title) + (g.progress != null ? " · " + g.progress + " %" : "") + '<span class="tm-adddate" aria-hidden="true"> + date</span></button></li>'; }).join("") + "</ul>" : "") + "</section>";
    }
    function loadCard(M) {
      var L = M.load, max = Math.max.apply(null, L.map(function (w) { return Math.max(w.free, w.planned); }).concat([10])), over = L.filter(function (w) { return w.over; });
      var cols = L.map(function (w, i) {
        var label = (i === 0 ? "This week (what is left)" : "Week of " + dm(w.week)) + ": " + hNum(w.planned) + " h planned, " + hNum(w.free) + " h free" + (w.assumed ? " (assumed: work not counted)" : "") + (w.over ? ". Overloaded by " + hNum(w.planned - w.free) + " h" : "");
        return '<button type="button" class="tm-lw' + (w.over ? " over" : "") + '" data-loadweek="' + w.week + '" title="' + esc(label) + '" aria-label="' + esc(label) + '"><span class="col"><span class="cap" style="height:' + Math.round(w.free / max * 120) + 'px"></span><span class="pl" style="height:' + Math.round(w.planned / max * 120) + 'px"></span></span>' + (w.over ? '<span class="flag">over</span>' : "") + '<span class="x">' + (i % 2 === 0 ? dm(w.week) : "") + "</span></button>";
      }).join("");
      return '<section class="pp-frame tm-load"><span class="pp-frame-l">Load per week · next 12 weeks</span><p class="quiet">Hours already planned (tasks and habits) against the free hours in each week' + (M.s.workSet ? ", after sleep, your work block and booked events." : ". <b>Assumed:</b> your work hours are not set, so work is not taken out of free hours yet.") + '</p><div class="tm-loads">' + cols + '</div><p class="pp-legend"><span><i class="lg cap"></i>free hours</span><span><i class="lg plf"></i>planned</span><span><i class="lg ov"></i>more planned than free</span>' + (over.length ? "<span><b>" + over.length + "</b> " + (over.length === 1 ? "week" : "weeks") + " overloaded</span>" : "") + "</p></section>";
    }

    /* ---------- render ---------- */
    function yearScores(y) {
      if (!scoreCache[y]) { scoreCache[y] = T.dayScores(S.raw, y + "-01-01", y + "-12-31"); scoreCache[y].places = (S.M && S.M.places) || null; }
      return scoreCache[y];
    }
    function teardown() { if (placesH) placesH.destroy(); placesH = null; if (metro) metro.destroy(); metro = null; if (matrix) matrix.destroy(); matrix = null; if (week) week.destroy(); week = null; if (todayHandle && todayHandle.destroy) todayHandle.destroy(); todayHandle = null; }
    function render(keep) {
      tm.dataset.theme = theme;
      if (S.loading && !S.raw) return;
      if (S.err && !S.raw) { tm.innerHTML = '<div class="tm-wrap"><section class="pp-frame"><span class="pp-frame-l">Time could not be read</span><p class="none">' + esc(S.err) + '</p><button type="button" class="pp-btn br" data-act="reload">Try again</button></section></div>'; return; }
      var M = S.M = model();
      if (keep && metro && $("#metro")) { $("#head").innerHTML = header(M); var pn = $("#panel"); if (pn) pn.innerHTML = panel(M); metro.setData(metroData(M, S.tab === "future"), true); return; }
      var focusTab = root.activeElement && root.activeElement.dataset ? (root.activeElement.dataset.tab || root.activeElement.dataset.zoom || null) : null;
      teardown();
      var body = S.tab === "past" ? past(M) : S.tab === "future" ? future(M) : S.tab === "places" ? '<div id="placesView" class="tm-places"></div>' : present(M);
      tm.innerHTML = '<div class="tm-wrap"><div id="head">' + header(M) + "</div>" + '<pp-scorebar pillar="time" class="tm-score"></pp-scorebar>' + rail(M) + '<main id="view" class="tm-page" role="tabpanel" aria-labelledby="tab-' + S.tab + '">' + body + "</main></div>";
      mountParts(M);
      if (focusTab) { var f = root.querySelector('[data-tab="' + focusTab + '"],[data-zoom="' + focusTab + '"]'); if (f) f.focus(); }
    }
    function mountParts(M) {
      if ($("#metro")) {
        metro = window.PPMetro.mount($("#metro"), { mode: S.tab === "future" ? "future" : "past", scale: S.scale,
          // Life fills the screen (no page scroll): what sits under the map (legend, gaps, padding) is kept free; an open panel may scroll
          fit: S.tab === "past" ? function () { var wr = root.querySelector(".tm-wrap"), mt = $("#metro"), pn = $("#panel"); if (!wr || !mt) return 24; var outer = 0; for (var e = host; e && e !== document.body && e !== document.documentElement; e = e.parentElement) { var cs = getComputedStyle(e); outer += (parseFloat(cs.paddingBottom) || 0) + (parseFloat(cs.borderBottomWidth) || 0) + (parseFloat(cs.marginBottom) || 0); }   // the app around the page (its bottom padding)
            return Math.ceil(wr.getBoundingClientRect().bottom - mt.getBoundingClientRect().bottom - (pn ? pn.offsetHeight : 0) + outer) + 2; } : null,
          onChapter: function (id) { S.panel = { type: "chapter", id: id }; showPanel(); },
          onStation: function (s) { S.panel = { type: "station", s: s }; showPanel(); },
          onDay: function (d) { call("onOpenDay", d, { tab: S.tab, zoom: S.zoom, label: S.tab === "future" ? "Back to Future" : "Back to the Life map" }); }, onProject: function () { call("onGo", "work"); },
          preview: previewFor, onOpenMap: function (pv) { S.mapFocus = pv; setTab("places"); } });
        metro.setData(metroData(M, S.tab === "future"));
        var lgd = root.querySelector(".tm-legend"); if (lgd && window.ResizeObserver && S.tab === "past") new ResizeObserver(function () { if (metro) metro.theme(); }).observe(lgd);   // the legend re-wraps (fonts, width): fit the map again
      }
      if ($("#matrix")) { var y = S.year || +M.today.slice(0, 4); matrix = window.PPMatrix.mount($("#matrix"), { year: y, layer: S.layer, today: M.today, fit: function () { var lg = root.querySelector("#matrix + .tm-legend"); return (lg ? lg.offsetHeight : 0) + 34; },
          onDay: function (d) { call("onOpenDay", d, { tab: "past", zoom: "year", year: S.year || +M.today.slice(0, 4), layer: S.layer, label: "Back to the Year grid, " + (S.year || M.today.slice(0, 4)) }); },   /* the Day page shows [← Back] to this year and layer */
          onMonthWrap: function (dir) { S.year = y + dir; if (S.year > +M.today.slice(0, 4) || S.year < +M.birth.slice(0, 4)) { S.year = y; return; } render(); matrix.set({ month: dir > 0 ? 0 : 11 }); } }); matrix.set({ data: yearScores(y) }); }
      if ($("#week")) { week = window.PPWeek.mount($("#week"), { onDay: function (d) { call("onOpenDay", d, { tab: S.tab, zoom: S.zoom, label: "Back to the Week" }); }, onWeek: function (n) { S.weekOff = n === 0 ? 0 : S.weekOff + n / 7; week.set(weekData(S.M)); } }); week.set(weekData(M)); }
      if ($("#placesView") && S.raw.locationPending) $("#placesView").innerHTML = '<p class="none" style="padding:24px">Reading the location history…</p>';
      else if ($("#placesView") && window.PPPlacesView) placesH = window.PPPlacesView.mount($("#placesView"), { location: S.raw.location || {}, today: M.today, theme: theme, birth: M.birth, focus: S.mapFocus || null, chapters: (S.raw.chapters || []).filter(function (c) { return !c.archived_at && c.kind === "place"; }), geocode: o.geocode || null,
        onLife: function (d) { S.mapFocus = null; S.tab = "past"; S.zoom = "life"; render(); call("onTab", "past", "life"); if (metro) metro.focusDate(d, 60); },
        onDay: function (d) { call("onOpenDay", d, { tab: "places", label: "Back to Places" }); }, nameSpots: o.nameSpots || null, onLike: o.onLikePlace ? function (pl) { return o.onLikePlace(pl); } : null });
      S.mapFocus = null;
      if ($("#todaySlot") && o.mountToday) { var slot = $("#todaySlot"); Promise.resolve(o.mountToday(slot)).then(function (h) { todayHandle = h || null; }).catch(function () { slot.innerHTML = '<p class="none" style="padding:24px">Today could not be loaded. It is still in the Command Center.</p>'; }); }
    }
    /* V2.5: what the Life map's hover preview shows: the points of a place (where I lived), a trip or a day. Location
       history starts in March 2025; earlier places fall back to the city itself (looked up by name, once per browser). */
    function previewFor(pv) {
      var P = window.PPPlaces, loc = (S.raw && S.raw.location) || {};
      var inRange = function (from, to, far) { var home = P ? P.home(loc.places || []) : null;
        var pts = (loc.visits || []).filter(function (v) { var d = P.date(v.start_time); return d >= from && d <= (to || "9999") && (!far || !home || P.dist(home.lat, home.lng, +v.lat, +v.lng) > 50000); }).map(function (v) { return [+v.lat, +v.lng]; });
        if (pts.length > 300) { var st = pts.length / 300; pts = pts.filter(function (x, i) { return i % Math.ceil(st) === 0; }); } return pts; };
      if (!P) return Promise.resolve(null);
      if (pv.kind === "daily") return Promise.resolve({ points: inRange(pv.from, pv.to) });
      if (pv.kind === "trip" || pv.kind === "trips") {
        // V2.7: a trip runs from its first to its last day (the milestone's until); a bundle shows all its trips' places
        var list = pv.kind === "trips" ? pv.trips : [{ from: pv.from, to: pv.to || pv.from }], away = null, pts = [];
        list.forEach(function (x) {
          var p2 = inRange(x.from, x.to || x.from, true);
          if (!p2.length) { away = away || P.tripsAway(P.days(loc).days, loc.names || []); var tr = away.filter(function (t) { return t.start === x.from || (x.from >= t.start && x.from <= t.end); })[0]; if (tr) p2 = [[tr.lat, tr.lng]]; }
          pts = pts.concat(p2);
        });
        return Promise.resolve({ points: pts, zoom: 11 });
      }
      // a place I lived: the city (looked up by name), with my own stays there in that period (trips away left out)
      if (pv.kind === "residence") return Promise.resolve(o.geocode ? o.geocode(pv.place || pv.title) : null).then(function (g) {
        var own = inRange(pv.from, pv.to); if (g) own = own.filter(function (q) { return P.dist(g.lat, g.lng, q[0], q[1]) <= 40000; });
        return own.length ? { points: own } : g ? { points: [[g.lat, g.lng]], zoom: 10 } : null; });
      return Promise.resolve(null);
    }
    function showPanel() { var pn = $("#panel"); if (!pn) return; pn.innerHTML = panel(S.M); var h = pn.querySelector(".tm-h2") || pn.querySelector("button"); if (h) h.focus({ preventScroll: true }); if (pn.getBoundingClientRect().top > window.innerHeight - 140) pn.scrollIntoView({ behavior: "smooth", block: "nearest" }); }
    function load(keep) {
      S.loading = true;
      return call("load").then(function (raw) { S.loading = false; S.err = ""; if (!raw) throw new Error("No data came back."); S.raw = raw; scoreCache = {}; render(keep); }).catch(function (e) { S.loading = false; S.err = (e && e.message) || "Check your connection and open the page again."; if (!S.raw) render(); });
    }
    function setTab(t, focus) { if (t === S.tab) return; S.tab = t; S.panel = null; S.msg = ""; if (t === "past" && !S.zoom) S.zoom = "life"; render(); call("onTab", t, S.zoom); if (focus) { var b = $("#tab-" + t); if (b) b.focus(); } }
    function setZoom(z) { if (z === S.zoom) return; S.zoom = z; S.panel = null; render(); call("onTab", "past", z); var b = $('[data-zoom="' + z + '"]'); if (b) b.focus(); }

    root.addEventListener("click", function (e) {
      var t = e.target.closest("button,[data-blur]"); if (!t) return; var d = t.dataset;
      if (d.blur && !S.unblur) { S.unblur = true; t.classList.remove("blur"); e.preventDefault(); return; }
      if (d.tab) return setTab(d.tab);
      if (d.zoom) return setZoom(d.zoom);
      if (d.m && metro) { if (d.m === "in") metro.zoomBy(1.8); else if (d.m === "out") metro.zoomBy(1 / 1.8); else if (d.m === "whole") metro.whole(); else if (d.m === "today") metro.focusDate(S.M.today, S.tab === "future" ? 240 : 400); else if (d.m === "scale") { S.scale = S.scale === "even" ? "compressed" : "even"; try { localStorage.setItem("pp.time.scale", S.scale); } catch (x) { /* ignore */ } metro.scale(S.scale); var tools = root.querySelector(".tm-tools"); if (tools) { tools.outerHTML = lifeTools(S.M, S.tab === "future"); var sb = root.querySelector('[data-m="scale"]'); if (sb) sb.focus(); } } return; }
      if (d.layer && matrix) { S.layer = d.layer; matrix.set({ layer: d.layer }); [].forEach.call(root.querySelectorAll("[data-layer]"), function (b) { b.setAttribute("aria-pressed", String(b.dataset.layer === S.layer)); }); var lg = root.querySelector("#matrix + .tm-legend"); if (lg) lg.outerHTML = yearLegend(); return; }
      if (d.year) { var y = (S.year || +S.M.today.slice(0, 4)) + +d.year; S.year = y; render(); var yb = $('[data-year="' + d.year + '"]'); if (yb && !yb.disabled) yb.focus(); return; }
      if (d.chapter) { S.panel = { type: "chapter", id: d.chapter }; showPanel(); var c = chapterById(d.chapter); if (metro && c) metro.range(day10(c.start_date), day10(c.end_date) || S.M.today); return; }
      if (d.openDay) return void call("onOpenDay", d.openDay, { tab: S.tab, zoom: S.zoom, label: S.tab === "present" ? "Back to Present" : S.tab === "future" ? "Back to Future" : "Back to Time" });
      if (d.week || d.loadweek) { if (S.tab === "past") { call("onOpenPlanner", d.week || d.loadweek); } else if (metro) metro.focusDate(T.add(d.loadweek, 3), 21); return; }
      if (d.person) return void call("onOpenPerson", d.person);
      if (d.note) return void call("onOpenNote", d.note);
      if (d.doc) return void call("onOpenDoc", d.doc);
      if (d.goal) return void call("onOpenGoal", d.goal);
      if (d.goaldate) return void call(o.onOpenGoalDate ? "onOpenGoalDate" : "onOpenGoal", d.goaldate);   // an undated goal: open it at its date field
      if (d.go) return void call("onGo", d.go);
      var a = d.act;
      if (a === "myweek") { S.myweek = !S.myweek; S.msg = ""; $("#head").innerHTML = header(S.M); if (S.myweek) { var fi = $('[data-form="myweek"] input[name="work_start"]'); if (fi) { fi.focus(); fi.scrollIntoView({ block: "nearest" }); } } else { var mb = $('[data-act="myweek"]'); if (mb) mb.focus(); } }
      else if (a === "proposed") { S.panel = S.panel && S.panel.type === "proposed" ? null : { type: "proposed" }; showPanel(); var pb = $('[data-act="proposed"]'); if (pb) pb.setAttribute("aria-expanded", String(!!S.panel)); }
      else if (a === "close") { S.panel = null; if (metro) metro.select(null); $("#panel").innerHTML = ""; var cv = $(".mt-cv"); if (cv) cv.focus(); }
      else if (a === "reload") load();
    });
    root.addEventListener("keydown", function (e) {
      var t = e.target; if (t.dataset && t.dataset.blur && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); t.click(); return; }
      var tab = t.closest ? t.closest('[role="tab"]') : null; if (!tab) return;
      var group = tab.dataset.tab ? TABS : tab.dataset.zoom ? ZOOMS : null; if (!group) return;
      var cur = tab.dataset.tab || tab.dataset.zoom, i = group.map(function (x) { return x[0]; }).indexOf(cur), n = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? group.length - 1 : -1;
      if (n < 0 || n >= group.length || n === i) return; e.preventDefault();
      if (tab.dataset.tab) setTab(group[n][0], true); else setZoom(group[n][0]);
    });
    root.addEventListener("submit", function (e) {
      var f = e.target.closest("form"); if (!f) return; e.preventDefault();
      if (f.dataset.form === "myweek") {
        var v = {}; [].forEach.call(f.elements, function (el) { if (el.name && el.type !== "checkbox") v[el.name] = el.value.trim(); });
        var days = [].map.call(f.querySelectorAll('input[name="wd"]:checked'), function (x) { return +x.value; });
        if (!v.work_start || !v.work_end || v.work_end <= v.work_start) { S.msg = "Work needs a start and an end after it."; S.msgBad = true; $("#head").innerHTML = header(S.M); return; }
        Promise.resolve(call("onSaveSettings", { work_days: days, work_start: v.work_start, work_end: v.work_end, sleep_start: v.sleep_start, sleep_end: v.sleep_end, work_since: v.work_since || null })).then(function () { S.myweek = false; S.msg = ""; return load(); }).catch(function (x) { S.msg = (x && x.message) || "That could not be saved."; S.msgBad = true; $("#head").innerHTML = header(S.M); });
      }
    });
    /* chapters and milestones change by voice: read again while the page is open, so an edit shows without a reload */
    var poll = setInterval(function () { if (!document.hidden && host.offsetParent !== null && S.raw && !S.loading && !S.myweek) load(true); }, 30000);
    var vis = function () { if (!document.hidden && host.offsetParent !== null && S.raw) load(true); }; document.addEventListener("visibilitychange", vis);

    load();
    return {
      update: function (d) {
        d = d || {}; if (d.theme && d.theme !== theme) { theme = d.theme; tm.dataset.theme = theme; if (metro) setTimeout(function () { metro.theme(); }, 30); }
        if (d.zoom === "week") { call("onOpenPlanner", null); d.zoom = null; }
        var again = false;
        if (d.year && d.year !== S.year) { S.year = d.year; again = true; }
        if (d.layer && d.layer !== S.layer) { S.layer = d.layer; again = true; }
        if (d.zoom && d.zoom !== S.zoom) { S.zoom = d.zoom; again = true; }
        if (again && S.tab === "past" && (!d.tab || d.tab === S.tab) && S.raw) { render(); call("onTab", "past", S.zoom); }
        if (d.myweek && !S.myweek) { S.myweek = true; if (S.raw) $("#head").innerHTML = header(S.M); }
        if (d.tab && d.tab !== S.tab) setTab(d.tab);
        if (d.todayData && todayHandle && todayHandle.update) todayHandle.update(d.todayData); if (d.refresh) load(true);
        // V2.7: the location history arrives after the first draw (so Present and the Life map do not wait for it)
        if (d.location && S.raw) { S.raw.location = d.location; S.raw.locationPending = false; scoreCache = {}; if (S.tab === "places" || (S.tab === "past" && S.zoom === "year")) render(); else if (S.tab === "past" && metro) render(true); }
      },
      show: function (tab) { if (tab) setTab(tab); },
      state: function () { return { tab: S.tab, zoom: S.zoom, layer: S.layer, year: S.year, panel: S.panel && S.panel.type, loading: S.loading, hasRaw: !!S.raw, myweek: S.myweek, metro: metro ? metro.state() : null, matrix: matrix ? matrix.state() : null, week: week ? week.state() : null, places: placesH && placesH.state ? placesH.state() : null }; },
      metro: function () { return metro; }, today: function () { return todayHandle; },
      destroy: function () { clearInterval(poll); document.removeEventListener("visibilitychange", vis); teardown(); }
    };
  };
})();
