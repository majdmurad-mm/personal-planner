/* PPPlan: the Planner pillar's week, in ONE place. The Planner page and the connector (get_week, the voice "week",
   get_planner_stat) both use it, so they always agree. Needs PPTime (_shared/time.js) for dates, durations, habits and
   the "My week" settings. Pure functions: no database, no DOM.

   A week (Monday to Sunday) holds every task, event, habit and workout as a card in its pillar colour, plus one work
   block per work day once the work hours are set. A task card is open, waiting or done; a task that is not done and
   whose date has passed is overdue. Planner tasks without a date wait in the "No date" tray.
   Counters: work hours against the "My week" target, training sessions against the Health goal, social contacts,
   money moved, and admin (Planner) tasks done against planned. */
(function (g) {
  var L = {}, T = function () { return g.PPTime; };
  var day10 = function (s) { return s ? String(s).slice(0, 10) : null; };
  L.PILLAR_NAME = { health: "Health", money: "Money", time: "Time and Place", work: "Work", people: "People", spirit: "Spirit", admin: "Admin", planner: "Admin", skills: "Skills" };
  L.COUNTERS = ["work", "health", "people", "money", "admin"];

  /* "call the landlord 10:00" → { title: "call the landlord", time: "10:00" }. Understands 10:00, 10.30, 10h, 10am, 3pm, "at 10". */
  L.parseAdd = function (text) {
    var s = String(text || "").trim(), time = null;
    var m = /(?:^|\s)(?:at\s+)?(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|h|uhr)?(?=\s|$)/i.exec(s);
    if (m && (m[2] || m[3] || /\bat\s+\d/i.test(m[0]))) {
      var h = +m[1], mi = m[2] ? +m[2] : 0, ap = (m[3] || "").toLowerCase();
      if (ap === "pm" && h < 12) h += 12; if (ap === "am" && h === 12) h = 0;
      if (h <= 23 && mi <= 59) { time = (h < 10 ? "0" : "") + h + ":" + (mi < 10 ? "0" : "") + mi; s = (s.slice(0, m.index) + " " + s.slice(m.index + m[0].length)).replace(/\s+/g, " ").trim(); }
    }
    return { title: s.replace(/\s+(at|um)$/i, "").trim(), time: time };
  };

  /* raw: { today, actions, events, habits, ticks, workouts, goals, projects, settings, healthSettings, contacts, tx } */
  L.week = function (raw, monday) {
    var t = T(), today = raw.today, from = monday, to = t.add(monday, 6), dates = [], S = t.settings(raw.settings), ix = t.index(raw), cards = [], tray = [];
    for (var i = 0; i < 7; i++) dates.push(t.add(monday, i));
    var title = {}; (raw.projects || []).forEach(function (p) { title[p.id] = p.title; }); (raw.goals || []).forEach(function (gl) { title[gl.id] = gl.title; });
    var inWeek = function (d) { return d && d >= from && d <= to; };
    // the work block: one card per work day, once "My week" is set
    var wf = t.workFrom(raw);
    if (S.workSet) dates.forEach(function (d) {
      if (S.workDays.indexOf(t.isoDow(d)) < 0 || (wf && d < wf)) return;
      cards.push({ key: "work:" + d, kind: "work", id: null, date: d, time: S.workStart, min: S.workEnd - S.workStart, def: false, title: "Work · " + t.hhmm(S.workStart).replace(/^0/, "") + "–" + t.hhmm(S.workEnd).replace(/^0/, ""), pillar: "work", parent: null, status: d < today ? "done" : "open", movable: false, block: true });
    });
    (raw.actions || []).forEach(function (a) {
      if (a.archived_at || a.someday) return;
      var pil = t.pillarOfAction(a, ix) || null, du = t.dur(a, a.kind || "task"), parent = a.parent_id ? title[a.parent_id] || null : null, tm = t.mins(a.time_of_day);
      var base = { kind: "task", id: a.id, time: a.all_day ? null : tm, min: du.min, def: du.def, title: a.title, pillar: pil, parent: parent, deadline: a.kind === "deadline" };
      if (a.recurrence) {
        var done = a.recurrence_done || [];
        t.dates(a, from, to).forEach(function (d) { var was = done.indexOf(d) >= 0; cards.push(Object.assign({ key: "task:" + a.id + ":" + d, date: d, status: was ? "done" : "open", overdue: !was && d < today, movable: false, occurrence: d, repeats: true }, base)); });
        return;
      }
      var d = a.done ? (a.done_at ? t.berlinDate(a.done_at) : day10(a.date)) : day10(a.date);
      var status = a.done ? "done" : a.status === "waiting" ? "waiting" : "open";
      if (!d) { if (!a.done && pil === "admin") tray.push(Object.assign({ key: "task:" + a.id, date: null, status: status, overdue: false, movable: true }, base)); return; }
      if (inWeek(d)) cards.push(Object.assign({ key: "task:" + a.id, date: d, status: status, overdue: !a.done && d < today, movable: true }, base));
    });
    (raw.events || []).forEach(function (e) {
      if (e.archived_at) return;
      var du = t.dur(e, "event"), pil = t.pillarOfEvent(e) || null;
      t.dates(e, from, to).forEach(function (d) { cards.push({ key: "event:" + e.id + ":" + d, kind: "event", id: e.id, date: d, time: e.all_day ? null : t.mins(e.time_of_day), min: du.min, def: du.def, title: e.title, pillar: pil, parent: null, status: d < today ? "done" : "open", movable: !e.recurrence, repeats: !!e.recurrence }); });
    });
    var ticks = {}; (raw.ticks || []).forEach(function (x) { if (t.ticked(x.value)) (ticks[x.variable_id] = ticks[x.variable_id] || {})[day10(x.date)] = 1; });
    (raw.habits || []).forEach(function (h) {
      if (h.archived_at) return;
      var pil = t.pillarOfHabit(h, ix) || null, mine = ticks[h.tracker_variable_id] || {}, seen = {};
      var put = function (d, done) { if (seen[d]) return; seen[d] = 1; var o = t.habitOn(h, d); cards.push({ key: "habit:" + h.id + ":" + d, kind: "habit", id: h.id, date: d, time: o.time, min: o.min, def: o.def, title: h.title, pillar: pil, parent: h.goal_id ? title[h.goal_id] || null : null, status: done ? "done" : "open", movable: false, repeats: true }); };
      Object.keys(mine).forEach(function (d) { if (inWeek(d)) put(d, true); });
      t.habitDates(h, from, to).forEach(function (d) { put(d, !!mine[d]); });
    });
    (raw.workouts || []).forEach(function (w) {
      var d = day10(w.date); if (w.archived_at || !inWeek(d)) return;
      cards.push({ key: "workout:" + w.id, kind: "workout", id: w.id, date: d, time: null, min: w.duration_minutes != null ? +w.duration_minutes : 60, def: w.duration_minutes == null, title: w.routine || w.title || "Workout", pillar: "health", parent: null, status: "done", movable: false });
    });
    cards.sort(function (a, b) { return (a.time == null ? 2000 : a.time) - (b.time == null ? 2000 : b.time) || (a.block ? -1 : b.block ? 1 : 0) || String(a.title).localeCompare(String(b.title)); });
    var byDay = {}; dates.forEach(function (d) { byDay[d] = []; }); cards.forEach(function (c) { byDay[c.date].push(c); });
    // overdue from before this week (open, not repeating), any pillar
    var older = (raw.actions || []).filter(function (a) { return !a.archived_at && !a.someday && !a.done && !a.recurrence && day10(a.date) && day10(a.date) < from && day10(a.date) < today; })
      .map(function (a) { return { key: "task:" + a.id, kind: "task", id: a.id, date: day10(a.date), title: a.title, pillar: t.pillarOfAction(a, ix) || null, status: a.status === "waiting" ? "waiting" : "open", overdue: true, movable: true, time: t.mins(a.time_of_day), min: t.dur(a, a.kind || "task").min, parent: a.parent_id ? title[a.parent_id] || null : null }; })
      .sort(function (a, b) { return a.date.localeCompare(b.date); });
    // V2.9.2: Unscheduled = every open Admin task without a date (someday ones too, marked), grouped by project, "no project" last
    var pTitle = {}; (raw.projects || []).forEach(function (p) { pTitle[p.id] = p.title; });
    var groups = {}, unsched = [];
    (raw.actions || []).forEach(function (a) {
      if (a.archived_at || a.done || a.recurrence || day10(a.date) || t.pillarOfAction(a, ix) !== "admin") return;
      var pid = a.parent_type === "project" && pTitle[a.parent_id] ? a.parent_id : null, gk = pid || "";
      if (!groups[gk]) { groups[gk] = { project_id: pid, project: pid ? pTitle[pid] : null, tasks: [] }; unsched.push(groups[gk]); }
      groups[gk].tasks.push({ key: "task:" + a.id, kind: "task", id: a.id, date: null, title: a.title, pillar: "admin", status: a.status === "waiting" ? "waiting" : "open", someday: !!a.someday, movable: true, priority: a.priority || null,
        goal: a.parent_type === "goal" ? title[a.parent_id] || null : null, min: t.dur(a, a.kind || "task").min, time: null, parent: a.parent_id ? title[a.parent_id] || null : null });
    });
    var pr = function (x) { var s2 = String(x || "").toUpperCase(); return s2 === "P0" ? 0 : s2 === "P1" ? 1 : s2 === "P3" ? 3 : 2; };
    unsched.forEach(function (gr) { gr.tasks.sort(function (x, y) { return (x.someday - y.someday) || pr(x.priority) - pr(y.priority) || String(x.title).localeCompare(String(y.title)); }); });
    unsched.sort(function (x, y) { return (!x.project_id) - (!y.project_id) || String(x.project).localeCompare(String(y.project)); });
    return { monday: monday, dates: dates, today: today, cards: cards, byDay: byDay, tray: tray, older: older, unscheduled: unsched, overdue: cards.filter(function (c) { return c.overdue && !c.repeats; }).concat(older), counters: L.counters(raw, monday, cards, S), workSet: S.workSet };
  };

  /* the five counters: { key, pillar, label, value, target, display, fraction } (target null = "set") */
  L.counters = function (raw, monday, cards, S) {
    var t = T(), today = raw.today, to = t.add(monday, 6), last = today < to ? today : to;
    var workMin = cards.filter(function (c) { return c.pillar === "work" && c.date <= last && (c.block || (c.kind === "event") || (c.kind === "task" && c.status === "done" && c.time != null && !(S.workSet && c.time >= S.workStart && c.time < S.workEnd))); }).reduce(function (a, c) { return a + c.min; }, 0);
    var workTarget = S.workSet ? (S.workEnd - S.workStart) * S.workDays.length : null;
    var sessions = cards.filter(function (c) { return c.kind === "workout"; }).length, hs = raw.healthSettings || null, sGoal = hs && hs.sessions_goal != null ? +hs.sessions_goal : null;
    var contacts = (raw.contacts || []).filter(function (c) { return c.date >= monday && c.date <= last; }).length + cards.filter(function (c) { return c.kind === "event" && c.pillar === "people" && c.date <= last; }).length;
    var moved = 0, weeks = {};
    (raw.tx || []).forEach(function (x) { if (x.internal || x.kind === "internal" || x.kind === "investment" || x.archived_at) return; var d = day10(x.date), a = Math.abs(+x.amount || 0); if (d >= monday && d <= to) moved += a; else if (d < monday && d >= t.add(monday, -56)) { var k = t.monday(d); weeks[k] = (weeks[k] || 0) + a; } });
    var wk = Object.keys(weeks), typical = wk.length ? wk.reduce(function (s, k) { return s + weeks[k]; }, 0) / wk.length : null;
    /* V2.9.2: admin tasks done against planned this week, carried-over ones included: planned = every Admin task card of
       the week (done ones sit on the day they were done) plus every open Admin task carried over from before the week */
    var carried = (raw.actions || []).filter(function (a) { return !a.archived_at && !a.someday && !a.done && !a.recurrence && day10(a.date) && day10(a.date) < monday && day10(a.date) < today && t.pillarOfAction(a, t.index(raw)) === "admin"; }).length;
    var admin = cards.filter(function (c) { return c.pillar === "admin" && c.kind === "task"; }), adminDone = admin.filter(function (c) { return c.status === "done"; }).length, adminPlanned = admin.length + carried;
    var h = function (m) { return String(Math.round(m / 6) / 10).replace(".", ","); };
    var eur = function (v) { return Math.round(v).toLocaleString("de-DE") + " €"; };
    var fr = function (v, m) { return m ? Math.max(0, Math.min(1, v / m)) : 0; };
    return [
      { key: "work", pillar: "work", label: "work hours", value: Math.round(workMin / 6) / 10, target: workTarget == null ? null : Math.round(workTarget / 6) / 10, display: h(workMin) + (workTarget == null ? " h" : " / " + h(workTarget) + " h"), fraction: fr(workMin, workTarget), set: workTarget == null },
      { key: "health", pillar: "health", label: "training sessions", value: sessions, target: sGoal, display: sessions + (sGoal == null ? "" : " / " + sGoal), fraction: fr(sessions, sGoal), set: sGoal == null },
      { key: "people", pillar: "people", label: "social contacts", value: contacts, target: null, display: String(contacts), fraction: fr(contacts, 5), set: false },
      { key: "money", pillar: "money", label: "money moved", value: Math.round(moved), target: typical == null ? null : Math.round(typical), display: eur(moved), fraction: fr(moved, typical), set: false, typical: typical },
      { key: "admin", pillar: "admin", label: "admin tasks done", value: adminDone, target: adminPlanned, display: adminDone + " / " + adminPlanned, fraction: fr(adminDone, adminPlanned), set: false, carried_over: carried }
    ];
  };

  /* the Planner stat: admin tasks done this week against planned, plus every overdue Planner task */
  L.stat = function (raw) {
    var t = T(), mon = t.monday(raw.today), w = L.week(raw, mon), lw = L.week(raw, t.add(mon, -7));
    var admin = w.cards.filter(function (c) { return c.pillar === "admin" && c.kind === "task"; });
    var overdue = w.overdue;   // V2.9.2: every overdue task, as on Home and in the week (PPPillars.isOverdue): missed repeats are not counted
    var ac = w.counters.filter(function (c) { return c.key === "admin"; })[0];
    return { done: ac.value, planned: ac.target, carried_over: ac.carried_over, overdue: overdue.length, overdue_items: overdue.map(function (c) { return { id: c.id, title: c.title, date: c.date }; }),
      last_week_done: lw.cards.filter(function (c) { return c.pillar === "admin" && c.kind === "task" && c.status === "done"; }).length, as_of: raw.today };
  };

  /* the voice "week": busiest days, open admin, the oldest overdue thing */
  L.say = function (w) {
    var t = T(), DAYN = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
    var load = w.dates.map(function (d, i) { return { d: d, i: i, min: w.byDay[d].filter(function (c) { return !c.block; }).reduce(function (a, c) { return a + c.min; }, 0), n: w.byDay[d].filter(function (c) { return !c.block; }).length }; });
    var avg = load.reduce(function (a, x) { return a + x.min; }, 0) / 7, busy = load.filter(function (x) { return x.n >= 3 && x.min > avg * 1.3; }).sort(function (a, b) { return b.min - a.min; }).slice(0, 2).sort(function (a, b) { return a.i - b.i; });
    var openAdmin = w.cards.filter(function (c) { return c.pillar === "admin" && c.kind === "task" && c.status !== "done"; }).length + w.tray.length;
    var od = w.overdue.slice().sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); })[0];
    var parts = [];
    parts.push(busy.length ? "Busy " + busy.map(function (x) { return DAYN[x.i]; }).join(" and ") : "An even week");
    parts.push(openAdmin ? openAdmin + " admin task" + (openAdmin > 1 ? "s" : "") + " open" : "no admin tasks open");
    var s = parts.join(", ");
    if (od) s += ", " + (w.overdue.length > 1 ? w.overdue.length + " overdue, the oldest " : "") + "“" + od.title + "” " + (w.overdue.length > 1 ? "since " + t.sayDate(od.date, "day") : "is overdue");
    return s + ".";
  };

  g.PPPlan = L;
  if (typeof module !== "undefined" && module.exports) module.exports = L;
})(typeof globalThis !== "undefined" ? globalThis : this);
