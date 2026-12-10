/* Planner V2.9.10: the single-task page, in the same design as the project page (work/work.js): the same header, info
   bar, tabs and cards, from work/work.css and shared/ui. It replaces the old task form (edit_action.json) and the old
   per-task page as the place a task opens. Everything the old form did is here: title, status (open, waiting, done),
   waiting on and since, date, start, minutes, done on, priority, kind, repeats, reminders, muted, pillar and second
   pillars, project or goal, place, people, decision, notes, history, done, archive. The plan chart and the decision
   canvas keep their page, reached with [ Plan ].

   PPTaskPage.mount(host, o) → { update(o2), destroy() }
   o: { css, areasCss, uiBase, ver, theme, id, load(id) → data, onSave(id, patch), onArchive(id), onBack(), onPlan(id),
        onOpenProject(id), onOpenGoal(id), onOpenTask(id), onOpenEmail(threadKey), onOpenDoc(id), onOpenTx(id), onOpenPerson(id) }
   data: { today, task, waitsFor, neededBy, linkedFrom, emails, documents, transactions, history, options:{ projects, goals, people } }
   Colour is never the only cue: the pillar is written next to its colour, the status is a word. */
(function () {
  "use strict";
  var P = window.PPTaskPage = {};
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var dt = function (s) { return new Date(String(s).slice(0, 10) + "T12:00:00"); };
  var dm = function (s) { return s ? dt(s).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "—"; };
  var wdmy = function (s) { return s ? dt(s).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : "—"; };
  var rel = function (s, today) { if (!s) return ""; var n = Math.round((dt(s) - dt(today)) / 864e5); return n === 0 ? "today" : n === 1 ? "tomorrow" : n === -1 ? "yesterday" : n > 0 ? "in " + n + " days" : -n + " days ago"; };
  var PILLARS = ["health", "money", "time", "work", "people", "spirit", "admin"];
  var PILLAR_NAME = { health: "Health", money: "Money", time: "Time", work: "Work", people: "People", spirit: "Spirit", admin: "Admin", planner: "Admin", skills: "Skills" };
  var TOKEN = { health: "health", money: "money", time: "time", work: "work", people: "people", spirit: "spirit", admin: "admin", planner: "admin", skills: "growth" };
  var KIND = [["task", "Task"], ["deadline", "Deadline"], ["block", "Time block"]];
  var PRIO = ["P0", "P1", "P2", "P3"];
  var REPEATS = [["", "Does not repeat"], ["FREQ=DAILY", "Every day"], ["FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR", "Every weekday"], ["FREQ=WEEKLY", "Every week"], ["FREQ=WEEKLY;INTERVAL=2", "Every 2 weeks"], ["FREQ=MONTHLY", "Every month"], ["FREQ=YEARLY", "Every year"]];
  var REM = [[0, "At the time"], [10, "10 min before"], [30, "30 min before"], [60, "1 hour before"], [1440, "1 day before"]];
  var TABS = [["overview", "Overview"], ["linked", "Linked"], ["notes", "Notes"], ["history", "History"]];
  var areaVars = function (k) { var t = TOKEN[k] || "none"; return "--c:var(--area-" + t + ");--cs:var(--area-" + t + "-soft);--ct:var(--area-" + t + "-text);--g:var(--area-" + t + ")"; };
  var chip = function (k) { var t = TOKEN[k] || "none"; return '<span class="pchip" style="--c:var(--area-' + t + ');--cs:var(--area-' + t + '-soft)">' + esc(PILLAR_NAME[k] || k) + "</span>"; };
  var opt = function (list, cur) { return list.map(function (x) { return '<option value="' + esc(x[0]) + '"' + (String(x[0]) === String(cur == null ? "" : cur) ? " selected" : "") + ">" + esc(x[1]) + "</option>"; }).join(""); };
  P.statusOf = function (t) { return t.done ? "done" : t.status === "waiting" ? "waiting" : "open"; };
  P.statusName = { open: "Open", waiting: "Waiting", done: "Done" };
  P.waitText = function (t, today) {
    var n = t.waitingSince ? Math.max(0, Math.round((dt(today) - dt(t.waitingSince)) / 864e5)) : null;
    return "waiting" + (t.waitingOn ? " on " + t.waitingOn : "") + (n != null ? " · " + n + (n === 1 ? " day" : " days") : "");
  };

  P.mount = function (host, o) {
    o = o || {};
    var root = host.shadowRoot || host.attachShadow({ mode: "open" }), ui = o.uiBase || "shared/ui/", q = o.ver ? "?v=" + o.ver : "";
    var S = { id: o.id || null, theme: o.theme || "light", tab: "overview", edit: false, data: null, msg: "", busy: false, noteTimer: null, noteState: "" };
    if (!document.getElementById("ppuiFonts")) { var fl = document.createElement("link"); fl.id = "ppuiFonts"; fl.rel = "stylesheet"; fl.href = ui + "fonts.css" + q; document.head.appendChild(fl); }
    root.innerHTML = (o.areasCss ? '<link rel="stylesheet" href="' + esc(o.areasCss) + '">' : "") + '<link rel="stylesheet" href="' + ui + 'tokens.css' + q + '"><link rel="stylesheet" href="' + ui + 'components.css' + q + '"><link rel="stylesheet" href="' + esc(o.css || "work/work.css") + '">' +
      '<div class="wk ppui tk" data-theme="' + esc(S.theme) + '"><div class="wrap"><p class="none" style="padding:40px 0">Reading the task…</p></div></div>';
    var wk = root.querySelector(".wk"), wrap = root.querySelector(".wrap");
    var call = function (name) { var a = [].slice.call(arguments, 1); return Promise.resolve(o[name] ? o[name].apply(null, a) : null); };

    function load(keepTab) {
      if (!S.id) { wrap.innerHTML = '<p class="none">No task chosen.</p>'; return Promise.resolve(); }
      if (!keepTab) { S.tab = "overview"; S.edit = false; S.msg = ""; }
      var seq = S.seq = (S.seq || 0) + 1;   // only the newest read is drawn (a save and a refresh can overlap)
      return call("load", S.id).then(function (d) { if (seq !== S.seq) return; S.data = d; draw(); }, function (e) { if (seq !== S.seq) return; S.data = null; wrap.innerHTML = '<p class="none">The task could not be read. ' + esc(e && e.message || "") + ' <button class="link" data-act="back">Back</button></p>'; });
    }

    function head(D) {
      var t = D.task, st = P.statusOf(t), pk = t.pillar || "none";
      var parent = t.project ? '<span>project: <button class="link" data-project="' + esc(t.project.id) + '">' + esc(t.project.title) + "</button></span>" : t.goal ? '<span>goal: <button class="link" data-goal="' + esc(t.goal.id) + '">' + esc(t.goal.title) + "</button></span>" : "<span>not filed under a project or goal</span>";
      var when = t.someday ? "Someday" : t.date ? wdmy(t.date) + (t.time ? " at " + t.time : "") : "No date";
      return '<header class="phead wk-ph"><span class="wk-band" aria-hidden="true"></span><button class="pp-btn br sm back" data-act="back">' + esc(o.backLabel || "Back") + '</button>' +
        '<div class="wk-phrow"><div class="ptitle"><p class="eyebrow ar">' + esc((PILLAR_NAME[pk] || "No pillar") + " · " + (KIND.filter(function (k) { return k[0] === t.kind; })[0] || KIND[0])[1]) + (t.recurrence ? " · repeats" : "") + "</p>" +
        '<h1 tabindex="-1">' + esc(t.title || "Untitled") + '</h1><p class="subt"><span class="st st-' + (st === "open" ? "active" : st) + '">' + P.statusName[st] + "</span><span>" + esc(when) + "</span>" +
        (t.second && t.second.length ? '<span class="also">also feeds ' + t.second.map(chip).join("") + "</span>" : "") + parent + "</p></div>" +
        '<div class="acts">' + (t.recurrence ? "" : '<button class="pp-btn br' + (st === "done" ? "" : " primary") + '" data-act="done">' + (st === "done" ? "Not done" : "Done") + "</button>") +
        '<button class="pp-btn br" data-act="edit" aria-expanded="' + S.edit + '">Edit</button><button class="pp-btn br" data-act="plan">Plan</button><button class="pp-btn br quiet" data-act="archive">Archive</button></div></div></header>';
    }
    function info(D) {
      var t = D.task, st = P.statusOf(t), f = [];
      f.push(["Status", P.statusName[st], st === "done" && t.doneAt ? "done " + dm(t.doneAt) : st === "waiting" ? P.waitText(t, D.today) : t.priority ? "priority " + t.priority : ""]);
      f.push(["When", t.someday ? "Someday" : t.date ? dm(t.date) + (t.time ? " · " + t.time : "") : "No date", t.date ? rel(t.date, D.today) + (t.dur ? " · " + t.dur + " min" : "") : t.dur ? t.dur + " min" : ""]);
      f.push(["Pillar", PILLAR_NAME[t.pillar] || "None", t.second && t.second.length ? "also " + t.second.map(function (k) { return PILLAR_NAME[k] || k; }).join(", ") : ""]);
      f.push([t.project ? "Project" : "Goal", t.project ? t.project.title : t.goal ? t.goal.title : "Not filed", t.project ? (t.project.status === "done" ? "complete · 100 %" : t.project.progress != null ? t.project.progress + " % done" : "") : t.goal && t.goal.progress != null ? t.goal.progress + " %" : ""]);
      return '<section class="info" aria-label="Info bar">' + f.map(function (x) { return '<div class="f"><span class="lab">' + esc(x[0]) + "</span><b>" + esc(x[1]) + "</b>" + (x[2] ? "<small>" + esc(x[2]) + "</small>" : "") + "</div>"; }).join("") + "</section>";
    }
    function trow(t, sub) { return '<li><button data-task="' + esc(t.id) + '"><time>' + esc(t.done ? "done" : t.date ? dm(t.date) : "no date") + '</time><span><b class="' + (t.done ? "dn" : "") + '">' + esc(t.title) + "</b>" + (sub ? "<small>" + esc(sub) + "</small>" : "") + "</span><em>" + (t.done ? "done" : "open") + "</em></button></li>"; }
    function overview(D) {
      var t = D.task, lines = [];
      var row = function (k, v) { lines.push('<div class="pp-lead"><span class="pp-label">' + esc(k) + "</span><i></i><span>" + esc(v) + "</span></div>"); };
      row("Kind", (KIND.filter(function (k) { return k[0] === t.kind; })[0] || KIND[0])[1]);
      row("Priority", t.priority || "—");
      row("Date", t.someday ? "Someday" : t.date ? wdmy(t.date) : "No date");
      row("Start", t.time || "—");
      row("Minutes", t.dur ? t.dur + (t.durSource === "default" ? " (default)" : "") : "—");
      if (t.done) row("Done on", t.doneAt ? wdmy(t.doneAt) : "—");
      row("Repeats", t.recurrenceText || (t.recurrence ? t.recurrence : "No"));
      row("Remind me", (t.reminders || []).length ? REM.filter(function (r) { return t.reminders.indexOf(r[0]) >= 0; }).map(function (r) { return r[1]; }).join(", ") + (t.muted ? " · muted" : "") : t.muted ? "Muted" : "No reminders");
      row("Place", t.location || "—");
      row("People", (t.people || []).map(function (p) { return p.name; }).join(", ") || "—");
      row("Decision", t.isDecision ? "Yes, weighed on the plan page" : "No");
      row("Added", (t.createdAt ? dm(t.createdAt) : "—") + (t.source && t.source !== "me" ? " by " + t.source : ""));
      var wait = P.statusOf(t) === "waiting" ? '<div class="card tk-wait"><p class="pp-rule">Waiting</p><p>' + esc(P.waitText(t, D.today)) + '</p><p class="q">Counts against Admin and shows in What needs me once it has waited longer than the days set in Settings.</p></div>' : "";
      var proj = t.project ? '<div class="card tk-parent"><p class="pp-rule">Project</p><button class="link tk-pt" data-project="' + esc(t.project.id) + '">' + esc(t.project.title) + "</button>" + bar(t.project.status === "done" ? 100 : t.project.progress, t.project.status === "done" ? "Complete" : (t.project.done || 0) + " of " + (t.project.total || 0) + " tasks done") + "</div>" : "";
      var goal = t.goal ? '<div class="card tk-parent"><p class="pp-rule">Goal</p><button class="link tk-pt" data-goal="' + esc(t.goal.id) + '">' + esc(t.goal.title) + "</button>" + (t.goal.progress != null ? bar(t.goal.progress, t.goal.progress + " %") : "") + "</div>" : "";
      var deps = '<div class="card"><p class="pp-rule">Waits for <i>' + D.waitsFor.length + "</i></p>" + (D.waitsFor.length ? '<ul class="rows">' + D.waitsFor.map(function (x) { return trow(x, x.hard === false ? "can start before" : "must be done first"); }).join("") + "</ul>" : '<p class="none">Nothing has to happen first.</p>') +
        '<p class="pp-rule" style="margin-top:14px">Needed by <i>' + D.neededBy.length + "</i></p>" + (D.neededBy.length ? '<ul class="rows">' + D.neededBy.map(function (x) { return trow(x); }).join("") + "</ul>" : '<p class="none">No other task waits for this one.</p>') + "</div>";
      return '<div class="two"><div class="card tk-details"><p class="pp-rule">Details</p><div class="tk-lines">' + lines.join("") + "</div></div><div class=\"tk-side\">" + wait + proj + goal + deps + "</div></div>";
    }
    function bar(pct, label) { var v = Math.max(0, Math.min(100, pct == null ? 0 : pct)); return '<div class="pbar" role="img" aria-label="' + esc(label) + '"><span style="width:' + v + '%"></span></div><p class="q">' + esc(label) + "</p>"; }
    function linked(D) {
      var t = D.task, from = D.linkedFrom || [];
      var lst = function (title, list, row, empty) { return "<h3>" + title + " <i>" + list.length + "</i></h3>" + (list.length ? '<ul class="rows">' + list.map(row).join("") + "</ul>" : '<p class="none">' + empty + "</p>"); };
      var src = t.project ? "on the project" : "";
      return lst("Linked to this task", from, function (l) { return '<li><button data-' + esc(l.kind) + '="' + esc(l.id) + '"><time>' + esc(l.kind) + "</time><span><b>" + esc(l.title) + "</b></span><em>open</em></button></li>"; }, "Nothing links to this task yet. A project, goal or person can link to it through Claude.") +
        lst("Emails " + (src ? '<span class="q">' + src + "</span>" : ""), D.emails || [], function (e) { return '<li><button data-mail="' + esc(e.thread_key || "") + '"><time>' + esc(e.date ? dm(e.date) : "—") + "</time><span><b>" + esc(e.subject) + "</b><small>" + esc(e.from || "") + "</small></span><em>email</em></button></li>"; }, t.project ? "No emails linked to the project." : "Emails are linked to a project or goal; this task has none.") +
        lst("Documents " + (src ? '<span class="q">' + src + "</span>" : ""), D.documents || [], function (d) { return '<li><button data-doc="' + esc(d.id) + '"><time>' + esc(d.date ? dm(d.date) : "—") + "</time><span><b>" + esc(d.title) + "</b><small>" + esc(d.type || "document") + "</small></span><em>open</em></button></li>"; }, t.project ? "No documents linked to the project." : "Documents are linked to a project or goal; this task has none.") +
        lst("Transactions " + (src ? '<span class="q">' + src + "</span>" : ""), D.transactions || [], function (x) { return '<li><button data-tx="' + esc(x.id) + '"><time>' + esc(x.date ? dm(x.date) : "—") + "</time><span><b>" + esc(x.title) + "</b><small>" + esc(x.account || "") + "</small></span><em>money</em></button></li>"; }, t.project ? "No transactions linked to the project." : "Transactions are linked to a project; this task has none.");
    }
    function notes(D) {
      return '<div class="sh"><h3>Notes</h3><span class="q" aria-live="polite">' + esc(S.noteState) + '</span></div><label class="tk-note"><span class="pp-sr">Notes for this task</span><textarea data-notes rows="12" placeholder="Anything about this task. Markdown works: # heading, - list, **bold**.">' + esc(D.task.notes || "") + "</textarea></label><p class=\"q\">Saved as you type.</p>";
    }
    function history(D) {
      return "<h3>History <i>" + (D.history || []).length + "</i></h3>" + ((D.history || []).length ? '<ul class="rows tk-hist">' + D.history.map(function (h) { return '<li><div class="row"><span><b>' + esc(h) + "</b></span></div></li>"; }).join("") + "</ul>" : '<p class="none">No changes recorded yet.</p>');
    }
    function editHTML(D) {
      var t = D.task, v = function (x) { return esc(x == null ? "" : x); }, st = P.statusOf(t), O = D.options || {};
      var rep = REPEATS.slice(); if (t.recurrence && !rep.some(function (r) { return r[0] === t.recurrence; })) rep.push([t.recurrence, t.recurrenceText || t.recurrence]);
      var parentVal = t.project ? "project:" + t.project.id : t.goal && t.parentType === "goal" ? "goal:" + t.goal.id : "";
      var parents = [["", "Not filed (loose)"]].concat((O.projects || []).map(function (p) { return ["project:" + p.id, "Project · " + p.title]; }), (O.goals || []).map(function (g) { return ["goal:" + g.id, "Goal · " + g.title]; }));
      return '<form class="card form" data-form="edit"><div class="sh"><h2>Edit task</h2><button type="button" class="btn sm ghost" data-act="edit">Cancel</button></div>' +
        '<div class="row"><label class="grow">Title<input name="title" value="' + v(t.title) + '" required maxlength="300"></label><label>Status<select name="status">' + opt([["open", "Open"], ["waiting", "Waiting"], ["done", "Done"]], st) + "</select></label>" +
        '<label>Kind<select name="kind">' + opt(KIND, t.kind || "task") + '</select></label><label>Priority<select name="priority">' + opt(PRIO.map(function (p) { return [p, p]; }), t.priority || "P2") + "</select></label></div>" +
        '<div class="row tk-waitrow"' + (st === "waiting" ? "" : " hidden") + '><label class="grow">Waiting on<input name="waitingOn" value="' + v(t.waitingOn) + '" placeholder="a person or a company" maxlength="160"></label><label>Since<input type="date" name="waitingSince" value="' + v(t.waitingSince ? String(t.waitingSince).slice(0, 10) : "") + '"></label></div>' +
        '<div class="row"><label>Date<input type="date" name="date" value="' + v(t.date) + '"></label><label>Start<input type="time" name="time" value="' + v(t.time) + '"></label><label>Minutes<input type="number" name="dur" min="0" step="5" value="' + v(t.durSource === "default" ? "" : t.dur) + '" placeholder="default"></label>' +
        '<label class="tk-doneon"' + (st === "done" ? "" : " hidden") + '>Done on<input type="date" name="doneAt" value="' + v(t.doneAt ? String(t.doneAt).slice(0, 10) : "") + '"></label><label class="tk-chk"><input type="checkbox" name="someday"' + (t.someday ? " checked" : "") + "> Someday</label></div>" +
        '<div class="row"><label>Pillar<select name="pillar">' + opt([["", "No pillar"]].concat(PILLARS.map(function (k) { return [k, PILLAR_NAME[k]]; })), t.pillar === "planner" ? "admin" : t.pillar || "") + '</select></label><label class="grow">Project or goal<select name="parent">' + opt(parents, parentVal) + "</select></label></div>" +
        '<fieldset class="pl"><legend>Also feeds</legend>' + PILLARS.filter(function (k) { return k !== t.pillar; }).map(function (k) { return '<label><input type="checkbox" name="sp" value="' + k + '"' + ((t.second || []).indexOf(k) >= 0 ? " checked" : "") + "><span>" + PILLAR_NAME[k] + "</span></label>"; }).join("") + "</fieldset>" +
        '<div class="row"><label>Repeats<select name="recurrence">' + opt(rep, t.recurrence || "") + '</select></label><label class="grow">Place<input name="location" value="' + v(t.location) + '" maxlength="300" placeholder="an address or a place name"></label></div>' +
        '<fieldset class="pl"><legend>Remind me</legend>' + REM.map(function (r) { return '<label><input type="checkbox" name="rem" value="' + r[0] + '"' + ((t.reminders || []).indexOf(r[0]) >= 0 ? " checked" : "") + "><span>" + r[1] + "</span></label>"; }).join("") + '<label><input type="checkbox" name="muted"' + (t.muted ? " checked" : "") + "><span>Muted</span></label></fieldset>" +
        ((O.people || []).length ? '<fieldset class="pl tk-people"><legend>People</legend>' + O.people.map(function (p) { return '<label><input type="checkbox" name="pp" value="' + esc(p.id) + '"' + ((t.peopleIds || []).indexOf(p.id) >= 0 ? " checked" : "") + "><span>" + esc(p.name) + "</span></label>"; }).join("") + "</fieldset>" : "") +
        '<fieldset class="pl"><legend>Decision</legend><label><input type="checkbox" name="isDecision"' + (t.isDecision ? " checked" : "") + "><span>This is a decision: weigh the possible outcomes on its plan page</span></label></fieldset>" +
        '<div class="acts"><button class="btn pri">Save</button><button type="button" class="btn" data-act="edit">Cancel</button></div></form>';
    }
    function draw() {
      var D = S.data; if (!D || !D.task) { wrap.innerHTML = '<p class="none" style="padding:40px 0">That task is not here any more. It may be archived. <button class="link" data-act="back">Back</button></p>'; return; }
      var t = D.task; wk.setAttribute("style", areaVars(t.pillar || "none"));
      var tabs = '<nav class="tabs" role="tablist">' + TABS.map(function (x) { var n = x[0] === "linked" ? (D.linkedFrom || []).length + (D.emails || []).length + (D.documents || []).length + (D.transactions || []).length : x[0] === "history" ? (D.history || []).length : null; return '<button role="tab" data-tab="' + x[0] + '" aria-selected="' + (S.tab === x[0]) + '" class="' + (S.tab === x[0] ? "on" : "") + '">' + x[1] + (n ? " <i>" + n + "</i>" : "") + "</button>"; }).join("") + "</nav>";
      var body = S.tab === "linked" ? linked(D) : S.tab === "notes" ? notes(D) : S.tab === "history" ? history(D) : overview(D);
      wrap.innerHTML = head(D) + (S.msg ? '<p class="msg" role="status">' + esc(S.msg) + "</p>" : "") + (S.edit ? editHTML(D) : "") + info(D) + tabs + '<section class="card tab" role="tabpanel">' + body + "</section>";
    }
    function saveNow(patch, msg) {
      if (S.busy) return Promise.resolve(); S.busy = true;
      return call("onSave", S.id, patch).then(function (r) { S.busy = false; if (r === false) return; S.msg = msg || ""; S.edit = false; return load(true); }, function (e) { S.busy = false; S.msg = (e && e.message) || "That could not be saved."; draw(); });
    }
    function readForm(f) {
      var g = function (n) { var el = f.elements[n]; return el ? el.value : undefined; }, t = S.data.task, p = {};
      var title = (g("title") || "").trim(); if (title && title !== t.title) p.title = title;
      var st = g("status"); if (st !== P.statusOf(t)) p.status = st;
      if (st === "waiting") { p.waitingOn = (g("waitingOn") || "").trim() || null; p.waitingSince = g("waitingSince") || null; }
      if (st === "done" && g("doneAt") && g("doneAt") !== String(t.doneAt || "").slice(0, 10)) p.doneAt = g("doneAt");
      ["kind", "priority", "recurrence"].forEach(function (k) { if ((g(k) || "") !== (t[k] || "")) p[k] = g(k) || null; });
      if ((g("date") || "") !== (t.date || "")) p.date = g("date") || null;
      if ((g("time") || "") !== (t.time || "")) p.time = g("time") || null;
      var dur = g("dur") ? Math.max(0, Math.round(+g("dur"))) : null; if (dur !== (t.durSource === "default" ? null : t.dur || null)) p.dur = dur;
      var sd = !!f.elements.someday.checked; if (sd !== !!t.someday) p.someday = sd;
      var pil = g("pillar") || null; if (pil !== (t.pillar === "planner" ? "admin" : t.pillar || null)) p.pillar = pil;
      var par = g("parent") || "", cur = t.project ? "project:" + t.project.id : t.goal && t.parentType === "goal" ? "goal:" + t.goal.id : ""; if (par !== cur) p.parent = par;
      var sp = [].slice.call(f.querySelectorAll('input[name="sp"]:checked')).map(function (x) { return x.value; }).filter(function (k) { return k !== pil; }); if (sp.slice().sort().join() !== (t.second || []).slice().sort().join()) p.second = sp;
      var loc = (g("location") || "").trim(); if (loc !== (t.location || "")) p.location = loc;
      var rem = [].slice.call(f.querySelectorAll('input[name="rem"]:checked')).map(function (x) { return +x.value; }); if (rem.slice().sort().join() !== (t.reminders || []).slice().sort().join()) p.reminders = rem;
      var mu = !!f.elements.muted.checked; if (mu !== !!t.muted) p.muted = mu;
      var pp = [].slice.call(f.querySelectorAll('input[name="pp"]:checked')).map(function (x) { return x.value; }); if (f.querySelector('input[name="pp"]') && pp.slice().sort().join() !== (t.peopleIds || []).slice().sort().join()) p.people = pp;
      var dec = !!f.elements.isDecision.checked; if (dec !== !!t.isDecision) p.isDecision = dec;
      return p;
    }

    root.addEventListener("click", function (e) {
      var b = e.target.closest("button,[data-tab]"); if (!b || !root.contains(b)) return;
      var d = b.dataset;
      if (d.tab) { S.tab = d.tab; draw(); var tb = root.querySelector('[data-tab="' + d.tab + '"]'); if (tb) tb.focus(); return; }
      if (d.act === "back") return void call("onBack");
      if (d.act === "edit") { e.preventDefault(); S.edit = !S.edit; S.msg = ""; draw(); if (S.edit) { var fi = root.querySelector('[data-form="edit"] input[name="title"]'); if (fi) fi.focus(); } return; }
      if (d.act === "done") { var t = S.data.task; return void saveNow({ status: P.statusOf(t) === "done" ? (t.status === "waiting" ? "waiting" : "open") : "done" }, P.statusOf(t) === "done" ? "Marked not done." : "Done."); }   // not done: back to waiting if it was waiting
      if (d.act === "plan") return void call("onPlan", S.id);
      if (d.act === "archive") return void call("onArchive", S.id).then(function (r) { if (r !== false) call("onBack"); });
      if (d.project) return void call("onOpenProject", d.project);
      if (d.goal) return void call("onOpenGoal", d.goal);
      if (d.task) { if (d.task === S.id) return; S.id = d.task; return void load(); }
      if (d.mail !== undefined) return void call("onOpenEmail", d.mail);
      if (d.doc || d.document) return void call("onOpenDoc", d.doc || d.document);
      if (d.tx || d.transaction) return void call("onOpenTx", d.tx || d.transaction);
      if (d.person) return void call("onOpenPerson", d.person);
      if (d.email) return void call("onOpenEmail", d.email);
      if (d.note) return void call("onOpenNote", d.note);
      if (d.event) return void call("onOpenTask", d.event);
    });
    root.addEventListener("change", function (e) {
      var f = e.target.form; if (!f || f.dataset.form !== "edit") return;
      if (e.target.name === "status") { f.querySelector(".tk-waitrow").hidden = e.target.value !== "waiting"; f.querySelector(".tk-doneon").hidden = e.target.value !== "done"; }
    });
    root.addEventListener("submit", function (e) {
      var f = e.target; if (f.dataset.form !== "edit") return; e.preventDefault();
      var p = readForm(f); if (!Object.keys(p).length) { S.edit = false; S.msg = "Nothing changed."; draw(); return; }
      saveNow(p, "Saved.");
    });
    root.addEventListener("input", function (e) {
      if (!e.target.hasAttribute("data-notes")) return;
      var v = e.target.value; S.data.task.notes = v; S.noteState = "…"; var lab = root.querySelector(".sh .q"); if (lab) lab.textContent = "…";
      clearTimeout(S.noteTimer);
      S.noteTimer = setTimeout(function () { call("onSave", S.id, { notes: v }, { quiet: true }).then(function () { S.noteState = "saved"; var l = root.querySelector(".sh .q"); if (l) l.textContent = "saved"; }, function () { S.noteState = "not saved, try again"; var l = root.querySelector(".sh .q"); if (l) l.textContent = S.noteState; }); }, 800);
    });
    load();
    return {
      update: function (o2) { o2 = o2 || {}; if (o2.theme) { S.theme = o2.theme; wk.setAttribute("data-theme", o2.theme); } if (o2.backLabel !== undefined) o.backLabel = o2.backLabel; if (o2.id && o2.id !== S.id) { S.id = o2.id; return load(); } if (o2.refresh) return load(true); return Promise.resolve(); },
      state: function () { return S; },
      destroy: function () { clearTimeout(S.noteTimer); root.innerHTML = ""; }
    };
  };
})();
