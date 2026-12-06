/* Time, computed from the planner's own tables. Shared by the Time page (browser) and the connector
   (get_time, get_timeline, get_time_stat, voice "week"), so both always say the same thing.
   Pure functions: database rows in (snake_case, as stored), numbers out. Nothing is stored.
   Dates are "YYYY-MM-DD" strings; day boundaries are Europe/Berlin. Minutes are minutes after midnight.

   Rules (the same ones as the time_hours view in supabase/migrations):
   - Area: one reading of the free-text area for every kind of row (T.area). Empty is "No area".
   - A done task counts on the day it was done (done_at). If the log could not date it, it counts on its planned
     date and is marked dated: "task_date". Open tasks count as planned on their date.
   - Durations: the stored minutes; duration_source "default" is carried along so totals can mark defaults.
   - Habits count on days they were ticked by hand (past) and on their scheduled days (ahead, unless paused).
     The part of a habit inside the sleep window is not counted.
   - Free hours = the day, minus the sleep window, minus work hours on work days, minus booked commitments
     (events and time blocks). Planned = tasks and habits that will take up some of those free hours. */
(function (g) {
  var T = {}, TZ = "Europe/Berlin";
  var pad = function (n) { return (n < 10 ? "0" : "") + n; };
  var fmtDay = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
  T.berlinDate = function (ts) { try { return fmtDay.format(new Date(ts)); } catch (e) { return null; } };
  T.ms = function (s) { return Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)); };
  T.iso = function (ms) { var d = new Date(ms); return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate()); };
  T.add = function (s, n) { return T.iso(T.ms(s) + n * 864e5); };
  T.diff = function (a, b) { return Math.round((T.ms(b) - T.ms(a)) / 864e5); };
  T.dow = function (s) { return new Date(T.ms(s)).getUTCDay(); };                 // 0 = Sunday
  T.isoDow = function (s) { return ((T.dow(s) + 6) % 7) + 1; };                   // 1 = Monday … 7 = Sunday
  T.monday = function (s) { return T.add(s, -((T.dow(s) + 6) % 7)); };
  T.mins = function (t) { return t ? +String(t).slice(0, 2) * 60 + +String(t).slice(3, 5) : null; };
  T.hhmm = function (m) { m = ((Math.round(m) % 1440) + 1440) % 1440; return pad(Math.floor(m / 60)) + ":" + pad(m % 60); };
  T.hours = function (min) { return Math.round((min || 0) / 6) / 10; };           // one decimal
  var day10 = function (v) { return v ? String(v).slice(0, 10) : null; };

  /* ---------- areas: one answer for the five shapes ---------- */
  T.AREAS = ["Career", "Finance", "Maintenance", "Health", "Growth", "Relationships", "Sol", "No area"];
  var ALIAS = { finance: "Finance", money: "Finance", maintenance: "Maintenance", home: "Maintenance", admin: "Maintenance", career: "Career", work: "Career",
    health: "Health", growth: "Growth", learning: "Growth", self: "Growth", relationships: "Relationships", people: "Relationships", sol: "Sol", life: "Sol" };
  var KEY = { Finance: "task", Maintenance: "task", Career: "work", Health: "health", Growth: "growth", Relationships: "people", Sol: "sol", "No area": "none" };
  /* Any stored shape (a name, an alias, a list whose first entry is the main area, empty) → the canonical area name. */
  T.area = function (v) {
    if (Array.isArray(v)) v = v[0];
    return ALIAS[String(v == null ? "" : v).trim().toLowerCase()] || "No area";
  };
  T.areaKey = function (v) { return KEY[T.area(v)] || "none"; };                  // colour token: --area-<key>
  T.index = function (raw) {
    var x = { goals: {}, projects: {} };
    (raw.goals || []).forEach(function (r) { x.goals[r.id] = r; });
    (raw.projects || []).forEach(function (r) { x.projects[r.id] = r; });
    return x;
  };
  T.areaOfAction = function (a, ix) {
    if (a.category) return T.area(a.category);
    var gl = a.parent_type === "goal" ? ix.goals[a.parent_id] : null, p = a.parent_type === "project" ? ix.projects[a.parent_id] : null;
    if (!gl && p) gl = ix.goals[p.goal_id];
    return T.area(gl ? gl.category : null);
  };
  T.areaOfProject = function (p, ix) { var own = T.area(p.categories); if (own !== "No area") return own; var gl = ix.goals[p.goal_id]; return T.area(gl ? gl.category : null); };
  T.areaOfHabit = function (h, ix) { var gl = ix.goals[h.goal_id]; return T.area(gl ? gl.category : null); };

  /* ---------- pillars (Planner V2): a row's own pillar, else its old area read as a pillar ---------- */
  /* Career → Work, Maintenance → Time (admin), Relationships → People, Growth → Skills (an item moved to Spirit has its
     own pillar set), Health → Health, Finance → Money, Sol → Spirit. Anything else is null: "No pillar". */
  /* Planner pillar (3 Dec): Maintenance is Planner (admin), Growth is Work; Time owns no tasks. "skills" stays readable for old rows. */
  T.PILLARS = ["health", "money", "time", "work", "people", "spirit", "admin", "skills"];
  T.PILLAR_NAME = { health: "Health", money: "Money", time: "Time and Place", work: "Work", people: "People", spirit: "Spirit", admin: "Admin", planner: "Admin", skills: "Skills" };
  var AREA_PILLAR = { Career: "work", Finance: "money", Maintenance: "admin", Health: "health", Growth: "spirit", Relationships: "people", Sol: "spirit" };
  T.areaPillar = function (area) { return AREA_PILLAR[T.area(area)] || null; };
  T.pillarName = function (p) { return T.PILLAR_NAME[p] || "No pillar"; };
  var own = function (r) { var k = r && r.pillar === "planner" ? "admin" : r && r.pillar; return k && T.PILLARS.indexOf(k) >= 0 ? k : null; };   // planner: the old key of Admin
  T.pillarOfGoal = function (gl) { return gl ? own(gl) || T.areaPillar(gl.category) : null; };
  T.pillarOfProject = function (p, ix) { if (!p) return null; return own(p) || T.areaPillar(p.categories) || T.pillarOfGoal(ix.goals[p.goal_id]); };
  T.pillarOfAction = function (a, ix) {
    if (own(a)) return own(a);
    if (a.category) { var fromArea = T.areaPillar(a.category); if (fromArea) return fromArea; }
    var gl = a.parent_type === "goal" ? ix.goals[a.parent_id] : null, p = a.parent_type === "project" ? ix.projects[a.parent_id] : null;
    return p ? T.pillarOfProject(p, ix) : T.pillarOfGoal(gl);
  };
  T.pillarOfEvent = function (e) { return own(e) || T.areaPillar(e.category); };
  T.pillarOfHabit = function (h, ix) { return own(h) || T.pillarOfGoal(ix.goals[h.goal_id]); };

  /* ---------- durations ---------- */
  T.DEFAULT_MIN = { task: 30, deadline: 30, block: 60, event: 60, habit: 15 };
  T.dur = function (row, kind) {
    var m = row.duration_minutes;
    if (m == null || m === "") return { min: T.DEFAULT_MIN[kind] || 30, def: true };
    return { min: +m, def: row.duration_source === "default" };
  };

  /* ---------- repeating items: the same small RRULE subset as the Command Center ---------- */
  var DOW = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
  function rule(str) {
    if (!str) return null;
    var r = { freq: "", interval: 1, byday: [], bymonthday: [], until: null, count: null };
    String(str).replace(/^RRULE:/i, "").split(";").forEach(function (p) {
      var kv = p.split("="), k = (kv[0] || "").toUpperCase().trim(), v = (kv[1] || "").toUpperCase().trim();
      if (k === "FREQ") r.freq = v; else if (k === "INTERVAL") r.interval = Math.max(1, parseInt(v, 10) || 1);
      else if (k === "BYDAY") r.byday = v.split(",").map(function (x) { return x.replace(/^[+-]?\d+/, ""); }).filter(function (x) { return DOW.indexOf(x) >= 0; });
      else if (k === "BYMONTHDAY") r.bymonthday = v.split(",").map(function (x) { return parseInt(x, 10); }).filter(function (x) { return x >= 1 && x <= 31; });
      else if (k === "UNTIL") r.until = v.length >= 8 ? v.slice(0, 4) + "-" + v.slice(4, 6) + "-" + v.slice(6, 8) : null;
      else if (k === "COUNT") r.count = parseInt(v, 10) || null;
    });
    return ["DAILY", "WEEKLY", "MONTHLY", "YEARLY"].indexOf(r.freq) < 0 ? null : r;
  }
  function hits(r, start, d) {
    var n = T.diff(start, d); if (n < 0 || (r.until && d > r.until)) return false;
    if (r.freq === "DAILY") return n % r.interval === 0;
    if (r.freq === "WEEKLY") { var w = T.diff(T.monday(start), T.monday(d)) / 7; if (w % r.interval !== 0) return false; return r.byday.length ? r.byday.indexOf(DOW[T.dow(d)]) >= 0 : T.dow(d) === T.dow(start); }
    var months = (+d.slice(0, 4) - +start.slice(0, 4)) * 12 + (+d.slice(5, 7) - +start.slice(5, 7)), dom = +d.slice(8, 10);
    if (r.freq === "MONTHLY") { if (months % r.interval !== 0) return false; return r.bymonthday.length ? r.bymonthday.indexOf(dom) >= 0 : dom === +start.slice(8, 10); }
    return months % (12 * r.interval) === 0 && dom === +start.slice(8, 10);
  }
  /* Dates an action or event falls on between from and to (inclusive). */
  T.dates = function (row, from, to) {
    var start = day10(row.date); if (!start) return [];
    var r = rule(row.recurrence);
    if (!r) return start >= from && start <= to ? [start] : [];
    var out = [], skip = row.recurrence_exceptions || [], d = start < from && !r.count ? from : start, seen = 0, guard = 0;
    while (d <= to && guard++ < 5000) { if (hits(r, start, d)) { seen++; if (r.count && seen > r.count) break; if (d >= from && skip.indexOf(d) < 0) out.push(d); } d = T.add(d, 1); }
    return out;
  };

  /* ---------- habits ---------- */
  var WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  T.ticked = function (v) { v = String(v == null ? "" : v).replace(/^"|"$/g, ""); return v === "true" || v === "1" || v === "yes"; };   // "auto" is not a tick by hand
  /* Scheduled dates of a habit between from and to: its frequency, minus skipped dates, plus extra dates. */
  T.habitDates = function (h, from, to) {
    var born = day10(h.created_at) || from, stop = h.paused_at ? T.berlinDate(h.paused_at) : null, out = [], skip = h.skip_dates || [], seen = {};
    var f = String(h.frequency || "daily").toLowerCase(), wd = Array.isArray(h.weekdays) ? h.weekdays : [], every = +h.custom_interval_days || 0;
    for (var d = from < born ? born : from, n = 0; d <= to && n < 4000; d = T.add(d, 1), n++) {
      if (stop && d >= stop) break;
      var on = f === "weekly" ? (wd.length ? wd.indexOf(WD[T.dow(d)]) >= 0 : T.dow(d) === T.dow(born))
        : f === "monthly" ? +d.slice(8, 10) === (+h.month_day || +born.slice(8, 10))
        : every > 1 ? T.diff(born, d) % every === 0 : true;
      if (on && skip.indexOf(d) < 0) { out.push(d); seen[d] = 1; }
    }
    (h.extra_dates || []).forEach(function (d) { if (d >= from && d <= to && !seen[d] && !(stop && d >= stop)) out.push(d); });
    return out.sort();
  };
  T.habitOn = function (h, date) {
    var o = (h.instance_overrides && h.instance_overrides[date]) || {}, m = o.durationMinutes != null ? +o.durationMinutes : (h.duration_minutes != null ? +h.duration_minutes : T.DEFAULT_MIN.habit);
    return { time: T.mins(o.timeOfDay || h.time_of_day), min: m, def: o.durationMinutes == null && (h.duration_minutes == null || h.duration_source === "default") };
  };

  /* ---------- settings and windows ---------- */
  T.settings = function (s) {
    s = s || {};
    return { workDays: s.work_days || [1, 2, 3, 4, 5], workStart: T.mins(s.work_start) != null ? T.mins(s.work_start) : 540, workEnd: T.mins(s.work_end) != null ? T.mins(s.work_end) : 1080,
      sleepStart: T.mins(s.sleep_start), sleepEnd: T.mins(s.sleep_end), workSource: s.work_source || (s.work_start ? "set" : "default"), sleepSource: s.sleep_source || (s.sleep_start ? "set" : null),
      birthDate: day10(s.birth_date), stored: !!s.user_id || !!s.work_start, workSince: day10(s.work_since),
      workSet: s.work_source === "set" };   // only hours the owner gave count; 'default' is an assumption and is never drawn
  };
  /* The usual sleep window. From settings; else the middle of the synced nights; else 23:30–07:30, marked "default". */
  T.sleepWindow = function (raw) {
    var s = T.settings(raw.settings);
    /* V2.9.3: a stored window is the owner's ("set by you"), whatever older label it carries; only "default" stays an assumption */
    if (s.sleepStart != null && s.sleepEnd != null) return { start: s.sleepStart, end: s.sleepEnd, source: s.sleepSource === "default" ? "default" : "set" };
    return T.garminWindow(raw) || { start: 1410, end: 450, source: "default" };
  };
  /* V2.9.3: Garmin's own usual times (the middle of the synced nights, at least 5), kept for comparison with the set window */
  T.garminWindow = function (raw) {
    var beds = [], wakes = [];
    (raw.sleep || []).forEach(function (n) { var b = T.mins(n.bed_time_corrected || n.bed_time), w = T.mins(n.wake_time_corrected || n.wake_time); if (b != null && w != null) { beds.push(b < 720 ? b + 1440 : b); wakes.push(w); } });
    var mid = function (a) { a = a.slice().sort(function (x, y) { return x - y; }); return a[Math.floor(a.length / 2)]; };
    if (beds.length >= 5) return { start: Math.round(mid(beds) / 15) * 15 % 1440, end: Math.round(mid(wakes) / 15) * 15 % 1440, source: "garmin" };
    return null;
  };
  /* Intervals of a daily window inside one day [0, 1440): a window that crosses midnight gives two. */
  function windowParts(a, b) { return a == null || b == null ? [] : b > a ? [[a, b]] : [[0, b], [a, 1440]]; }
  function union(iv) {
    iv = iv.filter(function (x) { return x[1] > x[0]; }).sort(function (x, y) { return x[0] - y[0]; });
    var out = [];
    iv.forEach(function (x) { var l = out[out.length - 1]; if (l && x[0] <= l[1]) l[1] = Math.max(l[1], x[1]); else out.push([x[0], x[1]]); });
    return out;
  }
  function total(iv) { return iv.reduce(function (a, x) { return a + x[1] - x[0]; }, 0); }
  function cut(iv, holes) {                                  // iv minus holes; both sorted unions
    var out = [];
    iv.forEach(function (x) { var s = x[0]; holes.forEach(function (h) { if (h[1] <= s || h[0] >= x[1]) return; if (h[0] > s) out.push([s, h[0]]); s = Math.max(s, h[1]); }); if (s < x[1]) out.push([s, x[1]]); });
    return out;
  }
  function inside(iv, s, e) { return total(iv.map(function (x) { return [Math.max(x[0], s), Math.min(x[1], e)]; }).filter(function (x) { return x[1] > x[0]; })); }
  /* Minutes of [start, start+len) that lie in the sleep window (the item may run past midnight). */
  T.sleepOverlap = function (start, len, win) {
    if (start == null || !win) return 0;
    var parts = windowParts(win.start, win.end), e = start + len;
    return inside(parts, start, Math.min(e, 1440)) + (e > 1440 ? inside(parts, 0, e - 1440) : 0);
  };

  /* ---------- entries: every piece of time, one per item per day ---------- */
  /* Returns [{ date, area, kind: task|event|habit|workout, min, def, planned, title, id, time, dated }].
     planned: false = it happened (done task, past event, ticked habit, workout); true = still ahead or open. */
  /* The day the work block starts counting: work_since; else the start of the ongoing work chapter; else the day the
     hours were set. Never earlier: work that was not told is not invented. */
  T.workFrom = function (raw) {
    var s = T.settings(raw.settings); if (!s.workSet) return null;
    if (s.workSince) return s.workSince;
    var ch = (raw.chapters || []).filter(function (c) { return !c.archived_at && c.kind === "work" && !c.end_date && c.start_date; }).map(function (c) { return day10(c.start_date); }).sort();
    return ch[0] || day10(raw.settings && raw.settings.updated_at) || raw.today;
  };
  /* Is minute m of a work day inside the block? */
  T.inBlock = function (s, date, m) { return s.workSet && s.workDays.indexOf(T.isoDow(date)) >= 0 && m != null && m >= s.workStart && m < s.workEnd; };
  T.entries = function (raw, from, to) {
    var ix = T.index(raw), today = raw.today, out = [], win = T.sleepWindow(raw), S = T.settings(raw.settings), wf = T.workFrom(raw);
    var blockOn = function (d) { return wf != null && d >= wf && S.workDays.indexOf(T.isoDow(d)) >= 0; };
    if (wf != null) for (var wd = from < wf ? wf : from, guard = 0; wd <= to && guard < 20000; wd = T.add(wd, 1), guard++) if (blockOn(wd))
      out.push({ date: wd, area: "Career", pillar: "work", kind: "work", min: S.workEnd - S.workStart, def: false, planned: wd > today, title: "Work", id: "work:" + wd, time: S.workStart, dated: null, block: true });
    (raw.actions || []).forEach(function (a) {
      if (a.all_day || a.someday) return;
      var d = T.dur(a, a.kind || "task"), area = T.areaOfAction(a, ix), pil = T.pillarOfAction(a, ix), base = { area: area, pillar: pil, kind: "task", min: d.min, def: d.def, title: a.title, id: a.id, time: T.mins(a.time_of_day), parent: a.parent_id || null };
      // a work task inside the work block (or without a time, on a block day) is already in the block's hours
      var covered = function (dt) { return pil === "work" && blockOn(dt) && (base.time == null || (base.time >= S.workStart && base.time < S.workEnd)); };
      if (a.recurrence) {
        var done = a.recurrence_done || [];
        if (a.archived_at) return;
        T.dates(a, from, to).forEach(function (dt) { var was = done.indexOf(dt) >= 0; if (was || dt >= today) out.push(Object.assign({ date: dt, planned: !was, dated: was ? "tick_date" : null, inBlock: covered(dt) }, base)); });
        return;
      }
      if (a.done) {
        var on = a.done_at ? T.berlinDate(a.done_at) : day10(a.date);
        if (on && on >= from && on <= to) out.push(Object.assign({ date: on, planned: false, dated: a.done_at ? "done_at" : "task_date", inBlock: covered(on) }, base));
      } else if (!a.archived_at && a.date) {
        var dt = day10(a.date);
        if (dt >= today && dt >= from && dt <= to) out.push(Object.assign({ date: dt, planned: true, dated: null, inBlock: covered(dt) }, base));
      }
    });
    (raw.events || []).forEach(function (e) {
      if (e.archived_at || e.all_day) return;
      var d = T.dur(e, "event"), area = T.area(e.category), pil = T.pillarOfEvent(e);
      T.dates(e, from, to).forEach(function (dt) { out.push({ date: dt, area: area, pillar: pil, kind: "event", min: d.min, def: d.def, planned: dt > today, title: e.title, id: e.id, time: T.mins(e.time_of_day), dated: null }); });
    });
    var ticks = {};
    (raw.ticks || []).forEach(function (t) { if (T.ticked(t.value)) (ticks[t.variable_id] = ticks[t.variable_id] || {})[day10(t.date)] = 1; });
    (raw.habits || []).forEach(function (h) {
      var area = T.areaOfHabit(h, ix), pil = T.pillarOfHabit(h, ix), mine = ticks[h.tracker_variable_id] || {};
      var put = function (dt, planned) { var o = T.habitOn(h, dt), m = Math.max(0, o.min - T.sleepOverlap(o.time, o.min, win)); if (m > 0) out.push({ date: dt, area: area, pillar: pil, kind: "habit", min: m, def: o.def, planned: planned, title: h.title, id: h.id, time: o.time, dated: null }); };
      Object.keys(mine).forEach(function (dt) { if (dt >= from && dt <= to && dt <= today) put(dt, false); });
      if (to >= today) T.habitDates(h, from > today ? from : today, to).forEach(function (dt) { if (!mine[dt]) put(dt, true); });
    });
    (raw.workouts || []).forEach(function (w) {
      var dt = day10(w.date); if (w.archived_at || !dt || dt < from || dt > to || w.duration_minutes == null) return;
      out.push({ date: dt, area: "Health", pillar: "health", kind: "workout", min: +w.duration_minutes, def: false, planned: false, title: w.routine || w.title || "Workout", id: w.id, time: w.started_at ? T.mins(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(w.started_at))) : null, dated: null });
    });
    return out;
  };
  /* Per day: { total, planned, def, by: { area: min }, plannedBy: { area: min }, defBy: { area: min of what happened that is a default }, kinds, n }. total = what happened. */
  T.byDay = function (entries) {
    var out = {};
    entries.forEach(function (e) {
      var d = out[e.date] = out[e.date] || { total: 0, planned: 0, def: 0, by: {}, plannedBy: {}, defBy: {}, kinds: {}, n: 0, pil: {}, pilPlanned: {}, assumedDate: 0 };
      if (e.inBlock) return;                                                   // already inside the work block's hours
      var pk = e.pillar || "none";
      if (e.planned) d.pilPlanned[pk] = (d.pilPlanned[pk] || 0) + e.min; else { d.pil[pk] = (d.pil[pk] || 0) + e.min; if (e.dated === "task_date") d.assumedDate++; }
      if (e.planned) { d.planned += e.min; d.plannedBy[e.area] = (d.plannedBy[e.area] || 0) + e.min; }
      else { d.total += e.min; d.by[e.area] = (d.by[e.area] || 0) + e.min; d.kinds[e.kind] = (d.kinds[e.kind] || 0) + e.min; }
      if (e.def) { d.def += e.min; if (!e.planned) d.defBy[e.area] = (d.defBy[e.area] || 0) + e.min; } d.n++;
    });
    return out;
  };

  /* ---------- free hours ---------- */
  /* One day: the free intervals after sleep, work and booked commitments, and how much of them is planned.
     opts.fromMin: only count from this minute (today's "left"). */
  T.freeDay = function (raw, date, entries, opts) {
    var s = T.settings(raw.settings), win = T.sleepWindow(raw), from = opts && opts.fromMin != null ? opts.fromMin : 0;
    var busy = windowParts(win.start, win.end), isWork = s.workSet && s.workDays.indexOf(T.isoDow(date)) >= 0;   // assumed hours are never subtracted
    if (isWork) busy.push([s.workStart, s.workEnd]);
    busy = union(busy);
    var free = cut([[from, 1440]], busy), available = total(free), booked = [], allDay = false;
    (raw.events || []).forEach(function (e) { if (!e.archived_at && e.all_day && T.dates(e, date, date).length) allDay = true; });
    entries.forEach(function (e) {
      if (e.date !== date) return;
      var fixed = e.kind === "event" || (e.kind === "task" && e.block && !e.inBlock);
      if (fixed && e.time != null) booked.push([e.time, Math.min(1440, e.time + e.min)]);
    });
    if (allDay) booked = [[0, 1440]];
    var open = cut(free, union(booked)), freeMin = total(open), planned = 0;
    entries.forEach(function (e) {
      if (e.date !== date || !e.planned || e.kind === "event" || e.kind === "work" || e.inBlock || (e.kind === "task" && e.block)) return;
      planned += e.time != null ? inside(open, e.time, Math.min(1440, e.time + e.min)) : e.min;
    });
    return { date: date, work: isWork, assumed: !s.workSet, available: available, booked: available - freeMin, free: freeMin, planned: Math.min(planned, freeMin), plannedRaw: planned };
  };
  /* A week (Monday to Sunday): free and planned hours per day and in total, and what is left from now. */
  T.week = function (raw, monday) {
    var today = raw.today, end = T.add(monday, 6), blocks = {};
    (raw.actions || []).forEach(function (a) { if (a.kind === "block") blocks[a.id] = 1; });
    var es = T.entries(raw, monday, end).map(function (e) { return blocks[e.id] ? Object.assign({ block: true }, e) : e; });
    var days = [], left = 0, plannedLeft = 0;
    for (var i = 0; i < 7; i++) {
      var d = T.add(monday, i), f = T.freeDay(raw, d, es); days.push(f);
      if (d > today) { left += f.free; plannedLeft += f.planned; }
      else if (d === today) { var t = T.freeDay(raw, d, es, { fromMin: raw.nowMin != null ? Math.ceil(raw.nowMin / 5) * 5 : 0 }); left += t.free; plannedLeft += t.planned; f.left = t.free; f.plannedLeft = t.planned; }
    }
    var busiest = null, load = {};
    es.forEach(function (e) { if (e.kind !== "work") load[e.date] = (load[e.date] || 0) + e.min; });
    days.forEach(function (f) { var m = (load[f.date] || 0); if (m > 0 && (!busiest || m > busiest.min)) busiest = { date: f.date, min: m }; });
    var biggest = null; es.forEach(function (e) { if (e.kind !== "work" && (!biggest || e.min > biggest.min)) biggest = { title: e.title, min: e.min, area: e.area, pillar: e.pillar, date: e.date, kind: e.kind }; });
    return { monday: monday, end: end, days: days, free: days.reduce(function (a, f) { return a + f.free; }, 0), planned: days.reduce(function (a, f) { return a + f.planned; }, 0),
      left: left, plannedLeft: plannedLeft, busiest: busiest, biggest: biggest, entries: es };
  };
  /* The stat for the character screen: free hours this week, and how many of them are planned. */
  T.stat = function (raw) {
    var w = T.week(raw, T.monday(raw.today)), s = T.settings(raw.settings), win = T.sleepWindow(raw);
    return { week_start: w.monday, free_hours: T.hours(w.free), planned_hours: T.hours(w.planned), free_hours_left: T.hours(w.left), planned_hours_left: T.hours(w.plannedLeft),
      assumed: { work: !s.workSet, sleep: win.source !== "set" }, sleep_source: win.source, work_source: s.workSource, work_counted: s.workSet };
  };
  /* The weeks ahead: planned against free, so overloaded weeks show early. */
  T.load = function (raw, weeks) {
    var out = [], m = T.monday(raw.today);
    for (var i = 0; i < (weeks || 12); i++) {
      var w = T.week(raw, T.add(m, i * 7)), fixed = w.days.reduce(function (a, f) { return a + f.booked; }, 0), free = i === 0 ? w.left : w.free, planned = i === 0 ? w.plannedLeft : w.days.reduce(function (a, f) { return a + f.plannedRaw; }, 0);
      out.push({ week: w.monday, free: T.hours(free), planned: T.hours(planned), booked: T.hours(fixed), over: planned > free, items: w.entries.filter(function (e) { return e.planned && e.kind !== "work"; }).length, assumed: w.days.some(function (f) { return f.assumed; }) });
    }
    return out;
  };

  /* ---------- hours per pillar ---------- */
  /* { from, to, pillars: [{ pillar, name, hours, planned_hours }], total_hours, work_block_hours, dates_assumed } */
  T.hoursByPillar = function (raw, from, to) {
    var by = {}, tot = 0, block = 0, guess = 0;
    T.entries(raw, from, to).forEach(function (e) {
      if (e.inBlock) return; var k = e.pillar || "none", a = by[k] = by[k] || { min: 0, planned: 0 };
      if (e.planned) { a.planned += e.min; return; }
      a.min += e.min; tot += e.min; if (e.kind === "work") block += e.min; if (e.dated === "task_date") guess++;
    });
    return { from: from, to: to, total_hours: T.hours(tot), work_block_hours: T.hours(block), dates_assumed: guess,
      pillars: Object.keys(by).map(function (k) { return { pillar: k === "none" ? null : k, name: T.pillarName(k), hours: T.hours(by[k].min), planned_hours: T.hours(by[k].planned) }; }).sort(function (a, b) { return b.hours - a.hours; }) };
  };

  /* ---------- hours per area ---------- */
  /* { from, to, areas: [{ area, hours, default_hours, planned_hours }], kinds, total_hours, default_hours, undated_by_log } */
  T.hoursByArea = function (raw, from, to) {
    var by = {}, kinds = {}, tot = 0, def = 0, guess = 0;
    T.entries(raw, from, to).forEach(function (e) {
      if (e.inBlock) return;
      var a = by[e.area] = by[e.area] || { area: e.area, min: 0, def: 0, planned: 0 };
      if (e.planned) { a.planned += e.min; return; }
      a.min += e.min; tot += e.min; kinds[e.kind] = (kinds[e.kind] || 0) + e.min;
      if (e.def) { a.def += e.min; def += e.min; }
      if (e.dated === "task_date") guess++;
    });
    return { from: from, to: to, total_hours: T.hours(tot), default_hours: T.hours(def), tasks_dated_by_plan: guess,
      areas: Object.keys(by).map(function (k) { return { area: k, hours: T.hours(by[k].min), default_hours: T.hours(by[k].def), planned_hours: T.hours(by[k].planned) }; }).sort(function (a, b) { return b.hours + b.planned_hours - a.hours - a.planned_hours; }),
      kinds: Object.keys(kinds).reduce(function (o, k) { o[k] = T.hours(kinds[k]); return o; }, {}) };
  };
  /* The last n weeks, hours per area per week, with each area's average over the full weeks before this one. */
  T.weeksByArea = function (raw, n) {
    n = n || 12; var m = T.monday(raw.today), start = T.add(m, -(n - 1) * 7), es = T.entries(raw, start, T.add(m, 6)), weeks = [], sum = {};
    for (var i = 0; i < n; i++) weeks.push({ week: T.add(start, i * 7), by: {}, def: 0, total: 0 });
    es.forEach(function (e) { if (e.planned || e.inBlock) return; var w = weeks[Math.floor(T.diff(start, e.date) / 7)]; if (!w) return; var pk = e.pillar || "none"; w.pil = w.pil || {}; w.pil[pk] = (w.pil[pk] || 0) + e.min; w.by[e.area] = (w.by[e.area] || 0) + e.min; w.total += e.min; if (e.def) w.def += e.min; });
    var first = weeks.findIndex(function (w) { return w.total > 0; }), full = first < 0 ? [] : weeks.slice(first, n - 1);
    full.forEach(function (w) { Object.keys(w.by).forEach(function (a) { sum[a] = (sum[a] || 0) + w.by[a]; }); });
    var avg = {}; Object.keys(sum).forEach(function (a) { avg[a] = full.length ? sum[a] / full.length : null; });
    return { weeks: weeks, average: avg, averageWeeks: full.length, current: weeks[n - 1] };
  };
  /* What took the most time between two dates: single items, biggest first. */
  T.top = function (raw, from, to, n) {
    var by = {};
    T.entries(raw, from, to).forEach(function (e) { if (e.planned || e.inBlock) return; var k = e.kind + ":" + e.title, x = by[k] = by[k] || { title: e.title, kind: e.kind, area: e.area, pillar: e.pillar, min: 0, times: 0, def: false }; x.min += e.min; x.times++; if (e.def) x.def = true; });
    return Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return b.min - a.min; }).slice(0, n || 5);
  };
  /* Training weeks in a row with at least `min` sessions. The week under way and paused weeks never break it. */
  T.streak = function (workouts, min, today, paused) {
    var per = {}, n = 0, m = T.monday(today);
    (workouts || []).forEach(function (w) { var d = day10(w.date); if (d && !w.archived_at) per[T.monday(d)] = (per[T.monday(d)] || 0) + 1; });
    for (var i = 0; i < 520; i++) {
      var wk = T.add(m, -i * 7), c = per[wk] || 0, end = T.add(wk, 6);
      if (c >= (min || 2)) { n++; continue; }
      if (i === 0 || (paused || []).some(function (p) { return p.start_date <= end && (!p.end_date || p.end_date >= wk); })) continue;
      break;
    }
    return n;
  };

  /* ---------- the life timeline ---------- */
  var KIND_ORDER = { place: 0, education: 1, work: 1, relationship: 2, other: 3 };
  /* Chapters with a lane each: grouped by kind (places first, then education and work, …); inside a group,
     chapters that overlap in time go to separate lanes. Open chapters run to today. */
  T.lanes = function (chapters, today) {
    var list = (chapters || []).filter(function (c) { return !c.archived_at && c.start_date; }).map(function (c) { return Object.assign({}, c, { start: day10(c.start_date), end: day10(c.end_date) || today, ongoing: !c.end_date, group: KIND_ORDER[c.kind] != null ? KIND_ORDER[c.kind] : 3 }); })
      .sort(function (a, b) { return a.group - b.group || (a.start < b.start ? -1 : a.start > b.start ? 1 : 0); });
    var lanes = [], base = 0, cur = -1;
    list.forEach(function (c) {
      if (c.group !== cur) { cur = c.group; base = lanes.length; }
      var i = base; while (lanes[i] != null && lanes[i] > c.start) i++;
      lanes[i] = c.end; c.lane = i;
    });
    return { chapters: list, lanes: lanes.length };
  };
  T.milestoneDate = function (m) { return day10(m.date) || (m.year ? m.year + "-" + pad(m.month || 1) + "-01" : day10(m.sort_date)); };
  T.milestonePrecision = function (m) { return m.date ? "day" : m.month ? "month" : "year"; };
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  T.sayDate = function (d, precision) { if (!d) return ""; var y = d.slice(0, 4), m = MON[+d.slice(5, 7) - 1]; return precision === "year" ? y : precision === "month" ? m + " " + y : +d.slice(8, 10) + " " + m + " " + y; };
  /* Everything on the timeline between two dates. zoom: life | year | week. */
  T.timeline = function (raw, from, to, zoom) {
    var today = raw.today, L = T.lanes(raw.chapters, today), ix = T.index(raw);
    var out = { from: from, to: to, zoom: zoom || "year", today: today,
      chapters: L.chapters.filter(function (c) { return c.start <= to && c.end >= from; }).map(function (c) { return { id: c.id, title: c.title, kind: c.kind, place: c.place || null, start: c.start, end: c.ongoing ? null : c.end, start_precision: c.start_precision || "day", end_precision: c.end_precision || "day", area: c.area ? T.area(c.area) : null, summary: c.summary || null, lane: c.lane, proposed: c.source === "proposed" }; }),
      milestones: (raw.milestones || []).filter(function (m) { var d = T.milestoneDate(m); return !m.archived_at && d && d >= from && d <= to; }).map(function (m) { return { id: m.id, title: m.title, date: T.milestoneDate(m), precision: T.milestonePrecision(m), kind: m.kind, chapter_id: m.chapter_id || null, proposed: m.source === "proposed" }; }).sort(function (a, b) { return a.date < b.date ? -1 : 1; }) };
    if (zoom !== "life") {
      out.events = []; out.deadlines = [];
      (raw.events || []).forEach(function (e) { if (e.archived_at) return; T.dates(e, from, to).forEach(function (d) { out.events.push({ id: e.id, title: e.title, date: d, time: e.all_day ? null : (e.time_of_day ? String(e.time_of_day).slice(0, 5) : null), area: T.area(e.category), all_day: !!e.all_day }); }); });
      (raw.actions || []).forEach(function (a) { if (a.archived_at || a.done || a.kind !== "deadline") return; T.dates(a, from, to).forEach(function (d) { out.deadlines.push({ id: a.id, title: a.title, date: d, area: T.areaOfAction(a, ix) }); }); });
      (raw.projects || []).forEach(function (p) { var d = day10(p.due); if (!p.archived_at && !p.done && d && d >= from && d <= to) out.deadlines.push({ id: p.id, title: p.title, date: d, area: T.areaOfProject(p, ix), project: true }); });
      out.events.sort(function (a, b) { return a.date < b.date ? -1 : 1; }); out.deadlines.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
      if (zoom === "week") out.admin_tasks = T.adminTasks(raw, from, to);   // V2.9.2: dated Admin tasks, week zoom only
    }
    out.goals = T.goals(raw).dated.filter(function (x) { return x.due >= from && today <= to; });
    return out;
  };
  /* Goals for the future lanes: dated ones as bars from now to the due date, the rest in an undated lane. */
  T.goals = function (raw) {
    var dated = [], undated = [];
    (raw.goals || []).forEach(function (x) {
      if (x.archived_at) return;
      var row = { id: x.id, title: x.title, area: T.area(x.category), progress: x.score != null && x.score !== "" ? Math.round(+x.score) : null, due: !x.ongoing && x.due ? day10(x.due) : null };
      if (row.due) dated.push(row); else undated.push(row);
    });
    dated.sort(function (a, b) { return a.due < b.due ? -1 : 1; });
    return { dated: dated, undated: undated };
  };

  /* ---------- day scores: the Year Time Matrix (Time › Past › Year) ----------
     Every pillar has one score per day, 0–1 (how strong the day was), or bad (red), or null (no data: hatched, never
     "bad"). The formulas are all here, so they can be tuned in one place; DECISIONS.md explains them.
     raw keys used: health (health_daily rows), status (health_status periods), tx (fin_transactions), contacts
     ([{ date }]), checkins (health_checkins), notes ([{ date, sentiment: [] }]), summaries (day_summaries with cards),
     moods (day_moods), plus what T.entries reads. Mood and Spirit come from PPMood.day (_shared/mood.js), the same day
     mood as the Day page and Spirit (V2.2). */
  var VAL = { joyful: 95, grateful: 90, motivated: 85, proud: 85, hopeful: 80, calm: 75, reflective: 60, neutral: 50, tired: 35, anxious: 25, stressed: 22, frustrated: 20, sad: 15, angry: 10 };
  var avg = function (a) { return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : null; };
  var cap1 = function (v) { return Math.max(0, Math.min(1, v)); };
  T.SCORE = {
    // Health: training and sleep push it up; a sick or injured period, or a very poor night (sleep score under 40), is red.
    health: function (x) {
      if (x.ill) return { v: 0, bad: true, why: x.ill };
      if (x.sleep == null && !x.trainMin) return null;
      if (x.sleep != null && x.sleep < 40) return { v: 0, bad: true, why: "very poor sleep (score " + x.sleep + ")" };
      var parts = []; if (x.sleep != null) parts.push(x.sleep / 100); parts.push(x.trainMin ? Math.min(1, 0.6 + x.trainMin / 150) : 0.2);
      return { v: cap1(avg(parts)), why: (x.trainMin ? "trained " + Math.round(x.trainMin) + " min" : "no training") + (x.sleep != null ? ", sleep score " + x.sleep : "") };
    },
    // Money: received (yellow) against spent (red); the strength is how much moved against a big day (90th percentile).
    money: function (x) {
      if (x.noData) return null;
      var moved = x.in + x.out; if (!moved) return { v: 0, why: "nothing moved" };
      return { v: cap1(0.15 + 0.85 * moved / x.big), dir: x.out / moved, why: (x.in ? "received " + Math.round(x.in) + " €" : "") + (x.in && x.out ? ", " : "") + (x.out ? "spent " + Math.round(x.out) + " €" : "") };
    },
    // People: contacts and social events (and hours with people); a day without any is quiet, not bad.
    people: function (x) { if (x.noData) return null; var n = x.contacts + x.events; return { v: cap1(n / 3 + x.min / 240), why: n ? n + (n === 1 ? " contact or meeting" : " contacts and meetings") : "quiet" }; },
    // Work: work hours (the work block plus logged work beyond it) and work tasks done; 8 hours is a full day.
    work: function (x) { if (x.noData) return null; return { v: cap1(x.min / 480 * 0.85 + x.done * 0.05), why: T.hours(x.min) + " h" + (x.done ? ", " + x.done + " tasks done" : "") }; },
    // Planner (admin): hours on running life (admin, home, errands); 1.5 hours is a full admin day.
    planner: function (x) { if (x.noData) return null; return { v: cap1(x.min / 90), why: x.min ? T.hours(x.min) + " h of admin" : "quiet" }; },
    // Skills: learning hours; 2 hours is a strong day.
    skills: function (x) { if (x.noData) return null; return { v: cap1(x.min / 120), why: x.min ? T.hours(x.min) + " h learning" : "quiet" }; },
    // Spirit: the day mood when it rests on feelings (your word, conversation or notes), not on sleep and stress alone; under 35 is red.
    spirit: function (x) { if (x.feel == null) return null; return x.feel < 35 ? { v: 0, bad: true, why: "low mood (" + Math.round(x.feel) + "/100)" } : { v: cap1(x.feel / 100), why: "mood " + Math.round(x.feel) + "/100" }; },
    // Mood view: the day mood (PPMood.day), the same as on the Day page and in Spirit.
    mood: function (x) { if (x.mood == null) return null; return x.mood < 35 ? { v: 0, bad: true, why: "mood " + Math.round(x.mood) + "/100" } : { v: cap1(x.mood / 100), why: "mood " + Math.round(x.mood) + "/100" }; },
    // Energy view: sleep score and Body Battery high, averaged; under 35 is red.
    energy: function (x) { var a = avg([x.sleep, x.battery].filter(function (v) { return v != null; })); if (a == null) return null; return a < 35 ? { v: 0, bad: true, why: "energy " + Math.round(a) + "/100" } : { v: cap1(a / 100), why: (x.sleep != null ? "sleep score " + x.sleep : "") + (x.sleep != null && x.battery != null ? ", " : "") + (x.battery != null ? "Body Battery high " + x.battery : "") }; }
  };
  T.LAYERS = ["health", "money", "work", "people", "spirit", "admin", "mood", "energy"];
  /* { days: { date: { hours: { pillar: min }, total, scores: { layer: score|null }, assumed } }, since: { pillar: date } } */
  T.dayScores = function (raw, from, to) {
    var today = raw.today, es = T.entries(raw, from, to < today ? to : today), bd = T.byDay(es), out = {}, since = {};
    var H = {}; (raw.health || []).forEach(function (h) { H[day10(h.date)] = h; });
    var ill = function (d) { var p = (raw.status || []).filter(function (s) { return s.status && s.status !== "normal" && day10(s.start_date) <= d && (!s.end_date || day10(s.end_date) >= d); })[0]; return p ? (p.status === "injured" ? "injured" : p.status === "sick" ? "sick" : p.status) : null; };
    var tx = {}, firstTx = null;
    (raw.tx || []).forEach(function (t) { if (t.internal || t.kind === "internal" || t.kind === "investment" || t.archived_at) return; var d = day10(t.date), a = +t.amount, o = tx[d] = tx[d] || { in: 0, out: 0 }; if (a > 0) o.in += a; else o.out -= a; if (!firstTx || d < firstTx) firstTx = d; });
    var bigs = Object.keys(tx).map(function (d) { return tx[d].in + tx[d].out; }).sort(function (a, b) { return a - b; }), big = Math.max(50, bigs.length ? bigs[Math.floor(bigs.length * 0.9)] : 50);
    var con = {}; (raw.contacts || []).forEach(function (c) { con[c.date] = (con[c.date] || 0) + 1; });
    var ev = {}, done = {}, first = {};
    es.forEach(function (e) {
      if (e.planned) return; var p = e.pillar || "none";
      if (!first[p] || e.date < first[p]) first[p] = e.date;
      if (e.kind === "event" && p === "people") ev[e.date] = (ev[e.date] || 0) + 1;
      if (e.kind === "task" && p === "work") done[e.date] = (done[e.date] || 0) + 1;
    });
    var ck = {}; (raw.checkins || []).forEach(function (c) { (ck[day10(c.date)] = ck[day10(c.date)] || []).push(c); });
    var nt = {}; (raw.notes || []).forEach(function (n) { (n.sentiment || []).forEach(function (t) { if (VAL[t] != null) (nt[day10(n.date)] = nt[day10(n.date)] || []).push(t); }); });
    var cards = {}; (raw.summaries || []).forEach(function (s) { if (s.archived_at) return; (s.cards || []).forEach(function (c) { if (c && c.kind === "personal") (cards[day10(s.date)] = cards[day10(s.date)] || []).push(c); }); });
    var own = {}; (raw.moods || []).forEach(function (m) { if (!m.archived_at && m.date) own[day10(m.date)] = m; });
    var MOOD = (typeof globalThis !== "undefined" ? globalThis : this).PPMood;
    var firstC = Object.keys(con).sort()[0] || null, firstHealth = [Object.keys(H).sort()[0], first.health].filter(Boolean).sort()[0] || null;
    since = { health: firstHealth, money: firstTx, people: [firstC, first.people].filter(Boolean).sort()[0] || null, work: first.work || null, admin: [first.admin, first.planner, first.time].filter(Boolean).sort()[0] || null, spirit: null };
    for (var d = from, n = 0; d <= to && n < 800; d = T.add(d, 1), n++) {
      var b = bd[d] || { pil: {}, total: 0, assumedDate: 0 }, h = H[d] || {}, pil = b.pil || {}, sleep = h.sleep_score != null ? +h.sleep_score : null;
      var dm = MOOD ? MOOD.day({ own: own[d], checkins: ck[d] || [], cards: cards[d] || [], sentiments: nt[d] || [], sleepScore: sleep, stressAvg: h.stress_avg }) : null;
      var moodV = dm && dm.score != null ? dm.score : null, feel = dm && !dm.bodyOnly ? moodV : null;
      var future = d > today, X = function (k) { return !since[k] || d < since[k]; };
      var trainMin = es.filter(function (e) { return e.date === d && e.kind === "workout"; }).reduce(function (a, e) { return a + e.min; }, 0);
      out[d] = { hours: pil, total: b.total || 0, assumed: b.assumedDate || 0, future: future, scores: future ? {} : {
        health: T.SCORE.health({ ill: ill(d), sleep: sleep, trainMin: trainMin }),
        money: T.SCORE.money({ noData: X("money"), in: (tx[d] || {}).in || 0, out: (tx[d] || {}).out || 0, big: big }),
        people: T.SCORE.people({ noData: X("people"), contacts: con[d] || 0, events: ev[d] || 0, min: pil.people || 0 }),
        work: T.SCORE.work({ noData: X("work"), min: pil.work || 0, done: done[d] || 0 }),
        admin: T.SCORE.planner({ noData: X("admin"), min: (pil.admin || 0) + (pil.planner || 0) + (pil.time || 0) }),
        spirit: T.SCORE.spirit({ feel: feel }),
        mood: T.SCORE.mood({ mood: moodV }),
        energy: T.SCORE.energy({ sleep: sleep, battery: h.body_battery_high != null ? +h.body_battery_high : null })
      } };
    }
    return { days: out, since: since, big: big };
  };

  /* ---------- spoken ---------- */
  var DAYN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  var sayH = function (min) { var h = Math.round(min / 60 * 2) / 2; return h === 1 ? "1 hour" : String(h).replace(".5", " and a half") + " hours"; };
  T.sayH = sayH;
  /* "How's my week": free hours, the busiest day, the biggest block. Two short sentences. */
  T.sayWeek = function (raw) {
    var w = T.week(raw, T.monday(raw.today)), parts = [];
    parts.push("You have " + sayH(w.left) + " free left this week" + (w.plannedLeft >= 30 ? ", " + sayH(w.plannedLeft) + " of them planned" : ", nothing planned in them") + ".");
    var ahead = w.entries.filter(function (e) { return e.date >= raw.today; }), load = {}, busiest = null, biggest = null;
    ahead.forEach(function (e) { load[e.date] = (load[e.date] || 0) + e.min; if (!biggest || e.min > biggest.min) biggest = e; });
    Object.keys(load).forEach(function (d) { if (!busiest || load[d] > load[busiest]) busiest = d; });
    if (busiest) parts.push((busiest === raw.today ? "Today" : DAYN[T.dow(busiest)]) + " is the busiest day" + (biggest ? ", and the biggest block is " + biggest.title + ", " + sayH(biggest.min) : "") + ".");
    else parts.push("Nothing is scheduled for the rest of the week.");
    return parts.join(" ");
  };

  /* ---------- Life map lane colours (last edits, 4 Dec): an owner's override, checked for both themes ----------
     T.laneColour("teal") → { input, light, dark, adjusted: [themes changed] } or { error }. Each theme's version must
     reach 4.5:1 against that theme's page ground (light #F1EEE7, dark #16191D); a colour that falls short is moved to
     the nearest lightness that passes (same hue and saturation), and adjusted says which theme was changed. */
  /* V2.9.2: a lane is a row's main line (its row key) or a sub-line (its line key); "projects" (the old row) is
     work.projects. People's main line is a header now: people.main is the Relationships sub-line. */
  T.LANES = ["places", "places.trips", "places.daily", "study", "work.courses", "work.projects", "work.personal", "people", "people.family", "people.friends", "people.main", "health", "health.training", "health.sleep", "spirit", "spirit.experiences", "money", "money.loans", "money.networth"];
  T.LANE_ALIAS = { place: "places", places: "places", residence: "places", "where i lived": "places", trips: "places.trips", trip: "places.trips", travel: "places.trips", "daily trips": "places.daily", daily: "places.daily",
    study: "study", work: "study", "study and work": "study", education: "study", courses: "work.courses", course: "work.courses", project: "work.projects", projects: "work.projects", "work projects": "work.projects", "personal projects": "work.personal", "personal project": "work.personal",
    people: "people", family: "people.family", friends: "people.friends", friend: "people.friends", relationships: "people.main", relationship: "people.main", partner: "people.main",
    health: "health", training: "health.training", sleep: "health.sleep", "sleep and stress": "health.sleep", spirit: "spirit", experiences: "spirit.experiences", experience: "spirit.experiences",
    money: "money", loans: "money.loans", "loans and payments": "money.loans", "net worth": "money.networth", networth: "money.networth" };
  T.LANES.forEach(function (k) { T.LANE_ALIAS[k] = k; });
  /* V2.9.2: the rows (for row tints) */
  T.ROWS = ["places", "study", "people", "health", "spirit", "money"];
  T.ROW_ALIAS = { place: "places", places: "places", study: "study", work: "study", "study and work": "study", education: "study", people: "people", health: "health", spirit: "spirit", money: "money" };
  /* V2.9.2: the lines a chapter or milestone can sit on, and the words people say for them ("friend" → people.friends) */
  T.LIFE_LINES = ["places.residence", "places.trips", "work.main", "work.courses", "work.projects", "work.personal", "people.main", "people.friends", "people.family", "health.main", "spirit.main", "spirit.experiences", "money.main", "money.loans"];
  T.LINE_ALIAS = { residence: "places.residence", "where i lived": "places.residence", home: "places.residence", trips: "places.trips", trip: "places.trips", travel: "places.trips",
    study: "work.main", work: "work.main", school: "work.main", job: "work.main", courses: "work.courses", course: "work.courses", projects: "work.projects", "work projects": "work.projects", "work project": "work.projects", "personal projects": "work.personal", "personal project": "work.personal", personal: "work.personal",
    relationship: "people.main", relationships: "people.main", partner: "people.main", love: "people.main", friend: "people.friends", friends: "people.friends", family: "people.family",
    health: "health.main", spirit: "spirit.main", experience: "spirit.experiences", experiences: "spirit.experiences", money: "money.main", loans: "money.loans", loan: "money.loans" };
  T.lineKey = function (s) { var k = String(s == null ? "" : s).trim().toLowerCase(); return T.LIFE_LINES.indexOf(k) >= 0 ? k : T.LINE_ALIAS[k] || null; };
  /* V2.9.2: Study and work › Projects is split by the project's pillar: Work → work.projects, the rest → work.personal */
  T.projectLine = function (p, ix) { var pil = T.pillarOfProject(p, ix || T.index({})); return !pil || pil === "work" ? "work.projects" : "work.personal"; };

  /* ---------- V2.9.2: year-only dates on the Life timeline ----------
     A date known only to the year sits mid-year (1 July) everywhere: chapter borders and milestones alike, so a move in
     "2000" and a chapter that ends in "2000" meet. A milestone that marks a chapter change (a year- or month-only
     milestone on a row where one chapter ends and the next begins in that year or month) snaps onto that border.
     Labels keep saying "2000" (the precision), never a made-up day. */
  T.YEAR_ANCHOR = "07-01";
  T.anchor = function (d, precision) { d = day10(d); if (!d) return d; return precision === "year" ? d.slice(0, 4) + "-" + T.YEAR_ANCHOR : d; };
  var rowKey = function (line) { var r = String(line || "").split(".")[0]; return r === "work" ? "study" : r; };
  /* chapters: [{ start, end, start_precision, end_precision, line }] (already anchored); milestones: [{ date, precision,
     line, kind }] → each milestone gets drawn_at (the date it is drawn on) and snapped: true when it moved to a border */
  T.snapMilestones = function (milestones, chapters) {
    var borders = {};
    (chapters || []).forEach(function (c) { var r = rowKey(c.line); (borders[r] = borders[r] || []); if (c.start) borders[r].push(c.start); if (c.end) borders[r].push(c.end); });
    // a border is a day where one chapter of the row ends and another begins (within 2 days), else any chapter start
    var real = {}; Object.keys(borders).forEach(function (r) { var list = borders[r].slice().sort(), out = []; list.forEach(function (d, i) { if (i && Math.abs(T.ms(d) - T.ms(list[i - 1])) <= 2 * 864e5) out.push(list[i - 1]); }); real[r] = { pairs: out, all: list }; });
    (milestones || []).forEach(function (m) {
      var p = m.precision || "day", d = T.anchor(m.date, p); m.drawn_at = d; m.snapped = false;
      if (p === "day" || !d) return;
      var r = real[rowKey(m.line)]; if (!r) return;
      var same = function (b) { return p === "year" ? b.slice(0, 4) === m.date.slice(0, 4) : b.slice(0, 7) === m.date.slice(0, 7); };
      var hit = r.pairs.filter(same)[0] || ((m.kind === "move" || m.chapter_id) ? r.all.filter(same)[0] : null);
      if (hit) { m.drawn_at = hit; m.snapped = true; }
    });
    return milestones;
  };
  /* V2.9.2 add-on: one way to build every metric line on the Life timeline (sleep and stress, net worth …).
     points: [[YYYY-MM-DD, value], …] in any order (one per day; several on a day are averaged). A gap of up to maxGap
     missing days (default 2) is bridged: the line goes on and the bridge is returned so it can be drawn dashed; a longer
     gap ends the line and a new segment starts. Smoothing is a centred mean over the days that exist within `window`
     calendar days (default 7; 1 = none), so it never needs complete weeks, and the line ends on the last data day.
     → { segments: [[[date, value], …], …], bridges: [[[d1, v1], [d2, v2]], …], first, last } */
  T.metricLine = function (points, opt) {
    opt = opt || {}; var maxGap = opt.maxGap == null ? 2 : opt.maxGap, win = opt.window == null ? 7 : opt.window, by = {};
    (points || []).forEach(function (p) { var d = day10(p[0]), v = +p[1]; if (!d || p[1] == null || isNaN(v)) return; (by[d] = by[d] || []).push(v); });
    var days = Object.keys(by).sort(), raw = days.map(function (d) { return [d, by[d].reduce(function (a, b) { return a + b; }, 0) / by[d].length]; });
    var dn = function (d) { return Math.round(T.ms(d) / 864e5); }, half = Math.floor(win / 2), segs = [], bridges = [], cur = [];
    raw.forEach(function (p, i) {
      var x = dn(p[0]), sum = 0, n = 0;
      for (var j = i; j >= 0 && x - dn(raw[j][0]) <= half; j--) { sum += raw[j][1]; n++; }
      for (j = i + 1; j < raw.length && dn(raw[j][0]) - x <= half; j++) { sum += raw[j][1]; n++; }
      var q = [p[0], win > 1 ? sum / n : p[1]];
      if (cur.length) { var gap = x - dn(cur[cur.length - 1][0]) - 1; if (gap > maxGap) { segs.push(cur); cur = []; } else if (gap > 0) bridges.push([cur[cur.length - 1], q]); }
      cur.push(q);
    });
    if (cur.length) segs.push(cur);
    return { segments: segs, bridges: bridges, first: days[0] || null, last: days[days.length - 1] || null };
  };
  /* V2.9.2 add-on: a stretch from a first to a last day (an experience, a trip): null when there is no later last day.
     → { start, end (the last day, inclusive), endExclusive (the day after, where a bar ends), days }. The Life map and the
     Spirit page draw a bar from start to endExclusive with their own minimum width; a point stays a dot. */
  T.stretchOf = function (start, end) {
    var a = day10(start), b = day10(end); if (!a || !b || b <= a) return null;
    return { start: a, end: b, endExclusive: T.add(b, 1), days: T.diff(a, b) + 1 };
  };
  /* V2.9.2: dated Admin tasks between two dates (the Life map shows them at week zoom; done ones faded) */
  T.adminTasks = function (raw, from, to) {
    var ix = T.index(raw), out = [];
    (raw.actions || []).forEach(function (a) {
      if (a.archived_at || a.someday || !a.date || a.kind === "deadline") return; var pil = T.pillarOfAction(a, ix); if (pil !== "admin" && pil !== "planner") return;
      var d = day10(a.date); if (d < from || d > to) return; out.push({ id: a.id, title: a.title, date: d, done: !!a.done });
    });
    return out.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  };
  T.COLOUR_NAMES = { teal: "#008080", blue: "#1F5FBF", navy: "#1B2F6B", green: "#2E7D32", olive: "#6B7A1E", lime: "#7CB518", red: "#C62828", crimson: "#A3122B", orange: "#E67E22", amber: "#D4A017", yellow: "#C9A400", gold: "#B8860B", purple: "#6A3FA0", violet: "#7E57C2", pink: "#D63384", magenta: "#B0228C", brown: "#8B5A2B", grey: "#6B6B6B", gray: "#6B6B6B", black: "#222222", cyan: "#0097A7", turquoise: "#1AA39A", indigo: "#3F3DA8", coral: "#E9705A", mint: "#3FA58A", slate: "#4A5868" };
  var hexRgb = function (h) { var m = /^#?([0-9a-f]{6})$/i.exec(String(h || "").trim()); if (!m) return null; var n = parseInt(m[1], 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
  var rgbHex = function (c) { return "#" + c.map(function (v) { var s = Math.max(0, Math.min(255, Math.round(v))).toString(16); return s.length < 2 ? "0" + s : s; }).join("").toUpperCase(); };
  var lum = function (c) { var a = c.map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2]; };
  T.contrast = function (h1, h2) { var a = lum(hexRgb(h1)), b = lum(hexRgb(h2)); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); };
  var toHsl = function (c) { var r = c[0] / 255, g2 = c[1] / 255, b = c[2] / 255, mx = Math.max(r, g2, b), mn = Math.min(r, g2, b), l = (mx + mn) / 2, h = 0, s = 0; if (mx !== mn) { var d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g2 - b) / d + (g2 < b ? 6 : 0) : mx === g2 ? (b - r) / d + 2 : (r - g2) / d + 4; h /= 6; } return [h, s, l]; };
  var fromHsl = function (h, s, l) { if (!s) return [l * 255, l * 255, l * 255]; var q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q, f = function (t) { if (t < 0) t += 1; if (t > 1) t -= 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; }; return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255]; };
  T.GROUND = { light: "#F1EEE7", dark: "#16191D" };
  var passFor = function (hex, ground, darker) {
    if (T.contrast(hex, ground) >= 4.5) return hex;
    var hsl = toHsl(hexRgb(hex)), l = hsl[2];
    for (var i = 0; i < 100; i++) { l += darker ? -0.01 : 0.01; if (l < 0 || l > 1) break; var c = rgbHex(fromHsl(hsl[0], hsl[1], l)); if (T.contrast(c, ground) >= 4.5) return c; }
    return darker ? "#1B1B19" : "#F4F1EA";
  };
  T.laneColour = function (input) {
    var key = String(input || "").trim().toLowerCase(), PC = g.PPColour, hex = (PC && PC.parse(input)) || T.COLOUR_NAMES[key] || (hexRgb(key) ? rgbHex(hexRgb(key)) : null);   // V2.9.2: PPColour (_shared/colour.js) reads names like "light orange"
    if (!hex) return { error: "unknown colour \"" + input + "\"; say a colour name (" + Object.keys(T.COLOUR_NAMES).slice(0, 12).join(", ") + " …) or a hex like #2A9D8F" };
    var light = passFor(hex, T.GROUND.light, true), dark = passFor(hex, T.GROUND.dark, false), adjusted = [];
    if (light !== hex) adjusted.push("light"); if (dark !== hex) adjusted.push("dark");
    return { input: String(input).trim(), hex: hex, light: light, dark: dark, adjusted: adjusted };
  };
  T.IMPORTANCE = ["small", "medium", "big"];

  T._ = { union: union, cut: cut, total: total, windowParts: windowParts, rule: rule };
  g.PPTime = T;
  if (typeof module !== "undefined" && module.exports) module.exports = T;
})(typeof globalThis !== "undefined" ? globalThis : this);
