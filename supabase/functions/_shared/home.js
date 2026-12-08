/* PPHomeBrief (V2.9.1): Home's three answers, built from rows. Shared by the Home page (home/home.js through
   index.html) and the connector (get_today_overview, the voice tool today), so what is heard matches what is seen.
   Pure: rows in, answers out. No database, no DOM. Callers pass the Berlin day (today) and the minute of the day (nowMin).

   1. howAmI   last night's sleep (score, hours), today's mood (the owner's word when logged, else the reading, marked),
               Body Battery, the Spirit curve word. A missing number is "not in yet", never 0. No mood score, no trend
               words ("recovery", "improving"): only where things are.
   2. needsMe  today as a timeline: events, time blocks and the work block as bars with their length, timed tasks as
               points, a now marker, what is past greyed; untimed tasks due today; overdue as one count with the top
               three; anything waiting on the owner as one line.
   3. week     one row per pillar: this week so far against the usual week (the mean of the last eight weeks), and one
               plain sentence. Each pillar's measure is its page's key number (DECISIONS.md, "V2.9.1 — Home").
               A pillar without a measure here shows as coming, never with a made-up value.
   Plus sinceYesterday (at most one line), syncProblem (at most one line; V2.9.8: never Garmin or Hevy, see MANUAL),
   sourceNotes (V2.9.8: the quiet "last updated" line per source) and summaryNudge (after 21:00 without a
   day summary). say(brief) is the same answer as one short spoken paragraph, in the same order. */
(function (g) {
  var B = {};
  var NOT_IN = "not in yet";
  B.NOT_IN = NOT_IN;
  var num = function (v) { return v == null || v === "" || isNaN(+v) ? null : +v; };
  var pad = function (n) { return (n < 10 ? "0" : "") + n; };
  var mins = function (t) { if (!t) return null; var m = /^(\d{1,2}):(\d{2})/.exec(String(t)); return m ? +m[1] * 60 + +m[2] : null; };
  var hhmm = function (m) { m = Math.max(0, Math.min(1439, Math.round(m))); return pad(Math.floor(m / 60)) + ":" + pad(m % 60); };
  var day = function (s) { return s ? String(s).slice(0, 10) : null; };
  var add = function (d, n) { var x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  var dow = function (d) { return (new Date(d + "T12:00:00Z").getUTCDay() + 6) % 7; };           // 0 = Monday
  var monday = function (d) { return add(d, -dow(d)); };
  var cap = function (s) { s = String(s || ""); return s.charAt(0).toUpperCase() + s.slice(1); };
  B.hhmm = hhmm; B.mins = mins; B.monday = monday; B.addDays = add;
  var P = function () { return g.PPPillars || null; };
  var pillarName = function (k) { var p = P(); return p ? p.name(k) : k; };
  var pillarToken = function (k) { var p = P(); return k && p ? p.token(k) : "none"; };

  /* ---------------- 1. How am I today ---------------- */
  /* o: { health: today's health_daily row (last night) or null, mood: PPSpirit.mood(...) for today or null,
          curveWord: PPSpirit's curve word or null, score: PPHealthScore.compute(...) or null } */
  /* V2.9.3: o.when "past" | "future" | "today" (default): Home can show another day. A past day's Body Battery is
     that day's high (a "now" reading belongs to today only); a future day has no readings: every line "not yet". */
  B.howAmI = function (o) {
    o = o || {};
    var when = o.when === "past" || o.when === "future" ? o.when : "today";
    if (when === "future") {
      var ahead = function (k, l) { return { key: k, label: l, value: "not yet", note: null, missing: true }; };
      return { when: when, sleep: { score: null, minutes: null, hours: null, missing: true, value: "not yet", note: null }, mood: { word: null, by: null, missing: true, value: "not yet", note: null },
        body_battery: { value: "not yet", number: null, missing: true, note: null }, spirit: { word: null, missing: true, value: "not yet", note: null }, health_score: null,
        lines: [ahead("sleep", "Sleep"), ahead("mood", "Mood"), ahead("body_battery", "Body Battery"), ahead("spirit", "Spirit")] };
    }
    var h = o.health || null, m = o.mood || null;
    if (h && when === "past" && h.body_battery_high != null) { h = Object.assign({}, h, { body_battery_now: null }); }
    var sMin = h ? num(h.sleep_minutes_corrected != null ? h.sleep_minutes_corrected : h.sleep_minutes) : null, sScore = h ? num(h.sleep_score) : null;
    var hours = sMin != null ? Math.floor(sMin / 60) + " h " + pad(Math.round(sMin % 60)) : null;
    var sleep = { score: sScore, minutes: sMin, hours: hours, missing: sScore == null && sMin == null,
      value: sScore == null && sMin == null ? NOT_IN : [sScore != null ? String(Math.round(sScore)) : null, hours].filter(Boolean).join(" · "),
      note: sScore == null && sMin == null ? null : sScore == null ? "score " + NOT_IN : sMin == null ? "hours " + NOT_IN : null };
    var mood;
    if (!m || (m.amplitude == null && !m.emotion && !m.label)) mood = { word: null, by: null, missing: true, value: NOT_IN, note: null };
    else {
      var mine = m.source === "you" || m.source === "check-in";
      var w = mine ? (m.emotion || (m.label ? String(m.label).toLowerCase() : m.word)) : [m.label ? String(m.label).toLowerCase() : m.word, m.emotion].filter(Boolean).join(", ");
      mood = { word: w || null, by: mine ? "you" : "reading", missing: !w, value: w || NOT_IN, note: !w ? null : mine ? "your word" : "a reading, not logged" };
    }
    var bbv = h ? num(h.body_battery_now != null ? h.body_battery_now : h.body_battery_high) : null;
    var bb = { value: bbv == null ? NOT_IN : String(Math.round(bbv)), number: bbv, missing: bbv == null, note: bbv == null ? null : h.body_battery_now != null ? (when === "past" ? "last reading that day" : "now") : when === "past" ? "highest that day" : "highest today" };
    var cw = o.curveWord || null;
    var spirit = { word: cw, missing: !cw, value: cw || NOT_IN, note: null };
    var sc = o.score && num(o.score.score) != null ? { score: num(o.score.score), word: o.score.word || null, parts: o.score.parts || null, missing: o.score.missing || [] } : null;
    return {
      when: when, sleep: sleep, mood: mood, body_battery: bb, spirit: spirit, health_score: sc,
      lines: [{ key: "sleep", label: "Sleep", value: sleep.value, note: sleep.note, missing: sleep.missing },
        { key: "mood", label: "Mood", value: mood.value, note: mood.note, missing: mood.missing },
        { key: "body_battery", label: "Body Battery", value: bb.value, note: bb.note, missing: bb.missing },
        { key: "spirit", label: "Spirit", value: spirit.value, note: null, missing: spirit.missing }]
    };
  };

  /* ---------------- 2. What needs me ---------------- */
  /* o: { today, nowMin,
          occs: today's items [{ id, title, kind: event|task|deadline|block|habit, time "HH:MM"|null, minutes, allDay, pillar, done, repeats, table }],
          overdue: [{ id, title, date, priority, pillar }], work: { start: "09:00", end: "17:00" } | null (today's work block, only when set),
          waiting: ["2 suggestions to approve", …], main: { id, title } | null (today's main thing),
          V2.9.3 (Home shows any day; all optional, the connector's calls are unchanged):
          mode: "today" (default) | "past" | "future"
          happened: { workouts: [{ id, title, start "HH:MM", minutes }], stays: PPPlaces.day(...).stays, done: [{ id, title, pillar, repeats }] }
            what happened that day (today so far, or a past day): workouts as bars, place stays as their own band,
            tasks done that day that the timeline does not already show } */
  B.BAR_KINDS = { event: 1, block: 1, work: 1, habit: 1, workout: 1 };
  B.needsMe = function (o) {
    o = o || {};
    var mode = o.mode === "past" || o.mode === "future" ? o.mode : "today", hp = o.happened || {};
    var now = mode === "today" ? num(o.nowMin) : null, tl = [], allDay = [], untimed = [];
    (o.occs || []).forEach(function (x) {
      if (!x || !x.title) return;
      var start = x.allDay ? null : mins(x.time), k = x.kind || "task", pk = x.pillar || null;
      var base = { id: x.id || null, title: x.title, kind: k, pillar: pk, token: pillarToken(pk), done: !!x.done, repeats: !!x.repeats, table: x.table || null };
      if (start == null) { if (k === "event" || k === "block") allDay.push(base); else untimed.push(base); return; }
      var bar = !!B.BAR_KINDS[k], len = num(x.minutes) || (bar ? 60 : 0), end = bar ? Math.min(1440, start + len) : null;
      tl.push(Object.assign(base, { start: hhmm(start), end: end != null ? hhmm(Math.min(1439, end)) : null, startMin: start, endMin: end, point: !bar, past: now != null && (bar ? end <= now : start < now) }));
    });
    (hp.workouts || []).forEach(function (w) {
      var st = mins(w && w.start); if (!w || st == null) return;
      var len = num(w.minutes) || 45, en = Math.min(1440, st + len);
      tl.push({ id: null, workout_id: w.id || null, title: w.title || "Workout", kind: "workout", pillar: "health", token: pillarToken("health"), done: false, repeats: false, table: "workouts",
        start: hhmm(st), end: hhmm(Math.min(1439, en)), startMin: st, endMin: en, point: false, past: now != null && en <= now });
    });
    var stays = (hp.stays || []).filter(function (x) { return x && num(x.startMin) != null && num(x.endMin) != null && x.endMin > x.startMin; }).map(function (x) {
      var a = Math.max(0, x.startMin), b = Math.min(1440, x.endMin);
      return { name: x.name || "a place", home: !!x.home, work: !!x.work, start: hhmm(a), end: hhmm(Math.min(1439, b)), startMin: a, endMin: b, minutes: b - a, past: now != null && b <= now };
    }).filter(function (x) { return x.endMin > x.startMin; });
    if (o.work && mins(o.work.start) != null && mins(o.work.end) != null) {
      var ws = mins(o.work.start), we = mins(o.work.end);
      tl.push({ id: null, title: "Work", kind: "work", pillar: "work", token: pillarToken("work"), done: false, start: hhmm(ws), end: hhmm(we), startMin: ws, endMin: we, point: false, past: now != null && we <= now });
    }
    tl.sort(function (a, b) { return a.startMin - b.startMin || (a.point ? 1 : 0) - (b.point ? 1 : 0) || (b.endMin || 0) - (a.endMin || 0) || String(a.title).localeCompare(String(b.title)); });
    var open = untimed.filter(function (t) { return !t.done; });
    var od = (o.overdue || []).slice().sort(function (a, b) { return String(a.priority || "P9").localeCompare(String(b.priority || "P9")) || String(a.date).localeCompare(String(b.date)); });
    // V2.9.2: an item may be { text, go, label }: go is where it is fixed (a page key), label the link's words
    var wt = (o.waiting || []).filter(Boolean).map(function (x) { return typeof x === "string" ? { text: x, go: null, label: null } : x && x.text ? { text: x.text, go: x.go || null, label: x.label || null } : null; }).filter(Boolean);
    var real = tl.filter(function (x) { return x.kind !== "work"; });
    // tasks done that day that the timeline and the untimed list do not show already (a past day, or today so far)
    var seen = {}; tl.concat(untimed).forEach(function (x) { if (x.id) seen[x.id] = 1; });
    var doneList = (hp.done || []).filter(function (x) { return x && x.title && !(x.id && seen[x.id]); }).map(function (x) { seen[x.id] = 1; return { id: x.id || null, title: x.title, kind: "task", pillar: x.pillar || null, token: pillarToken(x.pillar || null), done: true, repeats: !!x.repeats }; });
    var doneDay = untimed.filter(function (t) { return t.done; }).concat(doneList);
    var empty = !real.length && !open.length && !allDay.length && (mode === "today" || (!doneDay.length && !stays.length));
    var emptyLine = !empty ? null : mode === "past" ? "Nothing was logged on this day." : mode === "future" ? (o.work && tl.length ? "Nothing planned around work yet." : "Nothing planned yet.") : (o.work && tl.length ? "Nothing planned around work today." : "Nothing planned today. A quiet day.");
    return {
      mode: mode, stays: stays, done_list: mode === "future" ? [] : doneDay,
      now: now == null ? null : hhmm(now), nowMin: now,
      timeline: tl, all_day: allDay, untimed: open, untimed_done: untimed.length - open.length,
      overdue: { count: od.length, top: od.slice(0, 3).map(function (x) { return { id: x.id || null, title: x.title, date: x.date || null, pillar: x.pillar || null }; }),
        all: od.map(function (x) { return { id: x.id || null, title: x.title, date: x.date || null, pillar: x.pillar || null, priority: x.priority || null }; }) },   // V2.9.6: Home's list (P0s first)
      waiting: wt.length ? { count: wt.length, line: cap(wt.map(function (x) { return x.text; }).join("; ")) + ".", items: wt } : null,
      main: o.main && o.main.title ? { id: o.main.id || null, title: o.main.title } : null,
      empty: empty, empty_line: emptyLine
    };
  };

  /* ---------------- 3. How is the week going ---------------- */
  /* The usual week: the mean of the last eight full weeks, counted only from the first week that has any data for that
     measure (so a table that started three weeks ago is not averaged with empty weeks). For "so far" measures the
     sentence compares with the usual by the same weekday; the faint mark on the bar is the usual whole week. */
  var WEEKS = 8;
  B.WEEKS = WEEKS;
  function spans(today) {
    var mon = monday(today), k = dow(today), out = { mon: mon, sun: add(mon, 6), now: { from: mon, to: today }, past: [] };
    for (var i = 1; i <= WEEKS; i++) { var m = add(mon, -7 * i); out.past.push({ from: m, to: add(m, 6), toDate: add(m, k) }); }
    return out;
  }
  function seriesOf(dated) {   // dated: [{ date, value }] → sum(from, to), first date
    var by = {}, first = null;
    dated.forEach(function (x) { var d = day(x.date); if (!d) return; by[d] = (by[d] || 0) + (num(x.value) == null ? 1 : +x.value); if (!first || d < first) first = d; });
    var keys = Object.keys(by);
    return { first: first, sum: function (f, t) { var s = 0; keys.forEach(function (d) { if (d >= f && d <= t) s += by[d]; }); return s; } };
  }
  function distinctOf(dated) {   // dated: [{ date, key }] → distinct keys(from, to)
    var first = null; dated.forEach(function (x) { var d = day(x.date); if (d && (!first || d < first)) first = d; });
    return { first: first, sum: function (f, t) { var seen = {}, n = 0; dated.forEach(function (x) { var d = day(x.date); if (d && d >= f && d <= t && x.key != null && !seen[x.key]) { seen[x.key] = 1; n++; } }); return n; } };
  }
  function stats(S, sp, first) {
    var weeks = sp.past.filter(function (w) { return first && w.to >= first; });
    var mean = function (f) { return weeks.length ? weeks.reduce(function (a, w) { return a + f(w); }, 0) / weeks.length : null; };
    return { this_week: S(sp.now.from, sp.now.to), usual_full: mean(function (w) { return S(w.from, w.to); }), usual_to_date: mean(function (w) { return S(w.from, w.toDate); }), weeks_counted: weeks.length };
  }
  var r1 = function (v) { return v == null ? null : Math.round(v * 10) / 10; };
  var hTxt = function (v) { return String(r1(v)).replace(/\.0$/, "").replace(".", ",") + " h"; };
  function compare(v, u, small) {
    if (u == null || v == null) return null;
    var tol = Math.max(small, Math.abs(u) * 0.15);
    return Math.abs(v - u) <= tol ? "about" : v > u ? "more" : "less";
  }
  /* raw: { workouts, spend: fin_transactions rows (date, amount, kind, internal), moments: person_moments rows,
            experiences, actions, projects, goals, settings (planner_settings), T: the PPTime raw (today, nowMin, …) or null }
     pillars: the pillar list (pillars table rows or PPPillars.LIST) */
  B.week = function (o) {
    o = o || {};
    var today = o.today, sp = spans(today), raw = o.raw || {}, T = o.T || g.PPTime || null, Pp = P();
    var list = (o.pillars && o.pillars.length ? o.pillars : (Pp ? Pp.LIST : [])).filter(function (p) { return !p.archived_at; }).slice().sort(function (a, b) { return (a.position || 0) - (b.position || 0); });
    var rows = [], stats = o.stats || null;
    /* V2.9.2: each row's main number is the pillar's own stat (get_<pillar>_stat: the same value as the pillar page,
       get_character and the Character view); the week against the usual week is the small second line. */
    var put = function (row) {
      var s = stats ? (stats[row.pillar] || (row.pillar === "admin" ? stats.planner : null)) : null;
      var second = row.line.indexOf(row.name + ": ") === 0 ? row.line.slice(row.name.length + 2) : row.line;
      if (row.pillar === "admin" && s && s.overdue) second = s.overdue + " overdue · " + second;
      var ok = !!(s && s.status === "ok" && s.display != null && s.display !== "—");
      row.stat = s ? { value: s.value == null ? null : s.value, display: s.display == null ? null : s.display, label: s.label || "", status: s.status || null, trend: s.trend || null, trend_good: s.trend_good == null ? null : s.trend_good, as_of: s.as_of || null, note: s.note || null, overdue: s.overdue == null ? null : s.overdue } : null;
      row.main = ok ? String(s.display) : null; row.main_label = ok ? s.label || "" : null;
      row.main_status = s ? (ok ? "ok" : s.status || "no_data") : stats ? "coming" : null;
      row.second = row.status === "coming" ? null : second;
      // line stays the week sentence (older callers); main_line is the stat; say_line both (money without its amount)
      var lab = row.main_label && String(row.main).toLowerCase().indexOf(row.main_label.split(" ")[0].toLowerCase()) < 0 ? " " + row.main_label : "";   // "0 open", not "0 open open work tasks"
      row.main_line = ok ? row.name + ": " + (row.main_label === "score" ? "score " + row.main : row.main + lab) : null;   // V2.9.3: "Health: score 81"
      row.say_line = !ok ? row.line : row.pillar === "money" ? row.name + ": " + (row.second || "net worth counted") : row.main_line + (row.second ? "; " + row.second : "");
      rows.push(row);
    };
    list.forEach(function (p) {
      var key = Pp ? Pp.alias(p.key) : p.key, name = p.key === "admin" || p.key === "planner" || p.key === "maintenance" ? "Admin" : (p.name || pillarName(key));
      var M = MEASURE[key], row = { pillar: key, name: name, token: p.colour_token || pillarToken(key) };
      if (!M) { put(Object.assign(row, { status: "coming", measure: null, line: name + ": coming" })); return; }
      var r; try { r = M(raw, sp, today, T); } catch (e) { r = null; }
      if (!r || r.status === "no_data") { put(Object.assign(row, { status: "no_data", measure: r && r.measure || null, this_week: null, usual: null, line: name + ": " + (r && r.empty || NOT_IN) })); return; }
      var u = r.so_far ? r.usual_to_date : r.usual_full, cmp = r.weeks_counted ? compare(r.this_week, u, r.small) : null;
      var max = Math.max(r.this_week || 0, r.usual_full || 0) || 1;
      put(Object.assign(row, { status: "ok", measure: r.measure, unit: r.unit, so_far: !!r.so_far,
        this_week: r1(r.this_week), usual: r1(r.usual_full), usual_by_now: r1(r.usual_to_date), weeks_counted: r.weeks_counted, compare: cmp,
        bar: { value: Math.round((r.this_week || 0) / max * 100), usual: r.usual_full == null ? null : Math.round(r.usual_full / max * 100) },
        line: name + ": " + r.say(r.this_week, u, cmp) }));
    });
    return rows;
  };
  var usualTxt = function (cmp, words) { return cmp == null ? "no usual week yet" : cmp === "about" ? "about usual" : cmp === "more" ? words[0] : words[1]; };
  var countSay = function (one, many, extra) {
    return function (v, u, cmp) {
      var n = Math.round(v), base = n + " " + (n === 1 ? one : many) + (extra || "");
      if (cmp == null) return base + ", no usual week yet";
      if (cmp === "about") return base + ", about usual";
      var ur = Math.round(u); return base + ", usual " + (ur === 0 && u > 0 ? "less than 1" : ur);
    };
  };
  var MEASURE = {
    /* Health: workouts this week (the Health page's Training count: one row in workouts per session) */
    health: function (raw, sp) {
      var w = (raw.workouts || []).filter(function (x) { return !x.archived_at && x.date; }), S = distinctOf(w.map(function (x) { return { date: x.date, key: x.id || (x.date + (x.started_at || "")) }; }));
      if (!w.length) return { status: "no_data", measure: "workouts", empty: "no workouts read yet" };
      return Object.assign(stats(S.sum, sp, S.first), { measure: "workouts", unit: "workouts", so_far: true, small: 0.5, say: countSay("workout", "workouts", " this week") });
    },
    /* Money: spending this week (the Money page's monthly spending, by week: outgoing, not between my own accounts, not invested) */
    money: function (raw, sp) {
      var t = (raw.spend || []).filter(function (x) { return !x.archived_at && !x.internal && x.kind !== "internal" && x.kind !== "investment" && num(x.amount) != null && +x.amount < 0; });
      if (!(raw.spend || []).length) return { status: "no_data", measure: "spending", empty: "no transactions read yet" };
      var S = seriesOf(t.map(function (x) { return { date: x.date, value: -x.amount }; }));
      var all = seriesOf((raw.spend || []).map(function (x) { return { date: x.date, value: 0 }; }));
      return Object.assign(stats(S.sum, sp, all.first), { measure: "spending", unit: "EUR", so_far: true, small: 10,
        say: function (v, u, cmp) { return cmp == null ? "spending this week counted, no usual week yet" : cmp === "about" ? "spent about as usual this week" : cmp === "more" ? "spent more than usual this week" : "spent less than usual this week"; } });
    },
    /* Time and Place: free hours this week (the Time page's key number), the whole week, against the usual week's */
    time: function (raw, sp, today, T) {
      var R = raw.T; if (!T || !R) return { status: "no_data", measure: "free hours", empty: NOT_IN };
      var free = function (m) { return T.hours(T.week(R, m).free); }, past = sp.past.map(function (w) { return free(w.from); });
      var thisW = free(sp.mon), u = past.length ? past.reduce(function (a, b) { return a + b; }, 0) / past.length : null;
      return { this_week: thisW, usual_full: u, usual_to_date: u, weeks_counted: past.length, measure: "free hours", unit: "h", so_far: false, small: 2,
        say: function (v, uu, cmp) { return "the whole week " + hTxt(v) + " free" + (cmp == null ? ", no usual week yet" : cmp === "about" ? ", about usual" : ", usual " + hTxt(uu)); } };
    },
    /* Work: hours on work this week (the Work page's hours, from Time), only once work hours are set */
    work: function (raw, sp, today, T) {
      var R = raw.T; if (!T || !R) return { status: "no_data", measure: "work hours", empty: NOT_IN };
      if (!T.settings(R.settings).workSet) return { status: "no_data", measure: "work hours", empty: "hours count once your work hours are set (Time › My week)" };
      var h = function (f, t) { var x = T.hoursByPillar(R, f, t).pillars.filter(function (p) { return p.pillar === "work"; })[0]; return x ? x.hours : 0; };
      var first = null; (R.actions || []).concat(R.events || []).forEach(function (a) { if (a.date && (!first || a.date < first)) first = a.date; });
      return Object.assign(stats(h, sp, first), { measure: "work hours", unit: "h", so_far: true, small: 2,
        say: function (v, u, cmp) { return hTxt(v) + " on work this week" + (cmp == null ? ", no usual week yet" : cmp === "about" ? ", about usual" : ", usual " + hTxt(u)); } });
    },
    /* People: people I was in touch with this week (person_moments marked as a contact), each person once */
    people: function (raw, sp) {
      var m = (raw.moments || []).filter(function (x) { return !x.archived_at && x.is_contact && x.person_id && (x.kind || "moment") !== "change"; });
      if (!m.length) return { status: "no_data", measure: "people in touch", empty: "no contacts logged yet" };
      var S = distinctOf(m.map(function (x) { return { date: x.date, key: x.person_id }; }));
      return Object.assign(stats(S.sum, sp, S.first), { measure: "people in touch", unit: "people", so_far: true, small: 0.5,
        say: function (v, u, cmp) { var n = Math.round(v); return "in touch with " + n + (n === 1 ? " person" : " people") + " this week, " + usualTxt(cmp, ["more than usual", "fewer than usual"]); } });
    },
    /* Spirit: experiences this week (what feeds life force, the Spirit page's second number). No mood score here. */
    spirit: function (raw, sp) {
      var e = (raw.experiences || []).filter(function (x) { return !x.archived_at && x.status !== "planned" && x.date; });
      if (!e.length) return { status: "no_data", measure: "experiences", empty: "no experiences logged yet" };
      var S = distinctOf(e.map(function (x) { return { date: x.date, key: x.id || x.title + x.date }; }));
      return Object.assign(stats(S.sum, sp, S.first), { measure: "experiences", unit: "experiences", so_far: true, small: 0.5, say: countSay("experience", "experiences", " this week") });
    },
    /* Admin: admin tasks done this week (the Admin page's week counter), each repeat counted on its day */
    admin: function (raw, sp) {
      var Pp = P(), pj = {}, gl = {};
      (raw.goals || []).forEach(function (x) { gl[x.id] = x; });
      (raw.projects || []).forEach(function (x) { pj[x.id] = x; });
      var parentOf = function (a) { if (a.parent_type === "project" && pj[a.parent_id]) { var p = pj[a.parent_id], gp = p.goal_id && gl[p.goal_id] ? Pp.of(gl[p.goal_id]) : null; return Pp.of(p, gp); } if (a.parent_type === "goal" && gl[a.parent_id]) return Pp.of(gl[a.parent_id]); return null; };
      var done = [], any = false;
      (raw.actions || []).forEach(function (a) {
        if (a.archived_at || !Pp || Pp.of(a, parentOf(a)) !== "admin") return; any = true;
        if (a.recurrence) (a.recurrence_done || []).forEach(function (d) { done.push({ date: d, key: a.id + "@" + d }); });
        else if (a.done) done.push({ date: day(a.done_at) || a.date, key: a.id });
      });
      if (!any) return { status: "no_data", measure: "admin tasks done", empty: "no admin tasks yet" };
      var S = distinctOf(done), first = null; (raw.actions || []).forEach(function (a) { var d = day(a.created_at) || a.date; if (d && (!first || d < first)) first = d; });
      return Object.assign(stats(S.sum, sp, S.first || first), { measure: "admin tasks done", unit: "tasks", so_far: true, small: 0.5, say: countSay("task", "tasks", " done this week") });
    }
  };
  B.MEASURES = Object.keys(MEASURE);

  /* ---------------- since yesterday, the sync line, the summary nudge ---------------- */
  /* cands: [{ kind: experience|trip|music|place, text, at }], newest first wins within the order below. At most one line. */
  B.ORDER = ["experience", "trip", "music", "place"];
  /* V2.9.2: at is the date the thing HAPPENED (an experience's date, a milestone's date, the first play), never the
     date the record was saved; with today given, only what happened yesterday or today counts. */
  B.sinceYesterday = function (cands, today) {
    var from = today ? add(today, -1) : null;
    var c = (cands || []).filter(function (x) { if (!x || !x.text) return false; if (!from) return true; var d = day(x.at); return !!d && d >= from && d <= today; }).sort(function (a, b) { return B.ORDER.indexOf(a.kind) - B.ORDER.indexOf(b.kind) || String(b.at || "").localeCompare(String(a.at || "")); });
    return c.length ? { kind: c[0].kind, line: "Since yesterday: " + c[0].text + (c.length > 1 ? " (and " + (c.length - 1) + " more)" : "") + "." } : null;
  };
  /* A service is failing while its last failure is newer than its last success (the page's syncFailing). Garmin only
     counts once it failed on three separate days (meta.fail_days, distinct Berlin dates since the last good run; the
     old fail_streak ≥ 3 when fail_days is absent). Spotify and bank show as soon as they fail. */
  B.failing = function (r) { return !!(r && r.last_failed_at && (!r.last_ok_at || r.last_failed_at > r.last_ok_at) && r.reason); };
  B.garminDays = function (r) { var fd = r && r.meta && Array.isArray(r.meta.fail_days) ? r.meta.fail_days : null; return fd ? fd.length : (r && r.fail_streak) || 0; };
  B.garminCounts = function (r) { return B.failing(r) && B.garminDays(r) >= 3; };
  var TODO = { garmin: "Ask Claude to read Garmin in the browser, or run the login script again.", spotify: "Connect Spotify again in Settings › Music.", bank: "Open Money › Accounts and connect the bank again." };
  /* V2.9.8: sources whose automatic sync is switched off. Claude reads them in the browser (Garmin Connect, Hevy) and
     writes them through upsert_health, so a failed or missing automatic run is not a problem and never warns. To turn a
     sync back on, take its name out of this list (and switch its job back on: see ROLLBACK.md). */
  B.MANUAL = { garmin: true, hevy: true };
  B.manual = function (s) { return !!B.MANUAL[String(s || "").toLowerCase()]; };
  /* V2.9.8: a past day counts as complete once it was written at or after 17:00 Berlin that day (a morning write that is
     topped up later is no longer partial), or any time after it ended. dayStart(d) is the Berlin midnight in ms. */
  B.TOPUP_HOUR = 17;
  B.isPartial = function (date, syncedAt, today, dayStart) {
    var d = day(date); if (!d || !syncedAt || (today && d >= today)) return false;
    var at = new Date(syncedAt).getTime(); if (isNaN(at)) return false;
    var start = typeof dayStart === "function" ? dayStart(d) : new Date(d + "T00:00:00").getTime();
    return at < start + B.TOPUP_HOUR * 3600000;
  };
  /* V2.9.8: the quiet note per source where its data is shown: "Garmin · last updated 8 Dec, 17:40",
     "Hevy · last workout 7 Dec". o: { garmin: ISO time of the newest health_daily write, hevy: date of the newest workout }.
     No red, no key instructions. */
  var short = function (iso, withTime) {
    if (!iso) return null; var dt = new Date(/T/.test(iso) ? iso : iso + "T12:00:00"); if (isNaN(dt.getTime())) return null;
    var o = { day: "numeric", month: "short", timeZone: "Europe/Berlin" }; var s = dt.toLocaleDateString("en-GB", o);
    return withTime && /T/.test(iso) ? s + ", " + dt.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Europe/Berlin" }) : s;
  };
  B.sourceNote = function (k, v) {
    if (k === "garmin") return "Garmin · " + (v ? "last updated " + short(v, true) : "nothing saved yet");
    if (k === "hevy") return "Hevy · " + (v ? "last workout " + short(day(v)) : "no workout saved yet");
    return null;
  };
  B.sourceNotes = function (o) { o = o || {}; return ["garmin", "hevy"].filter(function (k) { return k in o; }).map(function (k) { return { source: k, text: B.sourceNote(k, o[k]) }; }); };
  /* V2.9.8: a mail account (comm_accounts row) is failing only while its last failure is newer than its last successful
     read (search, fetch, attachment or sync: last_ok_at). Rows from before V2.9.8 (no such columns) fall back to status. */
  B.MAIL_GRACE_MIN = 60;
  B.mailFailing = function (m, now) {
    if (!m) return false;
    if ("last_ok_at" in m || "last_failed_at" in m) {
      if (!(m.last_failed_at && (!m.last_ok_at || m.last_failed_at > m.last_ok_at))) return false;
      // a dropped connection (not a refused password) is a failure only once no read has worked for an hour
      var pw = m.status === "reconnect" || /password|auth|login|credential|accept/i.test(String(m.last_error || ""));
      if (pw || !m.last_ok_at) return true;
      return (now == null ? Date.now() : +now) - Date.parse(m.last_ok_at) > B.MAIL_GRACE_MIN * 60000;
    }
    return m.status === "error" || m.status === "reconnect";
  };
  /* V2.9.8: tasks waiting on someone for longer than N days (planner_settings.waiting_days, default 7), longest first, as
     "What needs me" lines: "follow up: Sample form approval, waiting on the office 26 days". list: tasks with status, done,
     title, and waiting_since/waitingSince, waiting_on/waitingOn, status_changed_at (when the status changed). */
  B.WAIT_DAYS = 7;
  B.waitingOver = function (list, today, n) {
    var N = n != null && !isNaN(+n) ? +n : B.WAIT_DAYS, out = [];
    (list || []).forEach(function (a) {
      if (!a || a.done || a.archived_at || a.status !== "waiting") return;
      var since = day(a.waiting_since || a.waitingSince) || (a.status_changed_at ? new Date(a.status_changed_at).toLocaleDateString("en-CA", { timeZone: "Europe/Berlin" }) : null);
      if (!since) return;
      var days = Math.round((new Date(today + "T12:00:00Z") - new Date(since + "T12:00:00Z")) / 864e5), on = a.waiting_on || a.waitingOn || null;
      if (days > N) out.push({ id: a.id, title: a.title, on: on, since: since, days: days, text: "follow up: " + a.title + ", waiting" + (on ? " on " + on : "") + " " + days + " days", go: "command", label: "Open the task" });
    });
    return out.sort(function (x, y) { return y.days - x.days; });
  };
  B.syncProblem = function (rows) {
    var list = Array.isArray(rows) ? rows : Object.keys(rows || {}).map(function (k) { var r = rows[k]; return r && typeof r === "object" && !Array.isArray(r) && r.service ? r : null; }).filter(Boolean);
    var hit = null;
    list.forEach(function (r) {
      if (hit || !r || !r.service) return; var s = String(r.service);
      var kind = s === "garmin" ? "garmin" : s === "spotify" ? "spotify" : /bank|fin|gocardless|enable/i.test(s) ? "bank" : null;
      if (!kind || B.manual(s)) return;   // V2.9.8: Garmin and Hevy are read by Claude now, never a warning
      if (kind === "garmin" ? B.garminCounts(r) : B.failing(r)) {
        var n = kind === "garmin" ? B.garminDays(r) : null;
        hit = { service: s, line: (kind === "garmin" ? "Garmin has not synced: it failed on " + n + " separate days." : kind === "spotify" ? "Spotify has not synced." : "The bank has not synced.") + " " + TODO[kind], todo: TODO[kind], reason: r.reason || null };
      }
    });
    return hit;
  };
  B.NUDGE = "No summary yet today: say 'save my day' in your next chat.";
  /* o: { nowMin (Berlin), summaries: today's day_summaries rows } → the quiet line, or null */
  B.summaryNudge = function (o) {
    o = o || {}; if (num(o.nowMin) == null || o.nowMin < 21 * 60) return null;
    var cards = 0; (o.summaries || []).forEach(function (s) { if (!s.archived_at) cards += (s.cards || []).length; });
    return cards ? null : B.NUDGE;
  };

  /* ---------------- V2.9.3: one day in two lanes (Home's "What needs me") ----------------
     dayLanes(o) puts one day on one time axis in two lanes, side by side:
       planned   (Things) events and appointments with length, place and people; dated tasks and deadlines at their
                 time with project, pillar and a tick; tasks of the day without a time as a short list on top; the work
                 hours as a band; free gaps of an hour or more labelled ("1 h 30 free", today after now and future days)
       gathered  (data) conversation cards at the time Claude saved for them (a card without a time goes in a small
                 untimed list, never placed at a made-up time), notes and check-ins, workouts done, sleep (the block
                 from bedtime to waking, its score as a small mark), places with arrive and leave times, music sessions
     Pure: rows in, lanes out. Minutes are minutes of the Berlin day (a bedtime the evening before is negative, clipped
     to 00:00 on the axis). The page draws it (home/home.js); tested with made-up data (_Memory/tests/v293_home_lanes.cjs).
     o: { date, mode: today|past|future, nowMin,
          occs:  [{ id, title, kind: event|block|task|deadline|habit|workout, time "HH:MM"|null, minutes, allDay, pillar, done,
                   repeats, place, people: ["name"], project }],
          work:  { start, end } | null,
          gathered: { cards: [{ id, title, time, timeEnd, colour }], notes: [{ id, title, time }],
                      checkins: [{ time, energy, emotion, by }], workouts: [{ id, title, start, minutes }],
                      sleep: { bed, wake, score, minutes } | null, stays: [{ name, startMin, endMin, home, work, lat, lng }],
                      music: [{ min, track, artist }] } } */
  var dur = function (m) { m = Math.round(m); var h = Math.floor(m / 60), r = m % 60; return h ? h + " h" + (r ? " " + pad(r) : "") : r + " min"; };
  B.dur = dur;
  B.GATHER_LANES = [{ key: "time", label: "Places", short: "Places", always: true }, { key: "work", label: "Work", short: "Work" }, { key: "people", label: "People", short: "People" },
    { key: "health", label: "Health", short: "Health", always: true }, { key: "spirit", label: "Spirit", short: "Spirit", always: true }, { key: "money", label: "Money", short: "Money" },
    { key: "admin", label: "Admin", short: "Admin" }, { key: "none", label: "No pillar", short: "Other" }];
  B.LANE_PX = 56;   // px per hour on the page: a 15-minute item still reads
  B.dayLanes = function (o) {
    o = o || {};
    var mode = o.mode === "past" || o.mode === "future" ? o.mode : "today", now = mode === "today" ? num(o.nowMin) : null, G = o.gathered || {};
    var P = [], Pun = [], Gi = [], Gun = [];
    var past = function (end) { return now != null && end <= now; };
    (o.occs || []).forEach(function (x) {
      if (!x || !x.title) return;
      var k = x.kind || "task", st = x.allDay ? null : mins(x.time), pk = x.pillar || null;
      var base = { id: x.id || null, title: x.title, kind: k, pillar: pk, token: pillarToken(pk), done: !!x.done, repeats: !!x.repeats, place: x.place || null, people: (x.people || []).filter(Boolean), project: x.project || null,
        tick: !!x.id && (k === "task" || k === "deadline") };
      if (st == null) { if (k === "event" || k === "block") Pun.push(Object.assign(base, { allDay: true })); else Pun.push(base); return; }
      var bar = !!B.BAR_KINDS[k], len = num(x.minutes) || (bar ? 60 : 0), en = bar ? Math.min(1440, st + len) : st;
      P.push(Object.assign(base, { startMin: st, endMin: en, start: hhmm(st), end: bar ? hhmm(Math.min(1439, en)) : null, point: !bar, minutes: bar ? len : null, past: past(bar ? en : st + 1) }));
    });
    var work = o.work && mins(o.work.start) != null && mins(o.work.end) != null ? { startMin: mins(o.work.start), endMin: mins(o.work.end), start: hhmm(mins(o.work.start)), end: hhmm(mins(o.work.end)) } : null;
    if (work) work.past = past(work.endMin);
    // gathered
    (G.cards || []).forEach(function (c) {
      if (!c || !(c.title || c.text)) return; var a = mins(c.time), b = mins(c.timeEnd), pk = c.colour || c.pillar || null;
      var it = { id: c.id || null, kind: "card", title: c.title || "From our conversation", pillar: pk, token: pk === "time" ? "time" : pillarToken(pk) };
      if (a == null) { Gun.push(it); return; }
      Gi.push(Object.assign(it, { startMin: a, endMin: b != null && b > a ? b : a, start: hhmm(a), end: b != null && b > a ? hhmm(b) : null, point: !(b != null && b > a) }));
    });
    (G.notes || []).forEach(function (n) { var a = mins(n && n.time); if (!n || a == null) return; Gi.push({ id: n.id || null, kind: "note", title: n.title || "A note", pillar: "spirit", token: pillarToken("spirit"), startMin: a, endMin: a, start: hhmm(a), point: true }); });
    (G.checkins || []).forEach(function (c) { var a = mins(c && c.time); if (!c || a == null) return; var bits = [c.emotion || null, num(c.energy) != null ? "energy " + num(c.energy) : null].filter(Boolean);
      Gi.push({ id: null, kind: "checkin", title: "Check-in" + (bits.length ? ": " + bits.join(", ") : ""), pillar: "spirit", token: pillarToken("spirit"), startMin: a, endMin: a, start: hhmm(a), point: true }); });
    (G.workouts || []).forEach(function (w) { var a = mins(w && w.start); if (!w || a == null) return; var len = num(w.minutes) || 45, b = Math.min(1440, a + len);
      Gi.push({ id: w.id || null, kind: "workout", title: w.title || "Workout", pillar: "health", token: pillarToken("health"), startMin: a, endMin: b, start: hhmm(a), end: hhmm(Math.min(1439, b)), minutes: len, point: false }); });
    var sl = G.sleep || null;
    if (sl && (sl.bed || sl.wake)) {
      var bd = mins(sl.bed), wk = mins(sl.wake);
      if (bd != null && bd >= 12 * 60) bd -= 1440;   // a bedtime after noon is the evening before
      // V2.9.6: the label says the night in one line, "Sleep 00:46–08:29 · 72" (the score last, when there is one)
      if (bd != null && wk != null && wk > bd) Gi.push({ id: null, kind: "sleep", title: "Sleep " + hhmm(bd < 0 ? bd + 1440 : bd) + "–" + hhmm(wk) + (num(sl.score) != null ? " · " + Math.round(num(sl.score)) : ""), pillar: "health", token: pillarToken("health"), startMin: bd, endMin: wk,
        start: hhmm(bd < 0 ? bd + 1440 : bd), end: hhmm(wk), point: false, wake: wk });
      else if (wk != null) Gi.push({ id: null, kind: "sleep", title: "Woke up", pillar: "health", token: pillarToken("health"), startMin: wk, endMin: wk, start: hhmm(wk), point: true, mark: num(sl.score) != null ? String(Math.round(num(sl.score))) : null, markLabel: "sleep score" });
    }
    (G.stays || []).forEach(function (s) { if (!s || num(s.startMin) == null || num(s.endMin) == null || s.endMin <= s.startMin) return; var a = Math.max(0, s.startMin), b = Math.min(1440, s.endMin);
      Gi.push({ id: null, kind: "stay", title: s.name || "A place", home: !!s.home, pillar: "time", token: "time", startMin: a, endMin: b, start: hhmm(a), end: hhmm(Math.min(1439, b)), minutes: b - a, point: false, lat: s.lat == null ? null : s.lat, lng: s.lng == null ? null : s.lng }); });
    // V2.9.6: tasks ticked off that day, at the time they were ticked, in their pillar's lane (so Work, Admin and Money show)
    (G.done || []).forEach(function (t) { var a = mins(t && t.time); if (!t || !t.title || a == null) return; var pk = t.pillar || null;
      Gi.push({ id: t.id || null, kind: "done", title: "✓ " + t.title, pillar: pk, token: pillarToken(pk), startMin: a, endMin: a, start: hhmm(a), point: true }); });
    // music: plays within 20 minutes of each other make one session
    var mu = (G.music || []).filter(function (m) { return m && num(m.min) != null; }).sort(function (a, b) { return a.min - b.min; }), ses = null, sess = [];
    mu.forEach(function (m) { if (ses && m.min - ses.last <= 20) { ses.last = m.min; ses.n++; ses.artists[m.artist || ""] = (ses.artists[m.artist || ""] || 0) + 1; } else { ses = { first: m.min, last: m.min, n: 1, artists: {} }; ses.artists[m.artist || ""] = 1; sess.push(ses); } });
    sess.forEach(function (s) { var top = Object.keys(s.artists).filter(Boolean).sort(function (a, b) { return s.artists[b] - s.artists[a]; })[0] || null, b = Math.max(s.last + 4, s.first + 10);
      Gi.push({ id: null, kind: "music", title: "Music · " + s.n + (s.n === 1 ? " track" : " tracks"), detail: top || null, pillar: "spirit", token: pillarToken("spirit"), startMin: s.first, endMin: b, start: hhmm(s.first), end: hhmm(Math.min(1439, b)), point: false }); });
    /* V2.9.7: one event, one block. A workout and another Health entry that cover the same time (a second copy of the
       workout from another source, or a conversation card about it) are merged into the workout's block: it keeps its
       name, spans both, and lists the other entry in x.also (the page shows it in the full label). "The same time" =
       they overlap by at least half of the shorter one; an entry without a length counts when it falls inside. */
    Gi.filter(function (x) { return x.kind === "workout"; }).forEach(function (w) {
      if (w.gone) return;
      Gi.forEach(function (x) {
        if (x === w || x.gone || x.pillar !== "health" || (x.kind !== "workout" && x.kind !== "card")) return;
        var ov = Math.min(w.endMin, x.endMin) - Math.max(w.startMin, x.startMin), shorter = Math.min(w.endMin - w.startMin, x.endMin - x.startMin);
        var same = x.point ? x.startMin >= w.startMin && x.startMin <= w.endMin : shorter > 0 && ov >= shorter / 2;
        if (!same) return;
        x.gone = true; w.also = w.also || [];
        if (String(x.title).toLowerCase() !== String(w.title).toLowerCase() && w.also.indexOf(x.title) < 0) w.also.push(x.title);
        (x.also || []).forEach(function (t) { if (w.also.indexOf(t) < 0 && String(t).toLowerCase() !== String(w.title).toLowerCase()) w.also.push(t); });
        if (!x.point) { w.startMin = Math.min(w.startMin, x.startMin); w.endMin = Math.max(w.endMin, x.endMin); w.start = hhmm(w.startMin); w.end = hhmm(Math.min(1439, w.endMin)); w.minutes = w.endMin - w.startMin; }
        if (!w.id && x.id && x.kind === "workout") w.id = x.id;
      });
    });
    Gi = Gi.filter(function (x) { return !x.gone; });
    Gi.forEach(function (x) { x.past = past(x.point ? x.startMin + 1 : x.endMin); });
    var order = function (a, b) { return a.startMin - b.startMin || (a.point ? 1 : 0) - (b.point ? 1 : 0) || (b.endMin - a.endMin) || String(a.title).localeCompare(String(b.title)); };
    P.sort(order); Gi.sort(order);
    // columns inside a lane for bars that overlap (points sit on top of the bars)
    var cols = function (list) { var ends = []; list.filter(function (x) { return !x.point; }).forEach(function (x) { var i = 0; while (ends[i] != null && ends[i] > x.startMin) i++; ends[i] = x.endMin; x.col = i; }); return Math.max(1, ends.length); };
    var pc = cols(P), gc = cols(Gi);
    /* V2.9.4: the gathered lane in pillar lanes, side by side, in the Life timeline's order (Places, Work, People, Health,
       Spirit, Money, Admin, then anything without a pillar). Places, Health and Spirit always show, so the lane keeps its
       shape from day to day; another pillar shows when the day has something in it. Each item gets x.lane (its pillar
       lane's index) and x.lcol (its column inside that lane, for bars that overlap); each lane its own cols. */
    var LKEY = function (k) { k = k === "planner" ? "admin" : k === "skills" ? "work" : k; return B.GATHER_LANES.some(function (l) { return l.key === k; }) ? k : "none"; };
    var byLane = {}; Gi.forEach(function (x) { var k = LKEY(x.pillar); (byLane[k] = byLane[k] || []).push(x); });
    // V2.9.6: a pillar lane shows only when the day has something in it (empty lanes fold away)
    var gl = B.GATHER_LANES.filter(function (l) { return byLane[l.key]; }).map(function (l, i) {
      var list = byLane[l.key] || [], ends = [];
      list.filter(function (x) { return !x.point; }).forEach(function (x) { var c = 0; while (ends[c] != null && ends[c] > x.startMin) c++; ends[c] = x.endMin; x.lcol = c; });
      list.forEach(function (x) { x.lane = i; if (x.point) x.lcol = 0; });
      return { key: l.key, label: l.label, short: l.short, token: l.key === "none" ? "none" : l.key === "time" ? "time" : pillarToken(l.key), cols: Math.max(1, ends.length), n: list.length };
    });
    // the axis: 07:00–21:00 at least, wide enough for every item and the now line, whole hours
    var lo = 7 * 60, hi = 21 * 60;
    P.concat(Gi).forEach(function (x) { lo = Math.min(lo, Math.max(0, x.startMin)); hi = Math.max(hi, x.point ? x.startMin + 30 : x.endMin); });
    if (work) { lo = Math.min(lo, work.startMin); hi = Math.max(hi, work.endMin); }
    if (now != null) { lo = Math.min(lo, now); hi = Math.max(hi, now + 30); }
    /* V2.9.6: o.span "awake" (Home's "Today so far"): from waking (half an hour before, so the night's end shows) to now
       on today, to the last thing on another day; without a wake-up time from the first thing, 07:00 at the latest */
    if (o.span === "awake") {
      var wk0 = sl && mins(sl.wake) != null ? mins(sl.wake) : null, firstAny = P.concat(Gi).filter(function (x) { return x.kind !== "sleep" && x.kind !== "stay"; }).map(function (x) { return x.startMin; }).sort(function (a, b) { return a - b; })[0];
      lo = wk0 != null ? wk0 - 30 : Math.min(7 * 60, firstAny == null ? 7 * 60 : firstAny);
      hi = now != null ? now + 30 : P.concat(Gi).reduce(function (m, x) { return Math.max(m, x.point ? x.startMin + 30 : x.endMin); }, lo + 120);
      if (now == null) hi = Math.min(hi, 1440);
    }
    /* V2.9.7: o.span "waking" (Home's full-height lanes): from half an hour before waking (so the night's end shows) to
       the end of the day as planned and gathered (21:00 at least); without a wake-up time from the first thing, 07:00 at the latest */
    if (o.span === "waking") {
      var wk1 = sl && mins(sl.wake) != null ? mins(sl.wake) : null, first1 = P.concat(Gi).filter(function (x) { return x.kind !== "sleep" && x.kind !== "stay"; }).map(function (x) { return x.startMin; }).sort(function (a, b) { return a - b; })[0];
      lo = wk1 != null ? Math.min(wk1 - 30, first1 == null ? 1440 : first1) : Math.min(7 * 60, first1 == null ? 7 * 60 : first1);
      if (work) lo = Math.min(lo, work.startMin);
    }
    var from = Math.max(0, Math.floor(lo / 60) * 60), to = Math.min(1440, Math.ceil(hi / 60) * 60);
    // free gaps in the planned lane (60 minutes or more), between waking (or 08:00) and 22:00; today only after now
    var gaps = [];
    if (mode !== "past") {
      var busy = P.filter(function (x) { return !x.point; }).map(function (x) { return [x.startMin, x.endMin]; }).concat(work ? [[work.startMin, work.endMin]] : []).sort(function (a, b) { return a[0] - b[0]; });
      var g0 = Math.max(8 * 60, sl && mins(sl.wake) != null && mode === "today" ? mins(sl.wake) : 8 * 60, now != null ? Math.ceil(now / 15) * 15 : 0), g1 = 22 * 60, at = g0;
      busy.forEach(function (b) { if (b[0] > at && b[0] - at >= 60 && at < g1) gaps.push({ startMin: at, endMin: Math.min(b[0], g1) }); at = Math.max(at, b[1]); });
      if (g1 - at >= 60) gaps.push({ startMin: at, endMin: g1 });
      gaps = gaps.filter(function (g) { return g.endMin - g.startMin >= 60; }).map(function (g) { return { startMin: g.startMin, endMin: g.endMin, start: hhmm(g.startMin), end: hhmm(g.endMin), label: dur(g.endMin - g.startMin) + " free" }; });
    }
    // where another day opens: the first thing that day (a stay or the night's sleep reaching in from midnight does not count; waking does)
    var first = P.concat(Gi).filter(function (x) { return x.startMin >= 0 && x.kind !== "stay" && x.kind !== "sleep"; }).map(function (x) { return x.startMin; })
      .concat(Gi.filter(function (x) { return x.kind === "sleep"; }).map(function (x) { return x.endMin; })).sort(function (a, b) { return a - b; })[0];
    return {
      date: o.date || null, mode: mode, now: now == null ? null : hhmm(now), nowMin: now, from: from, to: to, first: first == null ? null : first,
      planned: { items: P, untimed: Pun, work: work, gaps: gaps, cols: pc },
      gathered: { items: Gi, untimed: Gun, cols: gc, lanes: gl },
      empty: !P.length && !Pun.length && !Gi.length && !Gun.length
    };
  };

  /* ---------------- the spoken paragraph ---------------- */
  /* brief: { how_am_i, needs_me, week, since_yesterday, sync_problem, summary_nudge } → one short paragraph, same order */
  B.say = function (b) {
    b = b || {}; var out = [], h = b.how_am_i, n = b.needs_me, w = b.week || [];
    var and = function (xs) { return xs.length <= 1 ? (xs[0] || "") : xs.slice(0, -1).join(", ") + " and " + xs[xs.length - 1]; };
    if (b.sync_problem) out.push(b.sync_problem.line);
    if (h) {
      var sm = h.sleep.minutes, hrs = sm == null ? null : Math.floor(sm / 60) + " hours" + (Math.round(sm % 60) ? " " + Math.round(sm % 60) + " minutes" : "");
      var s = h.sleep.missing ? "sleep not in yet" : "sleep " + [h.sleep.score != null ? "score " + Math.round(h.sleep.score) : null, hrs].filter(Boolean).join(", ");
      var m = h.mood.missing ? "mood not in yet" : h.mood.by === "you" ? "you said " + h.mood.word : "mood reads " + h.mood.word;
      var bb = h.body_battery.missing ? "Body Battery not in yet" : "Body Battery " + h.body_battery.value;
      var sp = h.spirit.missing ? null : "Spirit " + h.spirit.word;
      out.push(cap(and([s, m, bb].concat(sp ? [sp] : []))) + ".");
    }
    if (n) {
      var next = n.timeline.filter(function (x) { return !x.past && !x.done; });
      if (n.main) out.push("Main thing: " + n.main.title + ".");
      if (n.empty) out.push(n.empty_line);
      else out.push(next.length ? "Next: " + and(next.slice(0, 3).map(function (x) { return x.start + " " + x.title; })) + (next.length > 3 ? ", and " + (next.length - 3) + " more" : "") + "." : "Nothing else at a fixed time today.");
      if (n.untimed.length) out.push(n.untimed.length + (n.untimed.length === 1 ? " task" : " tasks") + " without a time" + (n.untimed.length <= 2 ? ": " + and(n.untimed.map(function (x) { return x.title; })) : "") + ".");
      if (n.overdue.count) out.push(n.overdue.count + " overdue" + (n.overdue.top.length ? ", first " + n.overdue.top[0].title : "") + ".");
      if (n.waiting) out.push("Waiting on you: " + n.waiting.line.replace(/\.$/, "") + ".");
    }
    // V2.9.2: rows with a pillar stat say it first (money without the amount), then the week against the usual
    var said = w.filter(function (r) { return r.status === "ok" || r.main != null; });
    if (said.length) out.push("This week: " + said.map(function (r) { return r.say_line || r.line; }).join("; ") + ".");
    if (b.since_yesterday) out.push(b.since_yesterday.line);
    if (b.summary_nudge) out.push(b.summary_nudge);
    return out.join(" ").replace(/\.\./g, ".");
  };

  g.PPHomeBrief = B;
  if (typeof module !== "undefined" && module.exports) module.exports = B;
})(typeof globalThis !== "undefined" ? globalThis : this);
