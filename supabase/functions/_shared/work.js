/* Work, computed from the planner's own rows. Shared by the Work page (browser) and the connector (get_work,
   get_project, voice "work"), so both always say the same thing. Pure functions: rows in (as stored), a model out.

   Rules
   - Two sides: google and ardform. What each side is comes from the owner's data (its goals' titles), never from
     this file. A project's side is its own, else its goal's. A task's side comes from its project or goal.
   - The standard project template works for every project; side is simply empty outside Work.
   - Google work: titles, dates and status only. No amounts are ever shown or returned for a Google project.
   - Missing values are null (shown as "—"), never 0. */
(function (g) {
  var W = {};
  W.SIDES = [
    { key: "google", name: "Google" },
    { key: "ardform", name: "ArdForm Geo" }
  ];
  W.sideName = function (k) { var s = W.SIDES.filter(function (x) { return x.key === k; })[0]; return s ? s.name : null; };
  W.STATUS = ["active", "waiting", "paused", "done"];
  W.STATUS_NAME = { active: "Active", waiting: "Waiting", paused: "Paused", done: "Done" };
  /* The info bar fields a project can choose from. money is never offered for a Google project. */
  W.FIELDS = [
    { key: "status", label: "Status and next deadline" }, { key: "client", label: "Client or partner" },
    { key: "hours", label: "Hours spent" }, { key: "money", label: "Earned, invoiced and open" }, { key: "progress", label: "Progress" }
  ];
  W.DEFAULT_FIELDS = ["status", "client", "hours", "progress"];
  W.fieldsFor = function (p) {
    var f = Array.isArray(p.info_fields) && p.info_fields.length ? p.info_fields.slice() : W.DEFAULT_FIELDS.concat(p.side === "ardform" ? ["money"] : []);
    f = f.map(function (k) { return k === "deadline" ? "status" : k; }).filter(function (k, i, a) { return a.indexOf(k) === i && W.FIELDS.some(function (x) { return x.key === k; }); });
    if (p.side === "google") f = f.filter(function (k) { return k !== "money"; });
    return f;
  };
  var day10 = function (v) { return v ? String(v).slice(0, 10) : null; };
  var add = function (d, n) { var x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  var monday = function (d) { var x = new Date(d + "T12:00:00Z"), k = (x.getUTCDay() + 6) % 7; return add(d, -k); };
  var num = function (v) { return v == null || v === "" || isNaN(+v) ? null : +v; };
  W.add = add; W.monday = monday;

  W.index = function (raw) {
    var ix = { goals: {}, projects: {}, stats: {}, links: {}, invoices: {}, milestones: {} };
    (raw.goals || []).forEach(function (r) { ix.goals[r.id] = r; });
    (raw.projects || []).forEach(function (r) { ix.projects[r.id] = r; });
    (raw.stats || []).forEach(function (r) { ix.stats[r.project_id] = r; });
    (raw.links || []).forEach(function (l) { if (l.archived_at || l.from_kind !== "project") return; (ix.links[l.from_id] = ix.links[l.from_id] || []).push(l); });
    (raw.invoices || []).forEach(function (i) { if (i.archived_at || !i.project_id) return; (ix.invoices[i.project_id] = ix.invoices[i.project_id] || []).push(i); });
    (raw.milestones || []).forEach(function (m) { if (m.archived_at || !m.project_id) return; (ix.milestones[m.project_id] = ix.milestones[m.project_id] || []).push(m); });
    return ix;
  };
  W.sideOfProject = function (p, ix) { if (!p) return null; if (p.side) return p.side; var gl = ix.goals[p.goal_id]; return gl && gl.side ? gl.side : null; };
  W.projectOfTask = function (a, ix) { return a.parent_type === "project" ? ix.projects[a.parent_id] || null : null; };
  W.sideOfTask = function (a, ix) {
    var p = W.projectOfTask(a, ix); if (p) return W.sideOfProject(p, ix);
    if (a.parent_type === "goal") { var gl = ix.goals[a.parent_id]; return gl && gl.side ? gl.side : null; }
    return null;
  };
  W.tasksOf = function (raw, ix, pid) {
    var linked = {}; (ix.links[pid] || []).forEach(function (l) { if (l.to_kind === "task") linked[l.to_id] = 1; });
    return (raw.actions || []).filter(function (a) { return !a.archived_at && ((a.parent_type === "project" && a.parent_id === pid) || linked[a.id]); });
  };
  /* Waiting is a real status (actions.status = "waiting"); the old "title starts with Waiting" rule was migrated. */
  W.isWaiting = function (a) { return !a.done && a.status === "waiting"; };
  /* priority in three steps for the cards' shades: P0/P1 high, P2 (or none) medium, P3 low */
  W.prio = function (p) { var s = String(p || "").toUpperCase(); return s === "P0" || s === "P1" || s === "HIGH" ? "high" : s === "P3" || s === "P4" || s === "LOW" ? "low" : "mid"; };
  W.taskStatus = function (a) { return a.done ? "done" : a.status === "waiting" ? "waiting" : "open"; };
  var msDate = function (m) { return day10(m.date) || (m.year ? m.year + "-" + String(m.month || 1).padStart(2, "0") + "-01" : day10(m.sort_date)); };

  /* Every dated thing a project is heading for, from today on: its own due date, open deadline tasks, its milestones. */
  W.deadlinesOf = function (raw, ix, p, today) {
    var out = [];
    if (day10(p.due) && day10(p.due) >= today && p.status !== "done") out.push({ date: day10(p.due), title: p.title, kind: "project due", project_id: p.id, project: p.title });
    W.tasksOf(raw, ix, p.id).forEach(function (a) { if (!a.done && a.kind === "deadline" && day10(a.date) && day10(a.date) >= today) out.push({ date: day10(a.date), title: a.title, kind: "deadline", id: a.id, project_id: p.id, project: p.title }); });
    (ix.milestones[p.id] || []).forEach(function (m) { var d = msDate(m); if (d && d >= today) out.push({ date: d, title: m.title, kind: "milestone", id: m.id, project_id: p.id, project: p.title }); });
    return out.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  };
  /* One project card: what the overview and get_work show. */
  W.card = function (raw, ix, p, today) {
    var tasks = W.tasksOf(raw, ix, p.id), open = tasks.filter(function (a) { return !a.done; }), st = ix.stats[p.id] || {};
    /* "next" is the earliest dated thing ahead (its due date, an open deadline task, a milestone), and only for an active
       project: a waiting or paused project says its status instead (Data pass: a Waiting project showed "next 31 Dec") */
    var stt = p.status || (p.done ? "done" : "active"), dl = stt === "active" ? W.deadlinesOf(raw, ix, p, today)[0] || null : null, side = W.sideOfProject(p, ix);
    return { id: p.id, title: p.title, side: side, status: stt, client: p.client || null,
      next_deadline: dl ? { date: dl.date, title: dl.title, kind: dl.kind } : null, open_tasks: open.length, waiting_tasks: open.filter(W.isWaiting).length,
      done_tasks: tasks.length - open.length, progress_pct: stt === "done" ? 100 : tasks.length ? Math.round(100 * (tasks.length - open.length) / tasks.length) : null,   // V2.9.10: a done project is complete
      overdue_tasks: open.filter(function (a) { return day10(a.date) && day10(a.date) < today; }).length,
      second_pillars: Array.isArray(p.second_pillars) ? p.second_pillars : [], goal: ix.goals[p.goal_id] ? ix.goals[p.goal_id].title : null, hours: num(st.hours) };
  };
  var STATUS_ORDER = { active: 0, waiting: 1, paused: 2, done: 3 };
  /* The overview: both sides, then one strip for the whole pillar. hoursWeek: { done, planned } in hours (from Time). */
  W.overview = function (raw, today, hoursWeek) {
    var ix = W.index(raw), mon = monday(today), sun = add(mon, 6), in14 = add(today, 14), sides = {};
    W.SIDES.forEach(function (s) { var gl = (raw.goals || []).filter(function (x) { return x.side === s.key && !x.archived_at; }).map(function (x) { return x.title; }); sides[s.key] = { key: s.key, name: s.name, about: gl.join(' · ') || null, projects: [], deadlines: [], tasks_this_week: [], overdue: 0 }; });
    (raw.projects || []).forEach(function (p) {
      if (p.archived_at) return; var side = W.sideOfProject(p, ix); if (!sides[side]) return;
      var S = sides[side], c = W.card(raw, ix, p, today);
      if (c.status !== "done") S.projects.push(c);
      if (c.status !== "done") W.deadlinesOf(raw, ix, p, today).forEach(function (d) { S.deadlines.push(d); });
    });
    (raw.actions || []).forEach(function (a) {
      if (a.archived_at || a.done || a.someday) return; var side = W.sideOfTask(a, ix); if (!sides[side]) return;
      var d = day10(a.date); if (!d) return; var p = W.projectOfTask(a, ix);
      if (d >= mon && d <= sun) sides[side].tasks_this_week.push({ id: a.id, title: a.title, date: d, kind: a.kind || "task", project: p ? p.title : null, project_id: p ? p.id : null, waiting: W.isWaiting(a), overdue: d < today });
      else if (d < mon) sides[side].overdue++;
    });
    W.SIDES.forEach(function (s) {
      var S = sides[s.key];
      S.projects.sort(function (a, b) { return STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || String((a.next_deadline || {}).date || "9999").localeCompare(String((b.next_deadline || {}).date || "9999")) || a.title.localeCompare(b.title); });
      S.deadlines.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
      S.tasks_this_week.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
    });
    /* ArdForm Geo only: income and open invoices, from Money */
    var ard = sides.ardform, income = null, open = [];
    (raw.projects || []).forEach(function (p) {
      if (W.sideOfProject(p, ix) !== "ardform") return; var st = ix.stats[p.id];
      if (st && num(st.earned) != null) income = (income || 0) + num(st.earned);
      (ix.invoices[p.id] || []).forEach(function (i) { if (i.status === "open") open.push({ id: i.id, title: i.title, project: p.title, project_id: p.id, client: i.client || null, due_on: day10(i.due_on), due_about: i.due_precision === "about", amount: num(i.amount) }); });
    });
    open.sort(function (a, b) { return String(a.due_on || "9999").localeCompare(String(b.due_on || "9999")); });
    ard.money = { earned: income, open_invoices: open, open_total: open.some(function (i) { return i.amount != null; }) ? open.reduce(function (s, i) { return s + (i.amount || 0); }, 0) : null, open_unknown: open.filter(function (i) { return i.amount == null; }).length };
    var all = sides.google.deadlines.concat(sides.ardform.deadlines).filter(function (d) { return d.date <= in14; }).map(function (d) { var side = W.sideOfProject(ix.projects[d.project_id], ix); return Object.assign({ side: side, side_name: W.sideName(side) }, d); });
    all.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
    return { today: today, week: { from: mon, to: sun }, sides: [sides.google, sides.ardform], strip: { hours_this_week: hoursWeek || null, deadlines_14_days: all } };
  };

  /* One project in the standard template. extra: { messages, documents, notes, accounts, hours_week } (rows already
     fetched for the links). */
  W.project = function (raw, id, today) {
    var ix = W.index(raw), p = ix.projects[id]; if (!p) return null;
    var side = W.sideOfProject(p, ix), st = ix.stats[p.id] || {}, tasks = W.tasksOf(raw, ix, p.id), links = ix.links[p.id] || [];
    var linkedIds = function (kind) { return links.filter(function (l) { return l.to_kind === kind; }).map(function (l) { return l.to_id; }); };
    var dls = W.deadlinesOf(raw, ix, p, today), invs = side === "google" ? [] : (ix.invoices[p.id] || []);
    var fields = W.fieldsFor(Object.assign({}, p, { side: side })), info = fields.map(function (k) { return W.infoValue(k, p, st, dls, side, invs, tasks); });
    var evIds = linkedIds("event"), events = (raw.events || []).filter(function (e) { return !e.archived_at && evIds.indexOf(e.id) >= 0; });
    var group = { open: [], waiting: [], done: [] };
    tasks.forEach(function (a) { var row = { id: a.id, title: a.title, date: day10(a.date), time: a.time_of_day ? String(a.time_of_day).slice(0, 5) : null, kind: a.kind || "task", done: !!a.done, done_at: a.done_at || null, duration_minutes: num(a.duration_minutes), default_duration: a.duration_source === "default" }; (a.done ? group.done : W.isWaiting(a) ? group.waiting : group.open).push(row); });
    var byDate = function (a, b) { return String(a.date || "9999").localeCompare(String(b.date || "9999")); };
    group.open.sort(byDate); group.waiting.sort(byDate); group.done.sort(function (a, b) { return String(b.done_at || b.date || "").localeCompare(String(a.done_at || a.date || "")); });
    var msgIds = linkedIds("email"), msgs = (raw.messages || []).filter(function (m) { return msgIds.indexOf(m.id) >= 0; }).sort(function (a, b) { return String(b.sent_at || "").localeCompare(String(a.sent_at || "")); });
    var docIds = linkedIds("document"), docs = (raw.documents || []).filter(function (d) { return docIds.indexOf(d.id) >= 0 && !d.archived_at; });
    var noteIds = linkedIds("note"), notes = (raw.notes || []).filter(function (n) { return !n.archived_at && (noteIds.indexOf(n.id) >= 0 || (Array.isArray(n.linked_objects) && n.linked_objects.some(function (o) { return o && o.id === p.id; }))); });
    var acct = (raw.accounts || []).filter(function (a) { return !a.archived_at && a.provider !== "whatsapp"; });
    return {
      header: { id: p.id, title: p.title, side: side, side_name: W.sideName(side), pillar: p.pillar || null, pillar_shown: W.pillarOfProject(p, ix), colour: W.colourOf(raw, "project", p.id), colour_stored: /^#[0-9a-f]{6}$/i.test(p.colour || "") ? p.colour : null, second_pillars: Array.isArray(p.second_pillars) ? p.second_pillars : [], status: p.status || (p.done ? "done" : "active"),
        start_date: day10(p.start_date), end_date: day10(p.end_date), due: day10(p.due), client: p.client || null, goal: ix.goals[p.goal_id] ? { id: p.goal_id, title: ix.goals[p.goal_id].title } : null },
      info: info, fields: fields, money_allowed: side !== "google",
      overview: { aim: p.aim || null, summary: p.summary || null, key_links: Array.isArray(p.key_links) ? p.key_links : [],
        milestones: (ix.milestones[p.id] || []).map(function (m) { return { id: m.id, title: m.title, date: msDate(m), precision: m.date ? "day" : m.month ? "month" : "year", past: msDate(m) < today }; }).sort(function (a, b) { return a.date < b.date ? -1 : 1; }),
        deadlines: dls, start: day10(p.start_date), end: day10(p.end_date) || day10(p.due) },
      tasks: { open: group.open, waiting: group.waiting, done: group.done, events: events.map(function (e) { return { id: e.id, title: e.title, date: day10(e.date), time: e.time_of_day ? String(e.time_of_day).slice(0, 5) : null, past: day10(e.date) < today }; }).sort(byDate) },
      communication: { emails: msgs.map(function (m) { return { id: m.id, thread_key: m.thread_key, subject: m.subject || m.thread_title || "(no subject)", from: m.from_name || m.from_addr || null, date: m.sent_at || null, direction: m.direction || null, has_attachments: !!m.has_attachments }; }),
        mail: acct.map(function (a) { return { label: a.label || a.provider, status: a.status, last_sync_at: a.last_sync_at || null, needs_reconnect: g.PPHomeBrief && g.PPHomeBrief.mailFailing ? g.PPHomeBrief.mailFailing(a) : ("last_ok_at" in a || "last_failed_at" in a) ? !!(a.last_failed_at && (!a.last_ok_at || a.last_failed_at > a.last_ok_at)) : (a.status === "reconnect" || a.status === "error"), error: a.status === "reconnect" && !(a.last_ok_at && (!a.last_failed_at || a.last_ok_at >= a.last_failed_at)) ? (a.last_error || "The account needs to be connected again.") : null }; }) },
      documents: docs.map(function (d) { return { id: d.id, title: d.title, type: d.type || null, from_email: d.source === "mail" || /mail/i.test(d.provider || ""), date: day10(d.remote_modified_at || d.created_at), url: d.web_url || null }; }),
      notes: notes.map(function (n) { return { id: n.id, title: n.title || String(n.text || "").split("\n")[0].slice(0, 80) || "Note", date: day10(n.date), type: n.note_type || null }; }).sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); }),
      invoices: invs.filter(function (i) { return !i.archived_at; }).map(function (i) { return { id: i.id, title: i.title, status: i.status, due_on: day10(i.due_on), due_about: i.due_precision === "about", amount: num(i.amount) }; })
    };
  };
  /* One info bar field: { key, label, value, display, note }. display "—" when unknown. */
  W.infoValue = function (k, p, st, dls, side, invs, tasks) {
    var dash = "—";
    if (k === "status") { var d = dls[0]; return { key: k, label: "Status", value: p.status, display: W.STATUS_NAME[p.status] || p.status || dash, note: d ? "next: " + d.title + (d.kind === "project due" ? "" : " (" + d.kind + ")") : "no deadline ahead", date: d ? d.date : null }; }
    if (k === "client") return { key: k, label: "Client or partner", value: p.client || null, display: p.client || dash };
    if (k === "hours") { var h = num(st.hours), dh = num(st.default_hours); return { key: k, label: "Hours spent", value: h, display: h ? String(h).replace(".", ",") + " h" : dash, note: h && dh ? String(dh).replace(".", ",") + " h of it from default durations" : !h ? "no done tasks with a duration yet" : null }; }
    if (k === "progress") { var n = tasks.length, dn = tasks.filter(function (a) { return a.done; }).length; if (p.status === "done" || (!p.status && p.done)) return { key: k, label: "Progress", value: 100, display: "Complete", note: "100 %" + (n ? " · " + dn + " of " + n + " tasks" : "") }; return { key: k, label: "Progress", value: n ? Math.round(100 * dn / n) : null, display: n ? dn + " of " + n + " tasks" : dash, note: n ? Math.round(100 * dn / n) + " %" : "no tasks yet" }; }
    if (k === "money") {
      if (side === "google") return { key: k, label: "Money", value: null, display: dash, note: "not shown for Google work" };
      var open = invs.filter(function (i) { return i.status === "open"; }), earned = num(st.earned), invoiced = num(st.invoiced), openAmt = num(st.open_amount);
      return { key: k, label: "Earned · invoiced · open", value: earned, earned: earned, invoiced: invoiced, open_amount: openAmt, open_invoices: open.length, blur: true,
        display: [earned, invoiced, openAmt].map(function (v) { return v == null ? dash : Math.round(v).toLocaleString("de-DE") + " €"; }).join(" · "),
        note: open.length ? open.length + (open.length === 1 ? " open invoice" : " open invoices") + (open[0].due_on ? ", due " + (open[0].due_precision === "about" ? "around " : "") + new Date(String(open[0].due_on).slice(0, 10) + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "") + (open.some(function (i) { return i.amount == null; }) ? "; amount not entered" : "") : "no open invoice" };
    }
    return { key: k, label: k, value: null, display: dash };
  };
  /* ---------- the mind map (Work page) ----------
     Level 1: Work goals (pillar work or a side), oldest first, so a new goal joins at the end and the layout makes room.
     Level 2: their projects (done ones folded per goal). Level 3: open tasks as cards; done tasks folded per project.
     Loose: Work tasks with no project and no goal. A card's code is its project's initials plus a number (in the order
     the tasks were made). Waiting and paused projects show no deadline. */
  W.initials = function (t) { var w = String(t || "").replace(/\([^)]*\)/g, " ").split(/[^A-Za-z0-9À-ɏ]+/).filter(Boolean); var s = w.slice(0, 3).map(function (x) { return x.charAt(0); }).join(""); return (s || "T").toUpperCase(); };
  W.isWorkGoal = function (gl) { return !!gl && !gl.archived_at && (gl.pillar === "work" || !!gl.side); };
  W.map = function (raw, today) {
    var ix = W.index(raw), goals = (raw.goals || []).filter(W.isWorkGoal).slice().sort(function (a, b) { return String(a.created_at || "").localeCompare(String(b.created_at || "")) || String(a.title).localeCompare(b.title); });
    var gById = {}, out = goals.map(function (gl, i) { var o = { id: gl.id, title: gl.title, colour: gl.colour || null, index: i, map_icon: gl.map_icon || null, map_pos: gl.map_pos || null, side: gl.side || null, projects: [], done: [], tasks: [], doneTasks: 0 }; gById[gl.id] = o; return o; });
    var bySide = {}; out.forEach(function (o) { if (o.side && !bySide[o.side]) bySide[o.side] = o; });
    var card = function (a, code, colourOf) { var d = day10(a.date); return { id: a.id, title: a.title, code: code, date: d, priority: W.prio(a.priority), time: a.time_of_day ? String(a.time_of_day).slice(0, 5) : null, minutes: num(a.duration_minutes), default_duration: a.duration_source === "default" || a.duration_minutes == null, status: W.taskStatus(a), overdue: !a.done && !!d && d < today, kind: a.kind || "task", project_id: a.parent_type === "project" ? a.parent_id : null, goal_id: a.parent_type === "goal" ? a.parent_id : null }; };
    var byDue = function (x, y) { return (x.overdue === y.overdue ? 0 : x.overdue ? -1 : 1) || String(x.date || "9999").localeCompare(String(y.date || "9999")) || String(x.title).localeCompare(y.title); };
    var pById = {};
    (raw.projects || []).forEach(function (p) {
      if (p.archived_at) return; var o = gById[p.goal_id] || (p.side ? bySide[p.side] : null); if (!o) return;
      var status = p.status || (p.done ? "done" : "active"), tasks = W.tasksOf(raw, ix, p.id).slice().sort(function (x, y) { return String(x.created_at || "").localeCompare(String(y.created_at || "")) || String(x.id).localeCompare(y.id); });
      var pre = W.initials(p.title), cards = tasks.map(function (a, k) { return card(a, pre + "-" + (k + 1)); });
      var dl = status === "active" ? W.deadlinesOf(raw, ix, p, today)[0] || null : null;
      var po = { id: p.id, title: p.title, goal_id: o.id, status: status, map_icon: p.map_icon || null, map_pos: p.map_pos || null, deadline: dl ? { date: dl.date, title: dl.title, kind: dl.kind } : null, initials: pre,
        open: cards.filter(function (c) { return c.status !== "done"; }).sort(byDue), doneTasks: cards.filter(function (c) { return c.status === "done"; }),
        /* for the Timeline: where the bar runs, and every dated mark on it (past ones too) */
        start: day10(p.start_date) || day10(p.created_at), due: day10(p.due) || day10(p.end_date) || null,
        marks: tasks.filter(function (a) { return a.kind === "deadline" && day10(a.date); }).map(function (a) { return { kind: "deadline", date: day10(a.date), title: a.title, id: a.id, done: !!a.done }; })
          .concat((ix.milestones[p.id] || []).map(function (m) { return { kind: "milestone", date: msDate(m), title: m.title, id: m.id }; }).filter(function (m) { return m.date; })) };
      pById[p.id] = po; (status === "done" ? o.done : o.projects).push(po);
    });
    var SO = { active: 0, waiting: 1, paused: 2 };
    out.forEach(function (o) { o.projects.sort(function (a, b) { return SO[a.status] - SO[b.status] || String((a.deadline || {}).date || "9999").localeCompare(String((b.deadline || {}).date || "9999")) || a.title.localeCompare(b.title); }); });
    var loose = [], n = 0;
    (raw.actions || []).filter(function (a) { return !a.archived_at; }).sort(function (x, y) { return String(x.created_at || "").localeCompare(String(y.created_at || "")); }).forEach(function (a) {
      if (a.parent_type === "project") return;
      var gl = a.parent_type === "goal" ? gById[a.parent_id] : null;
      if (gl) { var c = card(a, W.initials(gl.title) + "-" + (gl.tasks.length + gl.doneTasks + 1)); if (c.status === "done") gl.doneTasks++; else gl.tasks.push(c); return; }
      if (a.done || a.someday || a.pillar !== "work") return;
      loose.push(card(a, "W-" + (++n)));
    });
    out.forEach(function (o) { o.tasks.sort(byDue); });
    loose.sort(byDue);
    return { today: today, goals: out, loose: loose, projects: pById };
  };

  /* ---------- V2.9.2: pillars, colours and the one tree (Work, Admin › Projects, Admin › Everything) ----------
     The pillar rule for a project: its own pillar; else its first old area read as a pillar; else its goal's pillar
     (the goal's own, else its area, else Work when it has a side); else Admin. Second pillars are allowed: a project
     whose second pillars include Admin shows on Admin too, marked "also". A goal's pillar: its own, else its area,
     else Work when it has a side, else Admin.
     Colours: each pillar has a base; every goal in a pillar takes its own shade of it (neighbours apart), and a goal's
     projects take shades close to the goal's, so families read together. A colour stored on a goal or a project
     (goals.colour, projects.colour) wins. The order behind the shades is stable (oldest first), so the page and the
     connector compute the same colour for the same rows. Text on a card is PPColour.readableText of its fill. */
  var C = function () { return g.PPColour; };
  W.PILLAR_ORDER = ["health", "money", "time", "work", "people", "spirit", "admin"];
  W.PILLAR_NAME = { health: "Health", money: "Money", time: "Time and Place", work: "Work", people: "People", spirit: "Spirit", admin: "Admin", skills: "Skills" };
  /* bases: Work orange; Admin a lighter, softer yellow; Money a deeper golden yellow (V2.9.2 colours) */
  W.PILLAR_BASE = { health: "#2E8B57", money: "#B08300", time: "#C26A0A", work: "#C2560A", people: "#007AC5", spirit: "#6B655C", admin: "#C7AE3A", skills: "#6331A0" };
  var FROM_AREA = { health: "health", finance: "money", money: "money", career: "work", work: "work", maintenance: "admin", home: "admin", admin: "admin", planner: "admin", time: "time", place: "time", places: "time",
    relationships: "people", people: "people", sol: "spirit", life: "spirit", spirit: "spirit", growth: "spirit", self: "spirit", learning: "skills", skills: "skills" };
  var alias = function (k) { k = String(k || "").trim().toLowerCase(); return k === "planner" ? "admin" : k === "place" || k === "places" ? "time" : k; };
  W.pillarKey = function (k) { k = alias(k); return W.PILLAR_NAME[k] ? k : null; };
  W.areaPillar = function (a) { if (Array.isArray(a)) a = a[0]; if (a && typeof a === "object") a = null; return FROM_AREA[String(a == null ? "" : a).trim().toLowerCase()] || null; };
  W.pillarOfGoal = function (gl) { if (!gl) return null; return W.pillarKey(gl.pillar) || W.areaPillar(gl.category) || (gl.side ? "work" : null) || "admin"; };
  /* { pillar, from: "own" | "area" | "goal" | "fallback" } — "fallback" is a project with no pillar anywhere (it goes to Admin) */
  W.projectPillar = function (p, ix) {
    if (!p) return { pillar: null, from: null };
    var own = W.pillarKey(p.pillar); if (own) return { pillar: own, from: "own" };
    var ar = W.areaPillar(p.categories); if (ar) return { pillar: ar, from: "area" };
    var gl = ix && ix.goals ? ix.goals[p.goal_id] : null;
    if (gl && !gl.archived_at) { var gp = W.pillarKey(gl.pillar) || W.areaPillar(gl.category) || (gl.side ? "work" : null); if (gp) return { pillar: gp, from: "goal" }; }
    if (p.side) return { pillar: "work", from: "goal" };
    return { pillar: "admin", from: "fallback" };
  };
  W.pillarOfProject = function (p, ix) { return W.projectPillar(p, ix).pillar; };
  W.secondPillars = function (row, main) { var out = []; (Array.isArray(row && row.second_pillars) ? row.second_pillars : []).forEach(function (k) { k = W.pillarKey(k); if (k && k !== main && out.indexOf(k) < 0) out.push(k); }); return out; };
  /* V2.9.3: does a goal get a pillar from anything (its own, its area, a side)? Without one it lands on Admin, or on the
     Everything canvas's "No pillar" branch */
  W.goalHasPillar = function (gl) { return !!gl && !!(W.pillarKey(gl.pillar) || W.areaPillar(gl.category) || gl.side); };
  /* V2.9.3: a card's width in the trees (goals.card_width / projects.card_width, px), null = normal; and a width said in
     words against the current one: "wider", "narrower", "normal", "a bit wider", "500" / "500px". Returns { width } or { error }. */
  W.CARD_MIN = 160; W.CARD_MAX = 1200; W.CARD_NORMAL = { goal: 340, project: 300 };
  W.cardWidth = function (row) { var n = Math.round(Number(row && row.card_width)); return row && row.card_width != null && n >= W.CARD_MIN && n <= W.CARD_MAX ? n : null; };
  W.resolveWidth = function (spec, current, kind) {
    var s = String(spec == null ? "" : spec).trim().toLowerCase(), cur = Math.round(Number(current)) || W.CARD_NORMAL[kind === "goal" ? "goal" : "project"];
    if (!s || /^(normal|default|reset|auto|automatic|standard|none|clear)$/.test(s)) return { width: null };
    var px = /^(\d{2,4})\s*(px)?$/.exec(s); if (px) { var v = +px[1]; if (v < W.CARD_MIN || v > W.CARD_MAX) return { error: "a card width is " + W.CARD_MIN + " to " + W.CARD_MAX + " px" }; return { width: v }; }
    var m = /^(much\s+|a lot\s+|a bit\s+|slightly\s+|a little\s+)?(wider|broader|bigger|larger|narrower|thinner|smaller|slimmer)$/.exec(s.replace(/^(make it|make)\s+/, ""));
    if (!m) return { error: "say wider, narrower, normal, or a width in px (" + W.CARD_MIN + "-" + W.CARD_MAX + ")" };
    var step = /much|lot/.test(m[1] || "") ? 160 : /bit|slightly|little/.test(m[1] || "") ? 40 : 80, dir = /wider|broader|bigger|larger/.test(m[2]) ? 1 : -1;
    return { width: Math.max(W.CARD_MIN, Math.min(W.CARD_MAX, cur + dir * step)) };
  };
  /* projects that land on Admin only because nothing gave them a pillar (for the report and get_week) */
  W.noPillarProjects = function (raw) { var ix = W.index(raw); return (raw.projects || []).filter(function (p) { return !p.archived_at && W.projectPillar(p, ix).from === "fallback"; }).map(function (p) { return { id: p.id, title: p.title }; }); };
  var validHex = function (v) { return /^#[0-9a-f]{6}$/i.test(String(v || "")); };
  var spread = function (list) { var out = [], i = 0, j = list.length - 1; while (i <= j) { out.push(list[i++]); if (i <= j) out.push(list[j--]); } return out; };   // dark, light, dark, light: neighbours apart
  var byAge = function (a, b) { return String(a.created_at || "").localeCompare(String(b.created_at || "")) || String(a.title || "").localeCompare(String(b.title || "")) || String(a.id).localeCompare(String(b.id)); };
  /* every goal's and project's colour: { goals: { id: hex }, projects: { id: hex }, base: { pillar: hex } }.
     base: optional { pillar: hex } to override W.PILLAR_BASE. */
  W.colours = function (raw, base) {
    var ix = W.index(raw), B = Object.assign({}, W.PILLAR_BASE, base || {}), out = { goals: {}, projects: {}, base: B }, Cl = C();
    var shade = function (hex, n, sp) { return Cl ? Cl.shades(hex, n, sp) : Array.apply(null, Array(n)).map(function () { return hex; }); };
    var goals = (raw.goals || []).filter(function (x) { return !x.archived_at; }).slice().sort(byAge), byPillar = {};
    goals.forEach(function (gl) { var k = W.pillarOfGoal(gl); (byPillar[k] = byPillar[k] || []).push(gl); });
    Object.keys(byPillar).forEach(function (k) {
      var list = byPillar[k], sh = spread(shade(B[k] || B.admin, list.length, Math.min(0.42, 0.12 + 0.07 * list.length)));
      list.forEach(function (gl, i) { out.goals[gl.id] = validHex(gl.colour) ? String(gl.colour).toLowerCase() : sh[i]; });
    });
    var projs = (raw.projects || []).filter(function (p) { return !p.archived_at; }).slice().sort(byAge), byParent = {};
    projs.forEach(function (p) { var gl = ix.goals[p.goal_id], key = gl && !gl.archived_at ? "g:" + gl.id : "p:" + W.pillarOfProject(p, ix); (byParent[key] = byParent[key] || []).push(p); });
    Object.keys(byParent).forEach(function (key) {
      var list = byParent[key], parent = key.slice(0, 2) === "g:" ? out.goals[key.slice(2)] : B[key.slice(2)] || B.admin;
      var sh = list.length === 1 ? [Cl ? Cl.adjust(parent, "lighter", 0.07) : parent] : spread(shade(parent, list.length, Math.min(0.3, 0.08 + 0.045 * list.length)));
      list.forEach(function (p, i) { out.projects[p.id] = validHex(p.colour) ? String(p.colour).toLowerCase() : sh[i]; });
    });
    return out;
  };
  /* a colour said in words, against the current one: "darker", "a lighter orange", "#aa5500", "terracotta".
     A relative word with no colour name (or the current colour's own family) moves the current colour one step.
     Returns { hex, said } or { error }. */
  W.resolveColour = function (spec, current) {
    var Cl = C(), s = String(spec == null ? "" : spec).trim().toLowerCase().replace(/^(a|an|the)\s+/, "");
    if (!Cl) return { error: "colours are not available" };
    if (!s || /^(default|automatic|auto|reset|none|clear)$/.test(s)) return { hex: null, said: "the automatic shade" };
    var m = /^(much\s+|a bit\s+|slightly\s+|a little\s+)?(darker|deeper|lighter|paler|brighter)(\s+(shade|one|tone))?(\s+(of\s+)?([a-z ]+))?$/.exec(s);
    if (m && current && validHex(current)) {
      var name = (m[7] || "").trim(), fam = Cl.parse(name), step = /much/.test(m[1] || "") ? 0.18 : /bit|slightly|little/.test(m[1] || "") ? 0.06 : 0.1;
      var near = !name || !fam || Math.abs(((Cl.toHsl(fam)[0] - Cl.toHsl(current)[0] + 540) % 360) - 180) < 40;
      if (near) return { hex: Cl.adjust(current, /darker|deeper/.test(m[2]) ? "darker" : "lighter", step), said: "a " + (/darker|deeper/.test(m[2]) ? "darker" : "lighter") + " shade" + (name ? " of " + name : "") };
    }
    if (/^#[0-9a-f]{6}$/i.test(String(spec).trim())) return { hex: String(spec).trim(), said: String(spec).trim() };   // a hex is kept as typed
    var hex = Cl.parse(s); if (!hex) return { error: "I don't know the colour \"" + spec + "\"; say a colour name (orange, terracotta, gold …), darker or lighter, or #RRGGBB" };
    return { hex: hex, said: /^#/.test(s) || /^[0-9a-f]{6}$/.test(s) ? hex : s };
  };
  var PRI = function (p) { var s = String(p || "").toUpperCase(); return s === "P0" ? 0 : s === "P1" || s === "HIGH" ? 1 : s === "P2" || s === "" || s === "MEDIUM" ? 2 : s === "P3" ? 3 : 4; };
  W.priRank = PRI;
  /* The tree: pillar → goal → project → tasks, the model behind shared/tree.js.
     opts: { pillars: ["admin"] (default all), second: true (a project with the pillar among its second pillars shows
             too, marked also; on by default when pillars are given, and asked for with second: true when not),
             noPillar: true (V2.9.3, Everything: an eighth branch "none", No pillar, holds goals, projects and tasks
             that nothing gives a pillar, instead of Admin), sort: "priority" (Admin, Everything) | "work" (oldest goal first, as the Work tree),
             base: { pillar: hex }, workGoal: fn (which goals the Work pillar shows; default PPWork.isWorkGoal) }
     Google goals (side google): status and dates only. Missing values are null, never 0. */
  W.tree = function (raw, today, opts) {
    opts = opts || {};
    var ix = W.index(raw), col = W.colours(raw, opts.base), mon = monday(today), sun = add(mon, 6), Cl = C();
    var text = function (hex) { return Cl ? Cl.readableText(hex) : "#1f1a14"; };
    var want = opts.pillars && opts.pillars.length ? opts.pillars.map(alias) : W.PILLAR_ORDER.slice(), sortP = opts.sort || "priority";
    var NP = !!opts.noPillar, NONE_HEX = "#8C877D"; if (NP && want.indexOf("none") < 0) want.push("none");
    col.base = Object.assign({ none: NONE_HEX }, col.base);
    var gk = function (gl) { return NP && !W.goalHasPillar(gl) ? "none" : W.pillarOfGoal(gl); };   // the goal's branch
    var pk0 = function (p) { var r = W.projectPillar(p, ix); return NP && r.from === "fallback" ? "none" : r.pillar; };   // the project's branch
    var actions = (raw.actions || []).filter(function (a) { return !a.archived_at; });
    var tnode = function (a) { var d = day10(a.date); return { id: a.id, title: a.title, date: d, time: a.time_of_day ? String(a.time_of_day).slice(0, 5) : null, done: !!a.done, done_at: a.done_at || null, status: W.taskStatus(a), priority: a.priority || null, p0: String(a.priority || "").toUpperCase() === "P0", overdue: !a.done && !!d && d < today, repeats: !!a.recurrence, someday: !!a.someday }; };
    var tsort = function (x, y) { return (x.overdue === y.overdue ? 0 : x.overdue ? -1 : 1) || PRI(x.priority) - PRI(y.priority) || String(x.date || "9999").localeCompare(String(y.date || "9999")) || String(x.title).localeCompare(String(y.title)); };
    var dsort = function (x, y) { return String(y.done_at || y.date || "").localeCompare(String(x.done_at || x.date || "")); };
    var split = function (list) { var o = list.map(tnode); return { open: o.filter(function (t) { return !t.done; }).sort(tsort), done: o.filter(function (t) { return t.done; }).sort(dsort) }; };
    var lastAct = function (list) { var m = null; list.forEach(function (a) { [a.done_at, a.created_at].forEach(function (v) { var d = day10(v); if (d && d <= today && (!m || d > m)) m = d; }); }); return m; };
    var pnode = function (p, pillar, also) {
      var st = p.status || (p.done ? "done" : "active"), tasks = W.tasksOf(raw, ix, p.id), sp = split(tasks), n = tasks.length, dn = sp.done.length, hex = col.projects[p.id] || col.base[pillar];
      if (pillar === "none" && !validHex(p.colour)) hex = Cl ? Cl.adjust(NONE_HEX, "lighter", 0.07) : NONE_HEX;
      var dates = sp.open.map(function (t) { return t.date; }).filter(function (d) { return d && d >= today; }).concat(day10(p.due) && day10(p.due) >= today ? [day10(p.due)] : []).sort();
      var nextT = sp.open.filter(function (t) { return !t.someday; })[0] || null, google = W.sideOfProject(p, ix) === "google";
      return { kind: "project", id: p.id, title: p.title, pillar: pillar, also: !!also, width: W.cardWidth(p), second: W.secondPillars(p, pillar), colour: hex, text: text(hex), stored_colour: validHex(p.colour) ? p.colour : null, status: st, priority: p.priority || null, p0: String(p.priority || "").toUpperCase() === "P0",
        due: day10(p.due), overdue: (st !== "done" && !!day10(p.due) && day10(p.due) < today) || sp.open.some(function (t) { return t.overdue; }), overdue_tasks: sp.open.filter(function (t) { return t.overdue; }).length,
        open_count: sp.open.length, done_count: dn, progress_pct: st === "done" ? 100 : n ? Math.round(100 * dn / n) : null, next_due: dates[0] || null, next_task: nextT ? { id: nextT.id, title: nextT.title, date: nextT.date } : null,
        side: W.sideOfProject(p, ix), google: google, map_icon: p.map_icon || null, created_at: p.created_at || null, tasks: sp.open, done: sp.done, last: lastAct(tasks) };
    };
    var psort = function (a, b) {
      if (sortP === "work") { var SO = { active: 0, waiting: 1, paused: 2, done: 3 }; return (SO[a.status] || 0) - (SO[b.status] || 0) || String(a.next_due || "9999").localeCompare(String(b.next_due || "9999")) || String(a.title).localeCompare(String(b.title)); }
      return (a.status === "done") - (b.status === "done") || PRI(a.priority) - PRI(b.priority) || String(a.due || a.next_due || "9999").localeCompare(String(b.due || b.next_due || "9999")) || String(a.title).localeCompare(String(b.title));
    };
    var gnode = function (gl, pillar, virtual) {
      var hex = virtual ? col.base[pillar] : col.goals[gl.id] || col.base[pillar];
      if (!virtual && gk(gl) !== pillar && !validHex(gl.colour) && Cl) hex = Cl.adjust(col.base[pillar], "darker", 0.06);   // a goal from another pillar, shown here as a container: this pillar's colours
      else if (!virtual && pillar === "none" && !validHex(gl.colour)) hex = NONE_HEX;
      return { kind: "goal", id: virtual ? "nogoal:" + pillar : gl.id, virtual: !!virtual, mine: !virtual && gk(gl) === pillar, title: virtual ? "No goal" : gl.title, pillar: pillar, width: virtual ? null : W.cardWidth(gl), colour: hex, text: text(hex), stored_colour: !virtual && validHex(gl.colour) ? gl.colour : null,
        priority: virtual ? null : gl.priority || null, p0: !virtual && String(gl.priority || "").toUpperCase() === "P0", due: virtual ? null : day10(gl.due), ongoing: !virtual && !!gl.ongoing, side: virtual ? null : gl.side || null, google: !virtual && gl.side === "google",
        map_icon: virtual ? null : gl.map_icon || null, created_at: virtual ? null : gl.created_at || null, index: 0, projects: [], doneProjects: [], loose: [], looseDone: [] };
    };
    var P = {}; want.forEach(function (k) { P[k] = { key: k, name: k === "none" ? "No pillar" : W.PILLAR_NAME[k] || k, colour: col.base[k] || col.base.admin, goals: [], byId: {} }; P[k].text = text(P[k].colour); });
    var goalIn = function (k, gl) { var Pk = P[k]; if (!Pk) return null; var id = gl ? gl.id : "nogoal:" + k; if (!Pk.byId[id]) { Pk.byId[id] = gnode(gl, k, !gl); Pk.goals.push(Pk.byId[id]); } return Pk.byId[id]; };
    var isWork = opts.workGoal || W.isWorkGoal;
    (raw.goals || []).forEach(function (gl) { if (gl.archived_at) return; var k = gk(gl); if (k === "work" && !isWork(gl)) return; if (P[k]) goalIn(k, gl); });
    (raw.projects || []).forEach(function (p) {
      if (p.archived_at) return; var k = pk0(p), gl = ix.goals[p.goal_id]; if (gl && gl.archived_at) gl = null;
      var put = function (pk, also) { var G = goalIn(pk, gl); if (!G) return; var n = pnode(p, pk, also); if (also && !n.stored_colour && Cl) { n.colour = Cl.adjust(G.colour, "lighter", 0.07); n.text = text(n.colour); } (n.status === "done" ? G.doneProjects : G.projects).push(n); };
      if (P[k]) put(k, false);
      var sec = opts.second === true || (opts.second !== false && opts.pillars && opts.pillars.length);   // V2.9.3: Everything asks for second: true
      if (sec) W.secondPillars(p, k).forEach(function (s2) { if (P[s2] && s2 !== k) put(s2, true); });
    });
    // tasks under a goal with no project: loose tasks under the goal (in the goal's own pillar)
    var byGoal = {}; actions.forEach(function (a) { if (a.parent_type === "goal" && a.parent_id) (byGoal[a.parent_id] = byGoal[a.parent_id] || []).push(a); });
    Object.keys(P).forEach(function (k) { P[k].goals.forEach(function (G) { if (G.virtual || gk(ix.goals[G.id]) !== k) return; var sp = split(byGoal[G.id] || []); G.loose = sp.open; G.looseDone = sp.done; }); });
    // V2.9.3: No pillar also holds the tasks with no pillar and no (live) parent, under its "No goal" node
    if (NP && P.none) {
      var orphan = actions.filter(function (a) { if (W.pillarKey(a.pillar) || (a.kind && a.kind !== "task")) return false; var pt = a.parent_type || "none"; return pt === "none" ? true : pt === "project" ? !(ix.projects[a.parent_id] && !ix.projects[a.parent_id].archived_at) : pt === "goal" ? !(ix.goals[a.parent_id] && !ix.goals[a.parent_id].archived_at) : false; });
      if (orphan.length) { var NG = goalIn("none", null), spn = split(orphan); NG.loose = spn.open; NG.looseDone = spn.done; }
    }
    var out = [];
    want.forEach(function (k) {
      var Pk = P[k];
      Pk.goals = Pk.goals.filter(function (G) { return !G.virtual || G.projects.length || G.doneProjects.length || G.loose.length || G.looseDone.length; });
      Pk.goals.forEach(function (G) {
        G.projects.sort(psort); G.doneProjects.sort(function (a, b) { return String(a.title).localeCompare(String(b.title)); });
        var all = G.projects.concat(G.doneProjects), openT = G.loose.length + G.projects.reduce(function (s, p) { return s + p.open_count; }, 0);
        var doneT = G.looseDone.length + all.reduce(function (s, p) { return s + p.done_count; }, 0), tot = openT + doneT, rawG = ix.goals[G.id];
        var tasksAll = (byGoal[G.id] || []).concat([].concat.apply([], all.map(function (p) { return W.tasksOf(raw, ix, p.id); })));
        var weekN = G.loose.concat([].concat.apply([], G.projects.map(function (p) { return p.tasks; }))).filter(function (t) { return t.date && t.date >= mon && t.date <= sun; }).length;
        var nexts = []; G.projects.forEach(function (p) { var rp = ix.projects[p.id]; if (rp && p.status === "active") W.deadlinesOf(raw, ix, rp, today).slice(0, 1).forEach(function (d) { nexts.push({ date: d.date, title: d.kind === "project due" ? p.title + " due" : d.title }); }); });
        G.projects.forEach(function (p) { if (p.next_due && p.status !== "done") { var nt = p.tasks.filter(function (t) { return t.date === p.next_due; })[0]; nexts.push({ date: p.next_due, title: nt ? nt.title + " · " + p.title : p.title + " due" }); } });
        G.loose.forEach(function (t) { if (t.date && t.date >= today) nexts.push({ date: t.date, title: t.title }); });
        if (G.due && G.due >= today) nexts.push({ date: G.due, title: "the goal is due" });
        nexts.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
        G.status = !G.projects.length && G.doneProjects.length ? "done" : G.projects.some(function (p) { return p.status === "active"; }) ? "active" : G.projects.some(function (p) { return p.status === "waiting"; }) ? "waiting" : G.projects.length ? "paused" : G.loose.length ? "active" : "empty";
        G.progress_pct = tot ? Math.round(100 * doneT / tot) : null; G.done_tasks = doneT; G.all_tasks = tot; G.open_tasks = openT;
        G.projects_open = G.projects.length; G.projects_done = G.doneProjects.length; G.tasks_week = weekN; G.next_deadline = nexts[0] || null; G.last_activity = lastAct(tasksAll);
        G.overdue = G.loose.filter(function (t) { return t.overdue; }).length + G.projects.reduce(function (s, p) { return s + p.overdue_tasks + (p.due && p.due < today ? 1 : 0); }, 0);
        if (G.google) { G.progress_pct = null; G.tasks_week = null; G.last_activity = null; G.open_tasks = null; G.done_tasks = null; G.all_tasks = null; }   // Google: status and dates only
        G.raw_created = rawG ? rawG.created_at : null;
      });
      if (sortP === "work") Pk.goals.sort(function (a, b) { return (a.virtual - b.virtual) || byAge({ created_at: a.created_at, title: a.title, id: a.id }, { created_at: b.created_at, title: b.title, id: b.id }); });
      else Pk.goals.sort(function (a, b) { return (a.virtual - b.virtual) || PRI(a.priority) - PRI(b.priority) || String(a.due || (a.next_deadline || {}).date || "9999").localeCompare(String(b.due || (b.next_deadline || {}).date || "9999")) || String(a.title).localeCompare(String(b.title)); });
      Pk.goals.forEach(function (G, i) { G.index = i; });
      Pk.counts = { goals: Pk.goals.filter(function (G) { return !G.virtual; }).length, projects: Pk.goals.reduce(function (s, G) { return s + G.projects.length; }, 0), loose: Pk.goals.reduce(function (s, G) { return s + (G.virtual ? G.loose.length : 0); }, 0), open: Pk.goals.reduce(function (s, G) { return s + (G.open_tasks || 0); }, 0), overdue: Pk.goals.reduce(function (s, G) { return s + G.overdue; }, 0) };
      delete Pk.byId; out.push(Pk);
    });
    return { today: today, week: { from: mon, to: sun }, pillars: out, colours: col, no_pillar: W.noPillarProjects(raw) };
  };
  /* one goal's or project's colour now (stored, else its computed shade) and what it is: for the colour tools */
  W.colourOf = function (raw, kind, id, base) { var c = W.colours(raw, base); return kind === "goal" ? c.goals[id] || null : c.projects[id] || null; };

  /* Voice: one or two sentences. */
  W.say = function (ov) {
    var DAYN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"], today = ov.today, sun = ov.week.to;
    var week = ov.sides[0].deadlines.concat(ov.sides[1].deadlines).filter(function (d) { return d.date <= sun; }).sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    var when = function (d) { var n = Math.round((new Date(d + "T12:00:00Z") - new Date(today + "T12:00:00Z")) / 864e5); return n === 0 ? "today" : n === 1 ? "tomorrow" : n < 7 ? "on " + DAYN[new Date(d + "T12:00:00Z").getUTCDay()] : "on " + new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long" }); };
    var count = function (n, one) { return (n === 0 ? "No" : n === 1 ? "One" : n === 2 ? "Two" : n === 3 ? "Three" : n === 4 ? "Four" : n === 5 ? "Five" : String(n)) + " " + one + (n === 1 ? "" : "s"); };
    var s1 = count(week.length, "deadline") + " this week." + (week.length ? " Next: " + week[0].project + (week[0].kind === "project due" ? "" : ", " + week[0].title) + " " + when(week[0].date) + "." : "");
    if (!week.length) { var nx = ov.strip.deadlines_14_days[0] || ov.sides[0].deadlines.concat(ov.sides[1].deadlines).sort(function (a, b) { return a.date < b.date ? -1 : 1; })[0]; if (nx) s1 += " The next one is " + nx.project + " " + when(nx.date) + "."; }
    var tasks = ov.sides[0].tasks_this_week.length + ov.sides[1].tasks_this_week.length;
    return s1 + " " + (tasks ? count(tasks, "work task") + " due this week." : "No work tasks are due this week.");
  };
  g.PPWork = W;
  /* ---------- V2.9.5: the Work week (Work page › Week, get_work view "week", voice "work week") ----------
     One week, Monday to Sunday (dates are Berlin calendar days; raw.today is the Berlin today). A work task is an action
     whose pillar is Work (its own, else its old area, else its project's or goal's) or that has Work as a second pillar.
     Archived tasks are left out. Each day lists the tasks dated that day (done ones too). Overdue: open tasks dated
     before this week (and before today), oldest first, never also in a day. No date: open tasks without a date.
     Google work: titles, dates and status only (no notes, no amounts). o: { workDays: [1..7] (1 = Monday), workStart, workEnd } */
  W.pillarOfTask = function (a, ix) {
    var own = W.pillarKey(a.pillar); if (own) return own;
    var ar = W.areaPillar(a.category); if (ar) return ar;
    var p = W.projectOfTask(a, ix); if (p) return W.pillarOfProject(p, ix);
    if (a.parent_type === "goal" && ix.goals[a.parent_id]) return W.pillarOfGoal(ix.goals[a.parent_id]);
    return null;
  };
  W.isWorkTask = function (a, ix) { if (!a || a.archived_at) return false; var m = W.pillarOfTask(a, ix); return m === "work" ? "main" : W.secondPillars(a, m).indexOf("work") >= 0 ? "second" : false; };
  var MON3 = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], WD = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], WDL = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  W.weekLabel = function (mon) {
    var sun = add(mon, 6), d = function (x) { return +x.slice(8, 10); }, m = function (x) { return MON3[+x.slice(5, 7) - 1]; }, y = function (x) { return x.slice(0, 4); };
    if (y(mon) !== y(sun)) return d(mon) + " " + m(mon) + " " + y(mon) + " – " + d(sun) + " " + m(sun) + " " + y(sun);
    if (m(mon) !== m(sun)) return d(mon) + " " + m(mon) + " – " + d(sun) + " " + m(sun) + " " + y(sun);
    return d(mon) + "–" + d(sun) + " " + m(sun) + " " + y(sun);
  };
  W.week = function (raw, weekOf, today, o) {
    o = o || {}; raw = raw || {}; today = day10(today || raw.today); var ix = W.index(raw);
    var mon = monday(day10(weekOf) && /^\d{4}-\d{2}-\d{2}$/.test(day10(weekOf)) ? day10(weekOf) : today), sun = add(mon, 6), cut = today < mon ? today : mon;
    var wd = Array.isArray(o.workDays) && o.workDays.length ? o.workDays.map(Number) : [1, 2, 3, 4, 5];
    var hm = function (v) { var n = Number(v); return v == null || isNaN(n) ? null : (n < 600 ? "0" : "") + Math.floor(n / 60) + ":" + (n % 60 < 10 ? "0" : "") + (n % 60); };
    var row = function (a, via) {
      var p = W.projectOfTask(a, ix), side = W.sideOfTask(a, ix), d = day10(a.date);
      return { id: a.id, title: a.title, date: d, time: a.time_of_day ? String(a.time_of_day).slice(0, 5) : null, kind: a.kind || "task", project: p ? p.title : null, project_id: p ? p.id : null,
        side: side, side_name: W.sideName(side), done: !!a.done, status: W.taskStatus(a), overdue: !a.done && !!d && d < today, someday: !!a.someday, repeats: !!a.recurrence, work_as: via };
    };
    var days = [], byDay = {}, overdue = [], nodate = [];
    for (var i = 0; i < 7; i++) { var dd = add(mon, i); byDay[dd] = { date: dd, weekday: WD[i], weekday_long: WDL[i], day: +dd.slice(8, 10), month: MON3[+dd.slice(5, 7) - 1], today: dd === today, weekend: i >= 5, work_day: wd.indexOf(i + 1) >= 0, tasks: [] }; days.push(byDay[dd]); }
    (raw.actions || []).forEach(function (a) {
      var via = W.isWorkTask(a, ix); if (!via) return; var d = day10(a.date);
      if (d && d >= mon && d <= sun) byDay[d].tasks.push(row(a, via));
      else if (!a.done && d && d < cut && !a.someday) overdue.push(row(a, via));
      else if (!a.done && !d) nodate.push(row(a, via));
    });
    var byTime = function (x, y) { return (x.time ? 0 : 1) - (y.time ? 0 : 1) || String(x.time || "").localeCompare(String(y.time || "")) || String(x.title).localeCompare(String(y.title)); };
    days.forEach(function (d) { d.tasks.sort(byTime); d.muted = !d.work_day; d.count = d.tasks.length; d.done = d.tasks.filter(function (t) { return t.done; }).length; d.footer = W.countLine(d.count, d.done); });
    overdue.sort(function (x, y) { return x.date.localeCompare(y.date) || String(x.title).localeCompare(String(y.title)); });
    nodate.sort(function (x, y) { return (x.someday ? 1 : 0) - (y.someday ? 1 : 0) || String(x.title).localeCompare(String(y.title)); });
    var n = days.reduce(function (s, d) { return s + d.count; }, 0), dn = days.reduce(function (s, d) { return s + d.done; }, 0);
    return { week_of: mon, from: mon, to: sun, label: W.weekLabel(mon), today: today, this_week: mon === monday(today), prev: add(mon, -7), next: add(mon, 7),
      work_days: wd, work_hours: o.workStart != null && o.workEnd != null ? hm(o.workStart) + "–" + hm(o.workEnd) : null,
      days: days, overdue: overdue, no_date: { count: nodate.length, tasks: nodate }, totals: { tasks: n, done: dn, overdue: overdue.length, no_date: nodate.length }, footer: W.countLine(n, dn) };
  };
  W.countLine = function (n, d) { return n + (n === 1 ? " task" : " tasks") + " · " + d + " done"; };
  /* the voice answer: two sentences, how many this week, then what is due today or next */
  W.sayWeek = function (wk) {
    var t = wk.totals, open = t.tasks - t.done, and = function (xs) { return xs.length <= 1 ? xs[0] || "" : xs.slice(0, -1).join(", ") + " and " + xs[xs.length - 1]; };
    var first = (wk.this_week ? "This week" : "The week of " + wk.label) + " has " + (t.tasks ? t.tasks + (t.tasks === 1 ? " work task" : " work tasks") + ", " + t.done + " done" : "no work tasks") +
      (t.overdue ? ", and " + t.overdue + " older " + (t.overdue === 1 ? "one is" : "ones are") + " still open" : "") + ".";
    var td = wk.days.filter(function (d) { return d.today; })[0], dueToday = td ? td.tasks.filter(function (x) { return !x.done; }) : [];
    if (dueToday.length) return first + " Due today: " + and(dueToday.slice(0, 3).map(function (x) { return x.title + (x.time ? " at " + x.time : ""); })) + (dueToday.length > 3 ? " and " + (dueToday.length - 3) + " more" : "") + ".";
    var after = wk.days.filter(function (d) { return d.date > wk.today || !wk.this_week; }), nx = null;
    after.some(function (d) { var x = d.tasks.filter(function (y) { return !y.done; })[0]; if (x) { nx = { t: x, d: d }; return true; } return false; });
    if (nx) return first + " " + (td ? "Nothing is due today; next is " : "First up is ") + nx.t.title + " on " + nx.d.weekday_long + (nx.t.time ? " at " + nx.t.time : "") + ".";
    return first + " " + (open ? "Nothing else open has a day left this week." : t.tasks ? "Nothing else is due this week." : "Nothing is planned yet.");
  };

  if (typeof module !== "undefined" && module.exports) module.exports = W;
})(typeof globalThis !== "undefined" ? globalThis : this);
