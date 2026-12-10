/* Work (Planner V2): the mind map (a slim strip, then goals, projects and task cards on a canvas, loose tasks in a tray:
   work/map.js) and the standard project template (header with the project icon and goal badge, info bar, five tabs). Every number comes from PPWork
   (supabase/functions/_shared/work.js), the same code the connector uses. The page draws; every save goes through
   the callbacks the host passes in. Google work: titles, dates and status only, never amounts.
   Notes are read-only here: nothing is written to the journal from this page. */
(function () {
  var W = window.PPWork, P = window.PPWorkPage = {};
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var dt = function (s) { return new Date(String(s).slice(0, 10) + "T12:00:00"); };
  var dm = function (s) { return s ? dt(s).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "—"; };
  var dmy = function (s) { return s ? dt(s).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—"; };
  var wdm = function (s) { return s ? dt(s).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }) : "—"; };
  var rel = function (s, today) { if (!s) return ""; var n = Math.round((dt(s) - dt(today)) / 864e5); return n === 0 ? "today" : n === 1 ? "tomorrow" : n === -1 ? "yesterday" : n < 0 ? -n + " days ago" : n < 7 ? "in " + n + " days" : ""; };
  var TABS = [["overview", "Overview"], ["tasks", "Tasks"], ["comm", "Communication"], ["docs", "Documents"], ["notes", "Notes"]];
  var PILLAR_NAME = { health: "Health", money: "Money", time: "Time", work: "Work", people: "People", spirit: "Spirit", admin: "Admin", planner: "Admin", skills: "Skills" };
  var PILLAR_TOKEN = { health: "health", money: "task", time: "work", work: "work", people: "people", spirit: "spirit", skills: "growth" };
  var chip = function (k) { return '<span class="pchip" style="--c:var(--area-' + (PILLAR_TOKEN[k] || "none") + ');--cs:var(--area-' + (PILLAR_TOKEN[k] || "none") + '-soft)">' + esc(PILLAR_NAME[k] || k) + "</span>"; };
  var status = function (s) { return '<span class="st st-' + esc(s) + '">' + esc(W.STATUS_NAME[s] || s) + "</span>"; };

  /* V2.9.5: the last Tree / Timeline / Week choice, this browser only */
  function viewSaved() { try { var v = localStorage.getItem("pp.work.view"); return v === "timeline" || v === "week" ? v : null; } catch (e) { return null; } }
  function viewSave(v) { try { localStorage.setItem("pp.work.view", v); } catch (e) { /* this browser only */ } }
  P.mount = function (host, o) {
    o = o || {};
    var root = host.shadowRoot || host.attachShadow({ mode: "open" }), theme = o.theme || "light";
    var S = { wview: viewSaved(), wkOf: null, wkNoDate: false, raw: null, view: o.project ? "project" : "overview", id: o.project || null, tab: o.tab || "overview", msg: "", edit: false, fields: false, finder: null, unblur: false, err: "", toast: null, picker: false };
    var ui = o.uiBase || "shared/ui/", q = o.ver ? "?v=" + o.ver : "", map = null;
    if (!document.getElementById("ppuiFonts")) { var fl = document.createElement("link"); fl.id = "ppuiFonts"; fl.rel = "stylesheet"; fl.href = ui + "fonts.css" + q; document.head.appendChild(fl); }
    root.innerHTML = (o.areasCss ? '<link rel="stylesheet" href="' + esc(o.areasCss) + '">' : "") + '<link rel="stylesheet" href="' + ui + 'tokens.css' + q + '"><link rel="stylesheet" href="' + ui + 'components.css' + q + '"><link rel="stylesheet" href="' + esc(o.treeCss || "shared/tree.css") + '"><link rel="stylesheet" href="' + esc(o.css || "work/work.css") + '"><div class="wk ppui" data-theme="' + theme + '"><div class="wrap"><p class="none" style="padding:40px 0">Reading your work…</p></div></div><div class="wk-toast" role="status" hidden></div>';
    var wk = root.querySelector(".wk"), $ = function (q) { return root.querySelector(q); };
    var call = function (name) { var a = [].slice.call(arguments, 1); return Promise.resolve(o[name] ? o[name].apply(null, a) : null); };

    /* ---------------- overview ---------------- */
    function mapPage() {
      var ov = W.overview(S.raw, S.raw.today, S.raw.hoursWeek), h = S.raw.hoursWeek, d14 = ov.strip.deadlines_14_days, m = ov.sides[1] ? ov.sides[1].money : null;
      var hours = S.raw.workHoursSet && h ? '<b>' + String(h.done).replace(".", ",") + ' h</b><small>' + (h.planned ? String(h.planned).replace(".", ",") + " h more planned" : "nothing more planned") + "</small>" : '<b>—</b><button type="button" class="pp-btn br sm" data-act="myweek">Set work hours</button>';
      var chips = d14.length ? d14.map(function (d) { return '<button type="button" class="pp-chip wk-dchip" data-fly="' + esc(d.project_id) + '" title="' + esc(wdm(d.date) + ": " + (d.kind === "project due" ? d.project + " due" : d.title + " (" + d.project + ")")) + '"><time>' + esc(dm(d.date)) + "</time> " + esc(d.kind === "project due" ? d.project : d.title) + "</button>"; }).join("") : '<span class="none">none</span>';
      var money = m ? '<b class="' + (m.earned == null || S.unblur ? "" : "blur") + '"' + (m.earned == null ? "" : ' data-blur="1" tabindex="0" role="button" aria-label="Income hidden: show"') + ">" + esc(m.earned == null ? "—" : Math.round(m.earned).toLocaleString("de-DE") + " €") + "</b><small>" + (m.open_invoices.length ? m.open_invoices.length + (m.open_invoices.length === 1 ? " open invoice" : " open invoices") + (m.open_invoices[0].due_on ? ", next " + (m.open_invoices[0].due_about ? "~" : "") + esc(dm(m.open_invoices[0].due_on)) : "") : "no open invoice") + "</small>" : '<b>—</b>';
      return '<header class="wk-strip"><h1 class="wk-t" tabindex="-1">Work</h1>' + '<div class="pp-tabs wk-views" role="group" aria-label="View"><button type="button" class="pp-tab" data-wview="tree" aria-pressed="' + (!S.wview || S.wview === "tree") + '">Tree</button><button type="button" class="pp-tab" data-wview="timeline" aria-pressed="' + (S.wview === "timeline") + '">Timeline</button><button type="button" class="pp-tab" data-wview="week" aria-pressed="' + (S.wview === "week") + '">Week</button></div>' + '<div class="wk-s"><span class="lab">Hours on work this week</span>' + hours + '</div><div class="wk-s wk-dl"><span class="lab">Deadlines, next 14 days</span><div class="wk-chips">' + chips + '</div></div><div class="wk-s"><span class="lab">' + esc((ov.sides[1] && ov.sides[1].name) || "Side work") + ' income · from Money</span>' + money + '</div><button type="button" class="pp-btn br sm" data-act="new-project" data-side="">+ Project</button></header>' +
        (S.form ? formHTML() : "") +
        (S.wview === "week" ? '<div id="wmap" class="wk-map is-week">' + weekHTML() + "</div>" : '<div id="wmap" class="wk-map' + (S.wview === "timeline" ? " is-gantt" : "") + '"></div>' + (S.wview === "timeline" ? "" : '<div class="wk-loosewrap"></div>'));
    }
    /* V2.9.5: Week. Seven days Monday to Sunday (PPWork.week, the same as get_work view "week"): today marked, days
       outside the work days muted (their tasks still shown), an overdue strip on top, the tasks without a date folded
       at the bottom, a count under each day and for the week. A box ticks a task; its title opens the task editor.
       Google work: titles, dates and status only. */
    function weekHTML() {
      var o2 = S.raw.workDays ? { workDays: S.raw.workDays, workStart: S.raw.workStart, workEnd: S.raw.workEnd } : {};
      var wk0 = W.week(S.raw, S.wkOf || S.raw.today, S.raw.today, o2);
      var trow = function (t, showDate) {
        return '<li class="wt' + (t.done ? " done" : "") + (t.overdue && !showDate ? " late" : "") + '"><input type="checkbox" class="wt-box" data-wtick="' + esc(t.id) + '"' + (t.done ? " checked" : "") + ' aria-label="' + esc((t.done ? "Done: " : "Tick off: ") + t.title) + '">' +
          '<button type="button" class="wt-t" data-task="' + esc(t.id) + '"><span class="wt-h">' + (showDate ? "<time>" + esc(wdm(t.date)) + "</time> " : "") + (t.time ? "<time>" + esc(t.time) + "</time> " : "") + "<b>" + esc(t.title) + "</b></span>" +
          '<span class="wt-m">' + (t.project ? "<small>" + esc(t.project) + "</small>" : "") + (t.side_name ? '<span class="wt-side">' + esc(t.side_name) + "</span>" : "") + (t.status === "waiting" ? '<small class="wt-w">waiting</small>' : "") + (t.someday ? "<small>someday</small>" : "") + "</span></button></li>";
      };
      var head = '<div class="ww-head"><div class="ww-nav"><button type="button" class="pp-btn icon" data-wk-move="-1" aria-label="Previous week">‹</button><h2 class="ww-range" aria-live="polite">' + esc(wk0.label) + '</h2><button type="button" class="pp-btn icon" data-wk-move="1" aria-label="Next week">›</button>' +
        '<button type="button" class="pp-btn br sm" data-wk-today' + (wk0.this_week ? " disabled" : "") + ">This week</button></div>" +
        '<p class="ww-sum"><b>' + esc(wk0.footer) + "</b>" + (wk0.work_hours ? ' <span class="q">· work days ' + esc(dayRange(wk0.work_days)) + " " + esc(wk0.work_hours) + "</span>" : "") + "</p></div>";
      var od = wk0.overdue.length ? '<section class="ww-od" aria-label="Overdue"><h3 class="lab">Overdue · ' + wk0.overdue.length + '</h3><ul class="ww-list">' + wk0.overdue.map(function (t) { return trow(t, true); }).join("") + "</ul></section>" : "";
      var days = '<div class="ww-days">' + wk0.days.map(function (d) {
        return '<section class="ww-day' + (d.today ? " today" : "") + (d.muted ? " muted" : "") + '" aria-label="' + esc(d.weekday_long + " " + d.day + " " + d.month + (d.today ? ", today" : "")) + '">' +
          '<header class="ww-dh"><span class="ww-wd">' + esc(d.weekday) + '</span><span class="ww-dn">' + d.day + "</span>" + (d.today ? '<span class="ww-now">today</span>' : "") + "</header>" +
          (d.tasks.length ? '<ul class="ww-list">' + d.tasks.map(function (t) { return trow(t, false); }).join("") + "</ul>" : '<p class="ww-none">—</p>') +
          '<footer class="ww-ft">' + esc(d.footer) + "</footer></section>";
      }).join("") + "</div>";
      var nd = wk0.no_date.count ? '<details class="ww-nd"' + (S.wkNoDate ? " open" : "") + '><summary><span class="lab">No date · ' + wk0.no_date.count + '</span></summary><ul class="ww-list">' + wk0.no_date.tasks.map(function (t) { return trow(t, false); }).join("") + "</ul></details>" : "";
      return '<div class="ww">' + head + od + days + nd + "</div>";
    }
    function dayRange(ds) { var N = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], a = ds.slice().sort(), run = a.every(function (x, i) { return i === 0 || x === a[i - 1] + 1; }); return run && a.length > 1 ? N[a[0] - 1] + "–" + N[a[a.length - 1] - 1] : a.map(function (x) { return N[x - 1]; }).join(", "); }
    function overview() {
      var ov = W.overview(S.raw, S.raw.today, S.raw.hoursWeek), T = S.raw.today;
      var sideHTML = function (s) {
        var cards = s.projects.map(function (c) {
          return '<li><button class="pcard" data-project="' + esc(c.id) + '"><span class="ph">' + status(c.status) + (c.overdue_tasks ? '<span class="late">' + c.overdue_tasks + " overdue</span>" : "") + "</span><b>" + esc(c.title) + '</b><span class="pm"><span>' +
            (c.next_deadline ? "Next: " + esc(dm(c.next_deadline.date)) + (c.next_deadline.kind === "project due" ? "" : " · " + esc(c.next_deadline.title)) : "No deadline set") + "</span><span>" + (c.open_tasks ? c.open_tasks + (c.open_tasks === 1 ? " open task" : " open tasks") : "no open tasks") + "</span></span></button></li>";
        }).join("");
        var dls = s.deadlines.slice(0, 6).map(function (d) { return '<li><button data-project="' + esc(d.project_id) + '"><time>' + esc(wdm(d.date)) + "</time><span><b>" + esc(d.kind === "project due" ? d.project : d.title) + "</b><small>" + esc(d.kind === "project due" ? "project due" : d.kind + " · " + d.project) + "</small></span><em>" + esc(rel(d.date, T)) + "</em></button></li>"; }).join("");
        var tw = s.tasks_this_week.map(function (t) { return '<li><button data-task="' + esc(t.id) + '"><time>' + esc(wdm(t.date)) + "</time><span><b>" + esc(t.title) + "</b><small>" + esc(t.project || "no project") + (t.waiting ? " · waiting" : "") + "</small></span>" + (t.overdue ? '<em class="late">overdue</em>' : "") + "</button></li>"; }).join("");
        var money = "";
        if (s.key === "ardform") {
          var m = s.money, inv = m.open_invoices.map(function (i) { return '<li><button data-project="' + esc(i.project_id) + '"><time>' + esc(i.due_on ? (i.due_about ? "~" : "") + dm(i.due_on) : "—") + "</time><span><b>" + esc(i.title) + "</b><small>" + esc(i.client || i.project) + '</small></span><em class="' + (i.amount == null ? "" : "blur") + '"' + (i.amount == null ? "" : ' data-blur="1"') + ">" + esc(i.amount == null ? "amount not entered" : Math.round(i.amount).toLocaleString("de-DE") + " €") + "</em></button></li>"; }).join("");
          money = '<section class="sub"><h3>Income and open invoices <span class="q">from Money</span></h3><p class="kv"><span>Income linked to projects</span><b class="' + (m.earned == null ? "" : "blur") + '"' + (m.earned == null ? "" : ' data-blur="1"') + ">" + esc(m.earned == null ? "—" : Math.round(m.earned).toLocaleString("de-DE") + " €") + "</b></p>" +
            (inv ? '<ul class="rows">' + inv + "</ul>" : '<p class="none">No open invoice.</p>') + "</section>";
        }
        return '<section class="side" data-side="' + s.key + '"><header class="sh"><div><p class="eyebrow">' + esc(s.name) + '</p>' + (s.about ? '<p class="about">' + esc(s.about) + '</p>' : '') + '</div><button class="btn sm" data-act="new-project" data-side="' + s.key + '">+ Project</button></header>' +
          (cards ? '<ul class="cards">' + cards + "</ul>" : '<p class="none">No active project on this side.</p>') +
          '<section class="sub"><h3>Next deadlines</h3>' + (dls ? '<ul class="rows">' + dls + "</ul>" : '<p class="none">No deadline ahead.</p>') + "</section>" +
          '<section class="sub"><h3>Due this week</h3>' + (tw ? '<ul class="rows">' + tw + "</ul>" : '<p class="none">Nothing due this week.</p>') + (s.overdue ? '<p class="q">' + s.overdue + " older " + (s.overdue === 1 ? "task is" : "tasks are") + " still open.</p>" : "") + "</section>" + money + "</section>";
      };
      var h = ov.strip.hours_this_week, d14 = ov.strip.deadlines_14_days;
      var strip = '<section class="strip card"><div class="stat"><span class="lab">Hours on work this week</span><b>' + (h && h.done != null ? String(h.done).replace(".", ",") + " h" : "—") + "</b><small>" + (h ? (h.planned ? String(h.planned).replace(".", ",") + " h more planned" : "nothing more planned") + (h.default_hours ? " · " + String(h.default_hours).replace(".", ",") + " h from default durations" : "") : "from Time") + "</small></div>" +
        '<div class="d14"><span class="lab">Deadlines in the next 14 days</span>' + (d14.length ? '<ul class="tl14">' + d14.map(function (d) { return '<li data-side="' + esc(d.side) + '"><button data-project="' + esc(d.project_id) + '"><time>' + esc(wdm(d.date)) + "</time><b>" + esc(d.kind === "project due" ? d.project : d.title) + "</b><small>" + esc(d.side_name) + "</small></button></li>"; }).join("") + "</ul>" : '<p class="none">None.</p>') + "</div></section>";
      return '<header class="top"><div><p class="eyebrow ar">Pillar</p><h1>Work</h1><p class="subt">Google and ArdForm Geo. Every project opens in the same template.</p></div><div class="statbox"><span class="v">—</span><span class="lab">the Work stat</span><span class="tag">coming</span></div></header>' +
        (S.msg ? '<p class="msg" role="status">' + esc(S.msg) + "</p>" : "") + '<div class="sides">' + ov.sides.map(sideHTML).join("") + "</div>" + strip + (S.form ? formHTML() : "");
    }

    /* ---------------- the project template ---------------- */
    function project() {
      var M = W.project(S.raw, S.id, S.raw.today); if (!M) return '<p class="none">That project is not here any more. <button class="link" data-act="back">Back to Work</button></p>';
      var H = M.header;
      var I = window.PPWorkIcons, praw = (S.raw.projects || []).filter(function (x) { return x.id === H.id; })[0] || {}, graw = H.goal ? (S.raw.goals || []).filter(function (x) { return x.id === H.goal.id; })[0] : null;
      var gi = graw ? W.map(S.raw, S.raw.today).goals.map(function (x) { return x.id; }).indexOf(graw.id) : 0, gcol = W.colours(S.raw).projects[H.id] || (graw ? I.colourOf(graw, Math.max(0, gi)) : "var(--ui-accent)"), gcolT = gcol;   // V2.9.2: the project's own shade
      // an admin project (Planner pillar, 3 Dec) opens in the same template, in Planner purple, with a way back to the Planner
      S.isPlanner = /^(admin|planner)$/.test(praw.pillar || "") || (!praw.pillar && !!graw && /^(admin|planner)$/.test(graw.pillar || "")); if (S.isPlanner) gcolT = "var(--area-admin)";
      var head = '<header class="phead wk-ph" style="--g:' + gcolT + '"><span class="wk-band" aria-hidden="true"></span><button class="pp-btn br sm back" data-act="' + (S.isPlanner ? "back-planner" : "back") + '">' + (S.isPlanner ? "Admin" : "Work") + '</button><div class="wk-phrow"><button type="button" class="wk-picon" data-act="picker" aria-expanded="' + S.picker + '" aria-label="Change the project icon" title="Change the project icon">' + I.projectIcon(praw, S.raw.iconUrls) + '</button>' + (S.picker ? I.picker("project", H.id, praw.map_icon) : "") + '<div class="ptitle"><p class="eyebrow ar">' + (graw ? '<span class="wk-gb">' + I.badge(graw, S.raw.iconUrls) + "</span>" : "") + esc(H.side_name ? "Work · " + (H.goal ? H.goal.title : H.side_name) : PILLAR_NAME[H.pillar] || "Project") + '</p><h1 tabindex="-1">' + esc(H.title) + '</h1><p class="subt">' + status(H.status) +
        "<span>" + (H.start_date || H.end_date ? esc(dmy(H.start_date)) + " – " + esc(H.end_date ? dmy(H.end_date) : "open") : "No dates set") + "</span>" + (H.due ? "<span>due " + esc(dmy(H.due)) + "</span>" : "") +
        (H.second_pillars.length ? '<span class="also">also feeds ' + H.second_pillars.map(chip).join("") + "</span>" : "") + (H.goal ? '<span>goal: <button class="link" data-goal="' + esc(H.goal.id) + '">' + esc(H.goal.title) + "</button></span>" : "") + '</p></div><div class="acts">' + (o.onPlan ? '<button class="pp-btn br" data-act="plan">Plan</button>' : "") + '<button class="pp-btn br" data-act="edit">Edit</button></div></div></header>';
      var info = '<section class="info" aria-label="Info bar">' + M.info.map(function (f) { return '<div class="f" data-f="' + esc(f.key) + '"><span class="lab">' + esc(f.label) + '</span><b class="' + (f.blur && f.value != null && !S.unblur ? "blur" : "") + '"' + (f.blur && f.value != null ? ' data-blur="1"' : "") + ">" + esc(f.display) + "</b>" + (f.note || f.date ? "<small>" + esc((f.date ? dm(f.date) + " · " : "") + (f.note || "")) + "</small>" : "") + "</div>"; }).join("") +
        '<button class="btn sm ghost" data-act="fields" aria-expanded="' + S.fields + '">Choose fields</button></section>' + (S.fields ? fieldsHTML(M) : "");
      var tabs = '<nav class="tabs" role="tablist">' + TABS.map(function (t) { var n = t[0] === "tasks" ? M.tasks.open.length + M.tasks.waiting.length : t[0] === "comm" ? M.communication.emails.length : t[0] === "docs" ? M.documents.length : t[0] === "notes" ? M.notes.length : null; return '<button role="tab" data-tab="' + t[0] + '" aria-selected="' + (S.tab === t[0]) + '" class="' + (S.tab === t[0] ? "on" : "") + '">' + t[1] + (n ? " <i>" + n + "</i>" : "") + "</button>"; }).join("") + "</nav>";
      var body = S.tab === "tasks" ? tasksTab(M) : S.tab === "comm" ? commTab(M) : S.tab === "docs" ? docsTab(M) : S.tab === "notes" ? notesTab(M) : overviewTab(M);
      return head + (S.msg ? '<p class="msg" role="status">' + esc(S.msg) + "</p>" : "") + (S.edit ? editHTML(M) : "") + info + tabs + '<section class="card tab" role="tabpanel">' + body + "</section>";
    }
    function overviewTab(M) {
      var O = M.overview, T = S.raw.today, ms = O.milestones, pts = ms.map(function (m) { return { d: m.date, t: m.title, k: "milestone", past: m.past }; }).concat(O.deadlines.filter(function (d) { return d.kind !== "milestone"; }).map(function (d) { return { d: d.date, t: d.title, k: d.kind }; })).sort(function (p, q) { return p.d < q.d ? -1 : p.d > q.d ? 1 : 0; });
      var a = [O.start, T].concat(pts.map(function (x) { return x.d; })).filter(Boolean).sort()[0], b = [O.end, T].concat(pts.map(function (x) { return x.d; })).filter(Boolean).sort().pop();
      var span = Math.max(1, (dt(b) - dt(a)) / 864e5), x = function (d) { return Math.max(0, Math.min(100, (dt(d) - dt(a)) / 864e5 / span * 100)); };
      var line = pts.length || O.start || O.end ? '<div class="mtl" role="img" aria-label="Milestones and deadlines from ' + esc(dmy(a)) + " to " + esc(dmy(b)) + '"><div class="rail"></div><span class="now" style="left:' + x(T) + '%" title="today"></span>' +
        pts.map(function (p, i) { return '<span class="pt ' + esc(p.k.replace(" ", "-")) + (p.past ? " past" : "") + (x(p.d) > 55 ? " rt" : "") + '" style="left:' + x(p.d) + '%" title="' + esc(p.t + " · " + dmy(p.d)) + '"><i></i><em class="lv' + (i % 4) + '">' + esc(p.t) + "<small>" + esc(dm(p.d)) + "</small></em></span>"; }).join("") +
        '<span class="end l">' + esc(dm(a)) + '</span><span class="end r">' + esc(dm(b)) + "</span></div>" : '<p class="none">No milestones or dates yet. Add milestones through Claude, or set start and end under Edit.</p>';
      var links = O.key_links.length ? '<ul class="rows kl">' + O.key_links.map(function (l) { return '<li><a href="' + esc(/^https?:\/\//.test(l.url || "") ? l.url : "#") + '" target="_blank" rel="noopener"><span><b>' + esc(l.label || l.url) + "</b><small>" + esc(l.url) + "</small></span></a></li>"; }).join("") + "</ul>" : '<p class="none">No key links yet.</p>';
      var inv = M.invoices.length ? '<h3>Invoices</h3><ul class="rows">' + M.invoices.map(function (i) { return '<li><div class="row"><time>' + esc(i.due_on ? (i.due_about ? "~" : "") + dm(i.due_on) : "—") + "</time><span><b>" + esc(i.title) + "</b><small>" + esc(i.status) + '</small></span><em class="' + (i.amount == null ? "" : "blur") + '"' + (i.amount == null ? "" : ' data-blur="1"') + ">" + esc(i.amount == null ? "amount not entered" : Math.round(i.amount).toLocaleString("de-DE") + " €") + "</em></div></li>"; }).join("") + "</ul>" : "";
      return cards3(M) + '<div class="two"><div><h3>Aim</h3><p class="' + (O.aim ? "" : "none") + '">' + esc(O.aim || "Not written yet.") + '</p><h3>Description</h3><p class="' + (O.summary ? "" : "none") + '">' + esc(O.summary || "Not written yet.") + "</p>" + inv + "</div><div><h3>Key links</h3>" + links + "</div></div><h3>Milestones</h3>" + line;
    }
    /* ---------------- the goal page (V2.1): the project template's look for a goal ----------------
       Header (badge, name, pillar, progress), an info bar (due, status, projects, open tasks), its projects as cards with
       their open tasks underneath, tasks under the goal with no project, linked notes and documents, the goal's own notes.
       Every field stays editable through [ Edit goal ] (the planner's goal form); the plan (Gantt) keeps its own page. */
    function goalPage() {
      var Mp = W.map(S.raw, S.raw.today), g = Mp.goals.filter(function (x) { return x.id === S.id; })[0], graw = (S.raw.goals || []).filter(function (x) { return x.id === S.id; })[0];
      if (!g || !graw) return '<p class="none">That goal is not here any more. <button class="link" data-act="back">Back to Work</button></p>';
      var I = window.PPWorkIcons, T = S.raw.today, col = W.colours(S.raw).goals[graw.id] || I.colourOf(graw, Math.max(0, g.index)), colT = col;   // V2.9.2: the goal's shade, as in the tree
      var all = g.projects.concat(g.done), openN = g.tasks.length + g.projects.reduce(function (s, p) { return s + p.open.length; }, 0);
      var doneN = g.doneTasks + all.reduce(function (s, p) { return s + p.doneTasks.length; }, 0), total = openN + doneN, pct = total ? Math.round(100 * doneN / total) : null;
      var late = g.tasks.concat([].concat.apply([], g.projects.map(function (p) { return p.open; }))).filter(function (t) { return t.overdue; }).length;
      var next = g.projects.map(function (p) { return p.deadline ? Object.assign({ project: p.title, pid: p.id }, p.deadline) : null; }).filter(Boolean).sort(function (a, b) { return a.date < b.date ? -1 : 1; })[0];
      var stName = !g.projects.length && g.done.length ? "Done" : g.projects.some(function (p) { return p.status === "active"; }) ? "Active" : g.projects.length ? "Waiting" : "No projects yet";
      var pillar = graw.pillar || (g.side ? "work" : null);
      var head = '<header class="phead wk-ph gp-head" style="--g:' + colT + '"><span class="wk-band" aria-hidden="true"></span><button class="pp-btn br sm back" data-act="back">← Back</button><div class="wk-phrow"><span class="wk-picon gp-badge" aria-hidden="true">' + I.badge(g, S.raw.iconUrls) + '</span><div class="ptitle"><p class="eyebrow ar">Goal' + (g.side ? " · " + esc(W.sideName(g.side) || "Work") : "") + '</p><h1 tabindex="-1">' + esc(g.title) + '</h1><p class="subt">' + (pillar ? chip(pillar) : "") +
        '<span class="gp-prog" role="img" aria-label="' + esc(pct == null ? "No tasks yet" : "Progress " + pct + " %, " + doneN + " of " + total + " tasks done") + '"><span class="gp-bar"><i style="width:' + (pct || 0) + '%"></i></span><b>' + (pct == null ? "no tasks yet" : pct + " %") + "</b>" + (total ? "<small>" + doneN + " of " + total + " tasks done</small>" : "") + "</span>" + (graw.score != null ? "<span>score " + esc(graw.score) + "</span>" : "") + "</p></div>" +
        '<div class="acts"><button class="pp-btn br" data-act="edit-goal">Edit goal</button><button class="pp-btn br" data-act="goal-plan">Plan</button></div></div></header>';
      var info = '<section class="info" aria-label="Info bar">' +
        '<div class="f"><span class="lab">Due</span><b>' + esc(graw.ongoing ? "Ongoing" : graw.due ? dmy(graw.due) : "—") + "</b>" + (graw.due && !graw.ongoing ? "<small>" + esc(rel(graw.due, T) || "") + "</small>" : "") + "</div>" +
        '<div class="f"><span class="lab">Status</span><b>' + esc(stName) + "</b><small>" + esc(next ? "next: " + dm(next.date) + " · " + (next.kind === "project due" ? next.project + " due" : next.title) : "no deadline ahead") + "</small></div>" +
        '<div class="f"><span class="lab">Projects</span><b>' + g.projects.length + "</b><small>" + (g.done.length ? g.done.length + " done" : "none done yet") + "</small></div>" +
        '<div class="f"><span class="lab">Open tasks</span><b>' + openN + "</b><small>" + (late ? late + " overdue" : "none overdue") + "</small></div></section>";
      var trow = function (t, done) { return '<li><button data-task="' + esc(t.id) + '"><time>' + esc(done ? "done" : t.date ? wdm(t.date) : "no date") + "</time><span><b" + (done ? ' class="dn"' : "") + ">" + esc(t.title) + "</b><small>" + esc(t.code + (t.status === "waiting" ? " · waiting" : "") + (t.minutes ? " · " + t.minutes + " min" : "")) + "</small></span>" + (t.overdue ? '<em class="late">overdue</em>' : "") + "</button></li>"; };
      var pcard = function (p) {
        var quiet = p.status !== "active";
        return '<li class="gp-p"><button class="pcard" data-project="' + esc(p.id) + '"><span class="ph">' + status(p.status) + (p.open.some(function (t) { return t.overdue; }) ? '<span class="late">overdue</span>' : "") + '</span><b><span class="gp-pi" aria-hidden="true">' + I.projectIcon(p, S.raw.iconUrls) + "</span>" + esc(p.title) + '</b><span class="pm"><span>' + (p.deadline && !quiet ? "Next: " + esc(dm(p.deadline.date)) + (p.deadline.kind === "project due" ? " (due)" : " · " + esc(p.deadline.title)) : quiet ? esc(W.STATUS_NAME[p.status] || p.status) : "No deadline set") + "</span><span>" + (p.open.length ? p.open.length + (p.open.length === 1 ? " open task" : " open tasks") : "no open tasks") + "</span></span></button>" +
          (p.open.length ? '<ul class="rows gp-tasks">' + p.open.map(function (t) { return trow(t); }).join("") + "</ul>" : "") + "</li>";
      };
      var projects = '<section class="card gp-sec" aria-label="Projects"><div class="sh"><h3>Projects <i>' + g.projects.length + "</i></h3>" + (g.side ? '<button class="btn sm" data-act="new-project" data-side="' + esc(g.side) + '">+ Project</button>' : "") + "</div>" + (S.form ? formHTML() : "") +
        (g.projects.length ? '<ul class="cards gp-cards">' + g.projects.map(pcard).join("") + "</ul>" : '<p class="none">No open project under this goal.</p>') +
        (g.done.length ? '<details class="gp-done"><summary>done (' + g.done.length + ")</summary>" + '<ul class="rows">' + g.done.map(function (p) { return '<li><button data-project="' + esc(p.id) + '"><time>done</time><span><b class="dn">' + esc(p.title) + "</b><small>" + p.doneTasks.length + " tasks done</small></span></button></li>"; }).join("") + "</ul></details>" : "") + "</section>";
      var loose = '<section class="card gp-sec" aria-label="Tasks under the goal"><div class="sh"><h3>Under the goal, no project <i>' + g.tasks.length + '</i></h3></div><form class="addrow" data-form="goaltask"><label class="grow"><span class="sr">New task under this goal</span><input name="title" placeholder="Add a task under this goal" maxlength="200" required></label><label><span class="sr">Date</span><input type="date" name="date"></label><button class="btn pri">Add</button></form>' +
        (g.tasks.length ? '<ul class="rows">' + g.tasks.map(function (t) { return trow(t); }).join("") + "</ul>" : '<p class="none">Nothing open directly under the goal.</p>') + "</section>";
      // linked notes and documents: the goal's own, then its projects'
      var pIds = all.map(function (p) { return p.id; }), pName = {}; all.forEach(function (p) { pName[p.id] = p.title; });
      var lk = (S.raw.links || []).filter(function (l) { return !l.archived_at && ((l.from_kind === "goal" && l.from_id === g.id) || (l.from_kind === "project" && pIds.indexOf(l.from_id) >= 0)); });
      var docs = []; lk.filter(function (l) { return l.to_kind === "document"; }).forEach(function (l) { var d = (S.raw.documents || []).filter(function (x) { return x.id === l.to_id && !x.archived_at; })[0]; if (d && !docs.some(function (x) { return x.d.id === d.id; })) docs.push({ d: d, via: l.from_kind === "goal" ? null : pName[l.from_id] }); });
      var nIds = lk.filter(function (l) { return l.to_kind === "note"; }).map(function (l) { return l.to_id; });
      var notes = (S.raw.notes || []).filter(function (n) { return nIds.indexOf(n.id) >= 0 || (n.linked_objects || []).some(function (o) { return o && (o.id === g.id || pIds.indexOf(o.id) >= 0); }); }).sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
      var linked = '<section class="card gp-sec two" aria-label="Linked notes and documents"><div><h3>Notes <i>' + notes.length + "</i></h3>" + (notes.length ? '<ul class="rows">' + notes.slice(0, 20).map(function (n) { var via = (n.linked_objects || []).filter(function (o) { return o && pIds.indexOf(o.id) >= 0; })[0]; return '<li><button data-note="' + esc(n.id) + '"><time>' + esc(dm(n.date)) + "</time><span><b>" + esc(n.title || String(n.text || "").split("\n")[0].slice(0, 80) || "Note") + "</b><small>" + esc(via ? "via " + pName[via.id] : "linked to the goal") + "</small></span></button></li>"; }).join("") + "</ul>" : '<p class="none">No note is linked to this goal or its projects.</p>') +
        '</div><div><h3>Documents <i>' + docs.length + "</i></h3>" + (docs.length ? '<ul class="rows">' + docs.map(function (x) { return '<li><button data-doc="' + esc(x.d.id) + '"><time>' + esc(dm(String(x.d.remote_modified_at || x.d.created_at || "").slice(0, 10))) + "</time><span><b>" + esc(x.d.title) + "</b><small>" + esc((x.d.type || "document") + (x.via ? " · via " + x.via : "")) + "</small></span></button></li>"; }).join("") + "</ul>" : '<p class="none">No document is linked to this goal or its projects.</p>') + "</div></section>";
      var own = graw.notes_md ? '<section class="card gp-sec" aria-label="The goal’s notes"><div class="sh"><h3>The goal’s notes</h3><button class="btn sm" data-act="goal-plan">Edit on the plan page</button></div><div class="gp-md">' + esc(String(graw.notes_md).slice(0, 1500)) + (String(graw.notes_md).length > 1500 ? "…" : "") + "</div></section>" : "";
      return '<div class="gp" style="--g:' + colT + '">' + head + (S.msg ? '<p class="msg" role="status">' + esc(S.msg) + "</p>" : "") + info + projects + loose + linked + own + "</div>";
    }
    function taskRow(t, done) { return '<li><button data-task="' + esc(t.id) + '"><time>' + esc(done && t.done_at ? "done " + dm(t.done_at) : t.date ? wdm(t.date) : "no date") + "</time><span><b" + (done ? ' class="dn"' : "") + ">" + esc(t.title) + "</b><small>" + esc((t.kind !== "task" ? t.kind + " · " : "") + (t.duration_minutes ? t.duration_minutes + " min" + (t.default_duration ? " (default)" : "") : "")) + "</small></span></button></li>"; }
    function tasksTab(M) {
      var T = M.tasks, grp = function (title, list, done, empty) { return "<h3>" + title + " <i>" + list.length + "</i></h3>" + (list.length ? '<ul class="rows">' + list.map(function (t) { return taskRow(t, done); }).join("") + "</ul>" : '<p class="none">' + empty + "</p>"); };
      return '<form class="addrow" data-form="task"><label class="grow"><span class="sr">New task</span><input name="title" placeholder="Add a task to this project" maxlength="200" required></label><label><span class="sr">Date</span><input type="date" name="date"></label><button class="btn pri">Add</button></form><p class="q">A task added here goes to Things (the Command Center), linked to this project.</p>' +
        grp("Open", T.open, false, "Nothing open.") + grp("Waiting", T.waiting, false, "Nothing waiting. A task whose title starts with “Waiting” shows here.") + grp("Done", T.done.slice(0, 15), true, "Nothing done yet.") +
        (T.events.length ? "<h3>Events <i>" + T.events.length + '</i></h3><ul class="rows">' + T.events.map(function (e) { return '<li><button data-task="' + esc(e.id) + '"><time>' + esc(wdm(e.date)) + "</time><span><b>" + esc(e.title) + "</b><small>" + esc(e.time || "") + "</small></span></button></li>"; }).join("") + "</ul>" : "");
    }
    function finder(kind) {
      var F = S.finder && S.finder.kind === kind ? S.finder : null; if (!F) return "";
      return '<div class="finder"><form data-form="find" data-kind="' + kind + '"><input name="q" value="' + esc(F.q || "") + '" placeholder="' + (kind === "email" ? "Search subject or sender" : "Search document titles") + '" aria-label="Search" autofocus><button class="btn sm">Search</button><button type="button" class="btn sm ghost" data-act="close-finder">Close</button></form>' +
        (F.busy ? '<p class="none">Searching…</p>' : F.results ? (F.results.length ? '<ul class="rows">' + F.results.map(function (r) { return '<li><button data-link="' + esc(r.id) + '" data-kind="' + kind + '"><time>' + esc(r.date ? dm(r.date) : "") + "</time><span><b>" + esc(r.title) + "</b><small>" + esc(r.sub || "") + '</small></span><em>' + (r.linked ? "linked" : "link") + "</em></button></li>"; }).join("") + "</ul>" : '<p class="none">Nothing found.</p>') : "") + "</div>";
    }
    function commTab(M) {
      var C = M.communication, warn = C.mail.filter(function (m) { return m.needs_reconnect; }).map(function (m) { return '<p class="warn" role="note"><b>' + esc(m.label) + " needs to be connected again.</b> " + esc(m.error ? m.error.replace(/[.!]?\s*$/, ".") : "") + " Last synced " + esc(m.last_sync_at ? dmy(m.last_sync_at) : "never") + ". Emails since then are not in the planner yet, so this list may be incomplete.</p>"; }).join("");
      return warn + '<div class="sh"><h3>Linked emails <i>' + C.emails.length + '</i></h3><button class="btn sm" data-act="find" data-kind="email">Link an email</button></div>' + finder("email") +
        (C.emails.length ? '<ul class="rows">' + C.emails.map(function (e) { return '<li><button data-mail="' + esc(e.thread_key || "") + '" data-mailid="' + esc(e.id) + '"><time>' + esc(e.date ? dm(e.date) : "—") + "</time><span><b>" + esc(e.subject) + "</b><small>" + esc((e.direction === "out" ? "to " : "") + (e.from || "")) + (e.has_attachments ? " · attachment" : "") + '</small></span></button><button class="link un" data-unlink="' + esc(e.id) + '" data-kind="email" aria-label="Unlink this email">unlink</button></li>'; }).join("") + "</ul>" : '<p class="none">No email is linked to this project yet. Link one by hand, or ask Claude to.</p>');
    }
    function docsTab(M) {
      return '<div class="sh"><h3>Documents in Knowledge <i>' + M.documents.length + '</i></h3><button class="btn sm" data-act="find" data-kind="document">Link a document</button></div>' + finder("document") +
        (M.documents.length ? '<ul class="rows">' + M.documents.map(function (d) { return '<li><button data-doc="' + esc(d.id) + '"><time>' + esc(d.date ? dm(d.date) : "") + "</time><span><b>" + esc(d.title) + "</b><small>" + esc((d.type || "document") + (d.from_email ? " · from an email" : "")) + '</small></span></button><button class="link un" data-unlink="' + esc(d.id) + '" data-kind="document" aria-label="Unlink this document">unlink</button></li>'; }).join("") + "</ul>" : '<p class="none">No document is linked yet. Email attachments land in Knowledge first; link them here.</p>');
    }
    /* V2.9.10: progress, goal and tasks as cards at the top of Overview. A done project is complete (100 %), whatever
       its tasks say. Tasks: open first (nearest date first), then done (newest first). */
    function cards3(M) {
      var H = M.header, T = M.tasks, done = H.status === "done", all = T.open.length + T.waiting.length + T.done.length, dn = T.done.length;
      var pct = done ? 100 : all ? Math.round(100 * dn / all) : 0;
      var bar = function (v, label) { return '<div class="pbar" role="img" aria-label="' + esc(label) + '"><span style="width:' + Math.max(0, Math.min(100, v)) + '%"></span></div>'; };
      var prog = '<div class="card"><p class="pp-rule">Progress</p><p class="big">' + pct + " %<small>" + esc(done ? "complete" : all ? dn + " of " + all + " tasks done" : "no tasks yet") + "</small></p>" + bar(pct, done ? "Complete" : pct + " percent of tasks done") + "</div>";
      var Mp = H.goal ? W.map(S.raw, S.raw.today) : null, G = Mp ? Mp.goals.filter(function (x) { return x.id === H.goal.id; })[0] : null, graw = H.goal ? (S.raw.goals || []).filter(function (x) { return x.id === H.goal.id; })[0] : null;
      // the goal's own score when it is scored another way (sleep, Net 0 …), else its tasks done, directly or through its projects
      var gp = null;
      if (graw && graw.score_mode && graw.score_mode !== "tasks" && graw.score != null) gp = Math.round(graw.score);
      else if (graw) { var gpids = (S.raw.projects || []).filter(function (x) { return x.goal_id === graw.id; }).map(function (x) { return x.id; }), gts = (S.raw.actions || []).filter(function (a) { return !a.archived_at && !a.recurrence && ((a.parent_type === "goal" && a.parent_id === graw.id) || (a.parent_type === "project" && gpids.indexOf(a.parent_id) >= 0)); }); gp = gts.length ? Math.round(100 * gts.filter(function (a) { return a.done; }).length / gts.length) : G && G.progress_pct != null ? G.progress_pct : null; }
      var goal = '<div class="card"><p class="pp-rule">Goal</p>' + (H.goal ? '<button class="link tk-pt" data-goal="' + esc(H.goal.id) + '">' + esc(H.goal.title) + "</button>" + (gp != null ? bar(gp, gp + " percent") + '<p class="q">' + gp + " % · " + esc(graw && graw.due ? "due " + dmy(graw.due) : "no due date") + "</p>" : "") : '<p class="none">Not under a goal. Choose one with Edit in Admin, or ask Claude.</p>') + "</div>";
      var open = T.open.concat(T.waiting).slice().sort(function (a, b) { return (a.date || "9999") < (b.date || "9999") ? -1 : (a.date || "9999") > (b.date || "9999") ? 1 : 0; });
      var shown = open.slice(0, 5), doneShown = T.done.slice(0, Math.max(0, 6 - shown.length));
      var tl = '<div class="card"><p class="pp-rule">Tasks <i>' + open.length + " open · " + dn + " done</i></p>" + (shown.length || doneShown.length ? '<ul class="rows">' + shown.map(function (t) { return taskRow(t, false); }).join("") + doneShown.map(function (t) { return taskRow(t, true); }).join("") + "</ul>" : '<p class="none">No tasks yet.</p>') +
        (all > shown.length + doneShown.length ? '<p class="q"><button class="link" data-tab="tasks">All ' + all + " tasks</button></p>" : "") + "</div>";
      return '<div class="wk-cards3">' + prog + goal + tl + "</div>";
    }
    function notesTab(M) {
      var praw = (S.raw.projects || []).filter(function (x) { return x.id === M.header.id; })[0] || {};
      var own = '<div class="sh"><h3>Project notes</h3><span class="q" data-pnote-state aria-live="polite"></span></div><label class="tk-note"><span class="sr">Notes for this project</span><textarea data-pnote rows="10" placeholder="Anything about this project. Markdown works: # heading, - list, **bold**.">' + esc(praw.notes_md || "") + "</textarea></label><p class=\"q\">Saved as you type.</p>";
      return own + '<h3>Notes you linked <i>' + M.notes.length + "</i></h3>" + (M.notes.length ? '<ul class="rows">' + M.notes.map(function (n) { return '<li><button data-note="' + esc(n.id) + '"><time>' + esc(dm(n.date)) + "</time><span><b>" + esc(n.title) + "</b><small>" + esc(n.type || "note") + "</small></span></button></li>"; }).join("") + "</ul>" : '<p class="none">No note is linked to this project.</p>') +
        '<p class="q">Read-only. Your journal stays yours: nothing is written to it from here. To link a note, tell Claude which one.</p>';
    }
    function fieldsHTML(M) {
      return '<form class="card fields" data-form="fields"><p class="lab">Fields in this project\'s info bar</p><div class="fl">' + W.FIELDS.filter(function (f) { return f.key !== "money" || M.money_allowed; }).map(function (f) { return '<label><input type="checkbox" name="f" value="' + f.key + '"' + (M.fields.indexOf(f.key) >= 0 ? " checked" : "") + "><span>" + esc(f.label) + "</span></label>"; }).join("") + "</div>" +
        (M.money_allowed ? "" : '<p class="q">Money is not offered for Google work.</p>') + '<div class="acts"><button class="btn pri sm">Save fields</button><button type="button" class="btn sm ghost" data-act="fields">Cancel</button></div></form>';
    }
    var PILLARS = ["health", "money", "time", "work", "people", "spirit", "skills"];
    function editHTML(M) {
      var H = M.header, O = M.overview, v = function (x) { return esc(x == null ? "" : x); };
      return '<form class="card form" data-form="edit"><div class="sh"><h2>Edit project</h2><button type="button" class="btn sm ghost" data-act="edit">Cancel</button></div>' +
        '<div class="row"><label class="grow">Name<input name="title" value="' + v(H.title) + '" required maxlength="160"></label><label>Status<select name="status">' + W.STATUS.map(function (s) { return '<option value="' + s + '"' + (H.status === s ? " selected" : "") + ">" + W.STATUS_NAME[s] + "</option>"; }).join("") + "</select></label>" +
        '<label>Side<select name="side"><option value="">Not Work</option>' + W.SIDES.map(function (s) { return '<option value="' + s.key + '"' + (H.side === s.key ? " selected" : "") + ">" + s.name + "</option>"; }).join("") + "</select></label></div>" +
        '<div class="row"><label>Start<input type="date" name="start_date" value="' + v(H.start_date) + '"></label><label>End<input type="date" name="end_date" value="' + v(H.end_date) + '"></label><label>Due<input type="date" name="due" value="' + v(H.due) + '"></label><label class="grow">Client or partner<input name="client" value="' + v(H.client) + '" maxlength="120"></label></div>' +
        '<fieldset class="pl"><legend>Also feeds</legend>' + PILLARS.filter(function (k) { return k !== H.pillar; }).map(function (k) { return '<label><input type="checkbox" name="sp" value="' + k + '"' + (H.second_pillars.indexOf(k) >= 0 ? " checked" : "") + "><span>" + PILLAR_NAME[k] + "</span></label>"; }).join("") + "</fieldset>" +
        '<label>Aim<textarea name="aim" rows="2" maxlength="600">' + v(O.aim) + '</textarea></label><label>Short description<textarea name="summary" rows="3" maxlength="1500">' + v(O.summary) + "</textarea></label>" +
        '<label>Key links <small>one per line: label | address</small><textarea name="key_links" rows="3">' + v(O.key_links.map(function (l) { return (l.label ? l.label + " | " : "") + l.url; }).join("\n")) + "</textarea></label>" +
        (H.side === "google" ? '<p class="q">Google work: titles, dates and status only. No internal content and no amounts.</p>' : "") +
        '<div class="acts"><button class="btn pri">Save</button>' + (o.onEditAll ? '<button type="button" class="btn" data-act="edit-all">All fields</button>' : "") + '<button type="button" class="btn" data-act="archive">Archive project</button></div>' + (o.onEditAll ? '<p class="q">All fields: areas, parent and other goals, people, priority, estimated hours.</p>' : "") + "</form>";
    }
    function formHTML() {
      return '<form class="card form" data-form="new"><div class="sh"><h2>New ' + esc(W.sideName(S.form.side) || "Work") + ' project</h2>' + (S.form.side ? "" : '<label>Side<select name="side">' + W.SIDES.map(function (s) { return '<option value="' + s.key + '">' + esc(s.name) + "</option>"; }).join("") + "</select></label>") + '<button type="button" class="btn sm ghost" data-act="cancel-new">Cancel</button></div><div class="row"><label class="grow">Name<input name="title" required maxlength="160"></label><label>Status<select name="status">' + W.STATUS.slice(0, 3).map(function (s) { return '<option value="' + s + '">' + W.STATUS_NAME[s] + "</option>"; }).join("") + '</select></label><label>Due<input type="date" name="due"></label></div><div class="acts"><button class="btn pri">Create</button></div></form>';
    }

    /* ---------------- render and events ---------------- */
    function render(keepMap) {
      wk.dataset.theme = theme;
      if (!S.raw) { wk.innerHTML = '<div class="wrap">' + (S.err ? '<section class="card"><h2>Work could not be read</h2><p class="none">' + esc(S.err) + '</p><button class="btn" data-act="reload">Try again</button></section>' : '<p class="none" style="padding:40px 0">Reading your work…</p>') + "</div>"; return; }
      var isPage = S.view === "project" || S.view === "goal";
      if (!isPage && keepMap && S.wview === "week" && root.querySelector("#wmap.is-week")) { var st1 = root.querySelector(".wk-strip"); if (st1) st1.outerHTML = mapPage().split('<div id="wmap"')[0]; var fw = root.activeElement && root.activeElement.dataset ? root.activeElement.dataset : {}; root.querySelector("#wmap").innerHTML = weekHTML(); var back = fw.wtick ? root.querySelector('[data-wtick="' + fw.wtick + '"]') : fw.wkMove ? root.querySelector('[data-wk-move="' + fw.wkMove + '"]') : null; if (back) back.focus(); return; }
      if (!isPage && keepMap && S.wview === "timeline" && root.querySelector("#wmap")) { var st0 = root.querySelector(".wk-strip"); if (st0) st0.outerHTML = mapPage().split('<div id="wmap"')[0]; drawGantt(); return; }
      if (!isPage && keepMap && map && root.querySelector("#wmap")) { var st = root.querySelector(".wk-strip"); if (st) st.outerHTML = mapPage().split('<div id="wmap"')[0]; map.set(treeModel(), theme); var lw = root.querySelector(".wk-loosewrap"); if (lw) lw.innerHTML = looseHTML(); return; }
      if (map) { map.destroy(); map = null; }
      wk.classList.toggle("onmap", !isPage);
      S.isPlanner = false;
      wk.innerHTML = '<div class="wrap">' + (S.view === "project" ? project() : S.view === "goal" ? goalPage() : mapPage().replace("</header>", '</header><pp-scorebar pillar="work" class="wk-score"></pp-scorebar>')) + "</div>";   /* V2.9.6: the bar sits under the title strip, as on Money and People (partial redraws replace only the strip) */   // V2.9.3: the Work score bar leads the page (shared/scorebar.js)
      wk.classList.toggle("is-planner", S.view === "project" && !!S.isPlanner);
      if (!isPage) { if (S.wview === "timeline") drawGantt(); else if (S.wview !== "week") mountMap(); }
    }
    /* the Timeline (work/gantt.js): the same model, one window (a month or a quarter) at a time */
    function drawGantt() {
      var el = root.querySelector("#wmap"); if (!el || !window.PPWorkGantt) return;
      if (!S.gwin) { var t = S.raw.today; S.gwin = { mode: "quarter", y: +t.slice(0, 4), m: +t.slice(5, 7) - 1 }; }
      var CL = W.colours(S.raw), col = function (g) { return CL.goals[g.id] || W.PILLAR_BASE.work; };   // V2.9.2: the same colours as the tree (voice changes too)
      col.project = function (p, g) { return CL.projects[p.id] || col(g); };
      el.style.height = "auto"; el.innerHTML = window.PPWorkGantt.html(W.map(S.raw, S.raw.today), S.gwin, S.raw.today, col);
    }
    function fitMap() { var m = root.querySelector("#wmap"); if (!m || m.classList.contains("is-gantt") || m.classList.contains("is-tree") || m.classList.contains("is-week")) return; var top = Math.max(0, m.getBoundingClientRect().top + window.scrollY), outer = 0;
      for (var e = host; e && e !== document.body && e !== document.documentElement; e = e.parentElement) { var cs = getComputedStyle(e); outer += (parseFloat(cs.paddingBottom) || 0) + (parseFloat(cs.borderBottomWidth) || 0) + (parseFloat(cs.marginBottom) || 0); }   /* the app around the page: one screen, no page scroll */
      var wrapPad = parseFloat(getComputedStyle(root.querySelector(".wrap") || m).paddingBottom) || 0;
      m.style.height = Math.max(300, (document.documentElement.clientHeight || window.innerHeight) - top - outer - wrapPad - 8) + "px"; }
    window.addEventListener("resize", fitMap);
    [].forEach.call(root.querySelectorAll("link"), function (l) { l.addEventListener("load", function () { fitMap(); }); });
    /* V2.9.2: the Work tree is the shared tree (shared/tree.js): goals as very big cards, projects medium, tasks as
       lines that drop down under a tapped project (tickable, "+ task"). Loose Work tasks are listed under it. */
    function treeModel() { return W.tree(S.raw, S.raw.today, { pillars: ["work"], sort: "work", second: false }); }
    function looseHTML() {
      var lo = W.map(S.raw, S.raw.today).loose; if (!lo.length) return "";
      return '<details class="wk-loose"><summary>Loose Work tasks · ' + lo.length + '</summary><ul class="rows">' + lo.map(function (t) { return '<li><button data-task="' + esc(t.id) + '"><time>' + esc(t.date ? wdm(t.date) : "no date") + "</time><span><b>" + esc(t.title) + "</b><small>no project</small></span>" + (t.overdue ? '<em class="late">overdue</em>' : "") + "</button></li>"; }).join("") + "</ul></details>";
    }
    function mountMap() {
      var host0 = root.querySelector("#wmap"); host0.classList.add("is-tree"); host0.style.height = "auto";
      map = window.PPTree.mount(host0, { mode: "flow", theme: theme, storeKey: "pp_tree_work", nextTask: false, empty: "No Work goals yet.", iconUrls: function () { return S.raw && S.raw.iconUrls; },
        onOpenProject: function (id) { go("project", id); }, onOpenGoal: function (id) { go("goal", id); }, onOpenTask: function (id) { call("onOpenTask", id); },
        onTick: function (id, done) { return refresh(call("onSaveTask", id, { status: done ? "done" : "open" }), done ? "Done." : "Open again.", true); },
        onAddTask: function (to, title) { return refresh(to.kind === "goal" ? call("onAddGoalTask", to.id, { title: title }) : call("onAddTask", to.id, { title: title }), "Added to Things."); },
        // V2.9.3: a card's width (drag its edge), kept on the row so every device shows the same
        onCardWidth: function (kind, id, w) { (S.raw[kind === "goal" ? "goals" : "projects"] || []).forEach(function (r) { if (r.id === id) r.card_width = w; }); return call("onCardWidth", kind, id, w); } });
      map.set(treeModel(), theme);
      var lw = root.querySelector(".wk-loosewrap"); if (lw) lw.innerHTML = looseHTML();
    }
    function mountOldMap() {   // the V2.1 column tree (work/map.js), kept for reference; not mounted since V2.9.2
      fitMap(); requestAnimationFrame(fitMap);
      map = window.PPWorkMap.mount(root.querySelector("#wmap"), { theme: theme,
        onOpenProject: function (id) { go("project", id); }, onOpenGoal: function (id) { go("goal", id); }, onOpenTask: function (id) { call("onOpenTask", id); },
        onSavePos: function (kind, id, pos) { return call("onSavePos", kind, id, pos); },
        onTidy: function () { return refresh(call("onTidy"), "Back to the automatic layout.", true); },
        onMoveTask: function (id, to) { return refresh(call("onMoveTask", id, to), to.none ? "Unlinked from its project." : to.goal ? "Filed under the goal." : "Linked to the project.", to.none); },
        onSaveTask: function (id, p) { return refresh(call("onSaveTask", id, p), "Saved."); },
        onSetStatus: function (id, st) { return refresh(call("onSaveTask", id, { status: st }), "Marked " + st + ".", true); },
        onSetIcon: function (kind, id, key) { return refresh(call("onSetIcon", kind, id, key), "Icon changed."); },
        onUploadIcon: function (kind, id, file) { return refresh(call("onUploadIcon", kind, id, file), "Icon uploaded."); },
        onMsg: function () {} });
      map.set(W.map(S.raw, S.raw.today), S.raw.iconUrls, theme);
    }
    /* a save, then fresh data with the map kept as it is; a small toast says what happened, with Undo when it can */
    function refresh(p, msg, undo) {
      return Promise.resolve(p).then(function () { showToast(msg, undo); return call("load").then(function (raw) { S.raw = raw; render(true); }); }, function (e) { showToast((e && e.message) || "That could not be saved.", false, true); });
    }
    var toastT = null;
    function showToast(msg, undo, bad) { var t = root.querySelector(".wk-toast"); t.innerHTML = '<span>' + esc(msg) + "</span>" + (undo ? '<button type="button" class="pp-btn br sm" data-act="undo">Undo</button>' : ""); t.classList.toggle("pp-bad", !!bad); t.hidden = false; clearTimeout(toastT); toastT = setTimeout(function () { t.hidden = true; }, 6000); }
    function load() { return call("load").then(function (raw) { S.raw = raw; S.err = ""; render(true); }).catch(function (e) { S.err = (e && e.message) || "Check your connection."; render(); }); }
    function go(view, id, tab) { S.view = view; S.id = id || null; S.tab = tab || "overview"; S.edit = false; S.fields = false; S.finder = null; S.msg = ""; S.form = null; render(); call("onRoute", view, id); window.scrollTo && window.scrollTo(0, 0); var h = $("h1"); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); } }
    function saved(p, msg) { return Promise.resolve(p).then(function () { S.msg = msg || ""; return load(); }).catch(function (e) { S.msg = (e && e.message) || "That could not be saved."; render(); }); }
    root.addEventListener("click", function (e) {
      var b = e.target.closest("[data-blur]"); if (b && !S.unblur) { S.unblur = true; [].forEach.call(root.querySelectorAll(".blur"), function (x) { x.classList.remove("blur"); }); e.preventDefault(); e.stopPropagation(); return; }
      var t = e.target.closest("button"); if (!t) return; var d = t.dataset;
      if (d.project) return go("project", d.project);
      if (d.fly) { go("project", d.fly); return; }
      if (d.wkMove) { S.wkOf = W.add(W.monday(S.wkOf || S.raw.today), 7 * +d.wkMove); render(true); return; }
      if (d.wkToday != null) { S.wkOf = null; render(true); var tb = root.querySelector('[data-wk-move="1"]'); if (tb) tb.focus(); return; }
      if (d.wview) { if (S.wview === d.wview || (d.wview === "tree" && !S.wview)) return; S.wview = d.wview; viewSave(d.wview); render(); var vb = root.querySelector('[data-wview="' + d.wview + '"]'); if (vb) vb.focus(); return; }
      if (d.gtProject) return go("project", d.gtProject);
      if (d.gtTask) return void call("onOpenTask", d.gtTask);
      if (d.gtMove || d.gtMode || d.gtToday) { var GT = window.PPWorkGantt; if (d.gtMove) S.gwin = GT.shift(S.gwin, +d.gtMove); else if (d.gtMode) S.gwin = { mode: d.gtMode, y: S.gwin.y, m: S.gwin.m }; else { var tt = S.raw.today; S.gwin = { mode: S.gwin.mode, y: +tt.slice(0, 4), m: +tt.slice(5, 7) - 1 }; } drawGantt(); var again = root.querySelector(d.gtMove ? '[data-gt-move="' + d.gtMove + '"]' : d.gtMode ? '[data-gt-mode="' + d.gtMode + '"]' : "[data-gt-today]"); if (again) again.focus(); return; }
      if (d.pickIcon != null && d.pickKind === "project") { S.picker = false; return void saved(call("onSetIcon", "project", d.pickId, d.pickIcon || null), "Icon changed."); }
      if (d.tab) { S.tab = d.tab; S.finder = null; render(); return; }
      if (d.task) return void call("onOpenTask", d.task);
      if (d.mail != null && d.mailid) return void call("onOpenEmail", d.mail, d.mailid);
      if (d.doc) return void call("onOpenDoc", d.doc);
      if (d.note) return void call("onOpenNote", d.note);
      if (d.goal) return go("goal", d.goal);
      if (d.link) { var already = S.finder && S.finder.results && S.finder.results.filter(function (r) { return r.id === d.link; })[0]; if (already && already.linked) return; return void saved(call("onLink", S.id, d.kind, d.link), "Linked."); }
      if (d.unlink) return void saved(call("onUnlink", S.id, d.kind, d.unlink), "Unlinked. The link is archived, nothing is deleted.");
      var a = d.act;
      if (a === "back") go("overview");
      if (a === "plan") return void call("onPlan", S.id);
      if (a === "edit-all") return void call("onEditAll", S.id);
      if (a === "back-planner") return call("onGo", "plan");
      else if (a === "edit-goal") call("onEditGoal", S.id);
      else if (a === "goal-plan") call("onGoalPlan", S.id);
      else if (a === "edit") { S.edit = !S.edit; S.fields = false; render(); }
      else if (a === "fields") { S.fields = !S.fields; S.edit = false; render(); }
      else if (a === "find") { S.finder = { kind: d.kind, q: "" }; render(); var i = root.querySelector(".finder input"); if (i) i.focus(); }
      else if (a === "close-finder") { S.finder = null; render(); }
      else if (a === "new-project") { S.form = { side: d.side }; render(); var n = root.querySelector('form[data-form="new"] input'); if (n) { n.focus(); n.scrollIntoView({ block: "nearest" }); } }
      else if (a === "cancel-new") { S.form = null; render(); }
      else if (a === "archive") saved(call("onArchiveProject", S.id).then(function () { S.view = "overview"; S.id = null; S.edit = false; call("onRoute", "overview"); }), "Archived. It can be restored from the trash.");
      else if (a === "reload") load();
      else if (a === "myweek") call("onGo", "time/myweek");
      else if (a === "picker" || a === "close-picker") { if (S.view === "project") { S.picker = a === "picker" ? !S.picker : false; render(); var pb = root.querySelector(S.picker ? ".wpick button" : ".wk-picon"); if (pb) pb.focus(); } }
      else if (a === "undo") { root.querySelector(".wk-toast").hidden = true; Promise.resolve(call("onUndo")).then(function () { return call("load"); }).then(function (raw) { if (raw) { S.raw = raw; render(true); } }); }
    });
    root.addEventListener("change", function (e) { var c = e.target; if (c && c.dataset && c.dataset.wtick) { var on = c.checked; refresh(call("onSaveTask", c.dataset.wtick, { status: on ? "done" : "open" }), on ? "Done." : "Open again.", true); return; } });
    /* V2.9.10: project notes (projects.notes_md) save as you type, no reload while typing */
    var pnoteT = null;
    root.addEventListener("input", function (e) {
      var ta = e.target; if (!ta.hasAttribute || !ta.hasAttribute("data-pnote") || S.view !== "project") return;
      var v = ta.value, id = S.id, st = root.querySelector("[data-pnote-state]"); if (st) st.textContent = "…";
      (S.raw.projects || []).forEach(function (x) { if (x.id === id) x.notes_md = v; });
      clearTimeout(pnoteT); pnoteT = setTimeout(function () { call("onSaveProjectNotes", id, v).then(function () { var s2 = root.querySelector("[data-pnote-state]"); if (s2) s2.textContent = "saved"; }, function () { var s2 = root.querySelector("[data-pnote-state]"); if (s2) s2.textContent = "not saved, try again"; }); }, 800);
    });
    root.addEventListener("toggle", function (e) { if (e.target && e.target.classList && e.target.classList.contains("ww-nd")) S.wkNoDate = e.target.open; }, true);
    root.addEventListener("change", function (e) { var f = e.target; if (S.view === "project" && f.dataset && f.dataset.pickUpload && f.files && f.files[0]) { S.picker = false; saved(call("onUploadIcon", "project", f.dataset.pickId, f.files[0]), "Icon uploaded."); } });
    root.addEventListener("keydown", function (e) { var t = e.target; if (t.dataset && t.dataset.blur && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); t.click(); } });
    root.addEventListener("submit", function (e) {
      var f = e.target.closest("form"); if (!f) return; e.preventDefault(); var k = f.dataset.form, val = function (n) { return f.elements[n] ? String(f.elements[n].value || "").trim() : ""; };
      if (k === "goaltask") { if (!val("title")) return; return void saved(call("onAddGoalTask", S.id, { title: val("title"), date: val("date") || null }), "Added to Things, under the goal."); }
      if (k === "task") { if (!val("title")) return; return void saved(call("onAddTask", S.id, { title: val("title"), date: val("date") || null }), "Added to Things."); }
      if (k === "fields") { var fs = [].map.call(f.querySelectorAll('input[name="f"]:checked'), function (x) { return x.value; }); S.fields = false; return void saved(call("onSaveProject", S.id, { info_fields: fs }), "Info bar saved."); }
      if (k === "find") { var q = val("q"); S.finder = { kind: f.dataset.kind, q: q, busy: true }; render(); call("onSearch", f.dataset.kind, q, S.id).then(function (r) { if (!S.finder) return; S.finder.busy = false; S.finder.results = r || []; render(); }); return; }
      if (k === "new") { var side = S.form.side || (f.elements.side ? f.elements.side.value : ""); return void Promise.resolve(call("onCreateProject", { title: val("title"), side: side, status: val("status"), due: val("due") || null })).then(function (row) { S.form = null; return load().then(function () { if (row && row.id) go("project", row.id); }); }).catch(function (x) { S.msg = (x && x.message) || "That could not be created."; render(); }); }
      if (k === "edit") {
        if (val("end_date") && val("start_date") && val("end_date") < val("start_date")) { S.msg = "The end is before the start."; render(); return; }
        var links = val("key_links").split("\n").map(function (l) { l = l.trim(); if (!l) return null; var p = l.split("|"); return p.length > 1 ? { label: p[0].trim(), url: p.slice(1).join("|").trim() } : { label: "", url: l }; }).filter(Boolean);
        var sp = [].map.call(f.querySelectorAll('input[name="sp"]:checked'), function (x) { return x.value; });
        S.edit = false;
        return void saved(call("onSaveProject", S.id, { title: val("title"), status: val("status"), side: val("side") || null, start_date: val("start_date") || null, end_date: val("end_date") || null, due: val("due") || null, client: val("client") || null, aim: val("aim") || null, summary: val("summary") || null, key_links: links, second_pillars: sp }), "Saved.");
      }
    });
    load();
    return {
      update: function (d) { d = d || {}; if (d.theme && d.theme !== theme) { theme = d.theme; render(); if (map && S.raw) map.set(treeModel(), theme); } if (d.project !== undefined) { if (d.project) go("project", d.project, d.tab); else go("overview"); } if (d.refresh) load(); },
      state: function () { return { view: S.view, id: S.id, tab: S.tab, hasRaw: !!S.raw, map: map ? map.state() : null }; }, map: function () { return map; }
    };
  };
})();
