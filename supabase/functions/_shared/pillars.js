/* The six pillars and the stat contract. Shared by the planner pages (Home, the pillar placeholders, the sidebar)
   and the connector (get_character, get_<pillar>_stat), so both always say the same thing.

   Pillars are what the character has: Health, Money, Time, Work, People, Spirit, Planner (Skills is parked, 3 Dec). The list here mirrors the
   pillars table (supabase/migrations/20261204003100_pillars.sql); pages prefer the table when it is loaded.

   The stat contract: every pillar has one function, get_<pillar>_stat, that returns
     { pillar, value, display, label, trend, trend_good, as_of, status, note }
   - value: the number (or null). display: the value as text. label: what the number is.
   - trend: "up" | "down" | "steady" | null. trend_good: true, false or null (whether that direction is good).
   - as_of: the date the data is from (YYYY-MM-DD), or null.
   - status: "ok" (a real value), "no_data" (built, but nothing to show yet) or "coming" (not built yet).
   A value is never invented: no data is null and shows as "—". Home reads only these functions. */
(function (g) {
  var P = {};
  P.LIST = [
    { key: "health", name: "Health", colour_token: "health", icon: "heart", position: 1, stat_function: "get_health_stat", holds: "body, training, rest, food, medical" },
    { key: "money", name: "Money", colour_token: "task", icon: "coins", position: 2, stat_function: "get_money_stat", holds: "accounts, spending, loans, savings and investments" },
    { key: "time", name: "Time and Place", colour_token: "work", icon: "line", position: 3, stat_function: "get_time_stat", holds: "when and where: past, present, future, free hours, and the places I've been and like" },
    { key: "work", name: "Work", colour_token: "work", icon: "briefcase", position: 4, stat_function: "get_work_stat", holds: "Google and ArdForm Geo: work projects, deadlines and hours" },
    { key: "people", name: "People", colour_token: "people", icon: "people", position: 5, stat_function: "get_people_stat", holds: "relationships" },
    { key: "spirit", name: "Spirit", colour_token: "spirit", icon: "spark", position: 6, stat_function: "get_spirit_stat", holds: "mood, reflection, music, travel, experiences" },
    { key: "admin", name: "Admin", colour_token: "admin", icon: "calendar-check", position: 7, stat_function: "get_planner_stat", holds: "personal-life tasks and admin projects: errands, paperwork, the home, licences" }
  ];
  /* Parked pillars: hidden everywhere, kept so old rows can still be named. Skills was parked on 3 December. */
  P.ARCHIVED = [{ key: "skills", name: "Skills", colour_token: "growth", icon: "book", position: 99, stat_function: "get_skills_stat", holds: "parked: learning happens through Work projects" }];
  P.KEYS = P.LIST.map(function (p) { return p.key; });
  P.byKey = function (k, list) { return (list || P.LIST).filter(function (p) { return p.key === k; })[0] || null; };
  /* "planner" was this pillar's key until 4 Dec (Follow-up): it still reads as Admin */
  P.alias = function (k) { return k === "planner" ? "admin" : k === "place" || k === "places" ? "time" : k; };   // V2.4: "place" reads as Time and Place
  P.name = function (k) { k = P.alias(k); var p = P.byKey(k) || P.byKey(k, P.ARCHIVED); return p ? p.name : "No pillar"; };
  P.token = function (k) { k = P.alias(k); var p = P.byKey(k) || P.byKey(k, P.ARCHIVED); return p ? p.colour_token : "none"; };
  /* The five Data parts: where the data comes from. Neutral, never a pillar colour. */
  P.DATA = [
    { key: "numbers", name: "Numbers", holds: "measured data: Garmin, Hevy, bank balances and transactions, trackers" },
    { key: "things", name: "Things", holds: "the Command Center: tasks, events, habits, projects, goals, plus people records and places" },
    { key: "my_words", name: "My words", holds: "my notes, day summaries, and From Claude (Claude's working notes)" },
    { key: "others_words", name: "Others' words", holds: "emails and messages that come from outside" },
    { key: "knowledge", name: "Knowledge", holds: "documents and files" }
  ];

  /* ---------- the old free-text area, read as a pillar (the same reading as pillar_from_area() in SQL) ---------- */
  var FROM_AREA = { health: "health", finance: "money", money: "money", career: "work", work: "work", maintenance: "admin", home: "admin", admin: "admin", planner: "admin", time: "time", place: "time", places: "time",
    relationships: "people", people: "people", sol: "spirit", life: "spirit", spirit: "spirit", growth: "spirit", learning: "skills", self: "spirit", skills: "skills" };   // Follow-up: Growth → Spirit (learning → Skills)
  P.fromArea = function (area) { if (Array.isArray(area)) area = area[0]; return FROM_AREA[String(area == null ? "" : area).trim().toLowerCase()] || null; };
  /* Time owns no tasks any more (Planner, 3 Dec): admin is the Planner pillar. Kept for old callers; always null. */
  P.timePart = function () { return null; };
  /* A row's pillar: its own link when it has one, otherwise the old area text. Works for goals and events
     (category), projects and notes (categories), tasks (category; pass the parent's pillar or area as fallback). */
  P.of = function (row, fallback) {
    if (!row) return null;
    if (row.pillar && P.KEYS.indexOf(P.alias(row.pillar)) >= 0) return P.alias(row.pillar);
    return P.fromArea(row.category != null && row.category !== "" ? row.category : row.categories) || (fallback ? (P.KEYS.indexOf(fallback) >= 0 ? fallback : P.fromArea(fallback)) : null) || null;
  };
  P.seconds = function (row) {
    var main = P.of(row), out = [];
    (Array.isArray(row.second_pillars) ? row.second_pillars : []).forEach(function (k) { if (P.KEYS.indexOf(k) >= 0 && k !== main && out.indexOf(k) < 0) out.push(k); });
    return out;
  };
  /* What a person or Claude may type for a pillar: a key, a pillar name, or an old area name. Returns a key or null. */
  P.parse = function (v) {
    var s = String(v == null ? "" : v).trim().toLowerCase(); if (!s) return null;
    if (P.KEYS.indexOf(s) >= 0) return s;
    return FROM_AREA[s] || null;
  };
  /* The old area text that goes with a pillar, for writers that still store an area next to the link. */
  P.areaFor = function (pillar, part) { return { health: "Health", money: "Finance", time: null, admin: "Maintenance", planner: "Maintenance", work: "Career", people: "Relationships", spirit: "Sol", skills: "Growth" }[pillar] || null; };

  /* ---------- the stat contract ---------- */
  var num = function (v) { return v == null || v === "" || isNaN(+v) ? null : +v; };
  P.stat = function (pillar, o) {
    o = o || {};
    return { pillar: pillar, value: o.value == null ? null : o.value, display: o.value == null ? "—" : (o.display != null ? String(o.display) : String(o.value)), label: o.label || "", trend: o.value == null ? null : (o.trend || null),
      trend_good: o.value == null || o.trend_good == null ? null : !!o.trend_good, as_of: o.as_of || null, status: o.status || (o.value == null ? "no_data" : "ok"), note: o.note || null };
  };
  P.coming = function (pillar, label) { return P.stat(pillar, { value: null, label: label, status: "coming", note: "coming" }); };
  var COMING_LABEL = { work: "the Work stat", people: "how my close circle is doing", spirit: "mood over the past week", planner: "admin tasks done this week" };
  P.comingLabel = function (k) { return COMING_LABEL[k] || ""; };

  var addDays = function (d, n) { var x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  /* Health: readiness, 0–100. The Health page's formula (sleep 30, resting heart rate 25, HRV 20, Body Battery 15,
     yesterday's stress 10; re-weighted over what arrived; no score under 45 % of the weight), against the 30-day
     medians. rows: health_daily rows of the last ~35 days. The latest day with a score (today or up to 2 days
     back) is the value; the trend compares it with the 30-day average. */
  P.readiness = function (rows, day) {
    var D = rows || [], row = function (d) { return D.filter(function (x) { return String(x.date).slice(0, 10) === d; })[0] || {}; };
    var med = function (a) { var s = a.slice().sort(function (p, q) { return p - q; }); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };
    var base = function (k, today) { return med(D.filter(function (x) { var d = String(x.date).slice(0, 10); return d < today && d >= addDays(today, -30); }).map(function (x) { return num(x[k]); }).filter(function (v) { return v != null; })); };
    return function (today) {
      var rhr = base("resting_hr", today), hrv = base("hrv_avg", today);
      return function (d) {
        var T = row(d), Y = row(addDays(d, -1));
        var c = [[num(T.sleep_score), 30], [num(T.resting_hr) != null && rhr != null ? Math.max(0, Math.min(100, 75 + (rhr - num(T.resting_hr)) * 6)) : null, 25],
          [num(T.hrv_avg) != null && hrv ? Math.max(0, Math.min(100, 75 + (num(T.hrv_avg) - hrv) / hrv * 150)) : null, 20], [num(T.body_battery_high), 15], [num(Y.stress_avg) == null ? null : 100 - num(Y.stress_avg), 10]];
        var have = c.filter(function (x) { return x[0] != null; }), w = have.reduce(function (p, x) { return p + x[1]; }, 0);
        return w >= 45 ? Math.round(have.reduce(function (p, x) { return p + x[0] * x[1]; }, 0) / w) : null;
      };
    }(day);
  };
  P.healthStat = function (rows, today) {
    var ready = P.readiness(rows, today), v = null, on = null, hist = [];
    for (var i = 0; i <= 2 && v == null; i++) { var d = addDays(today, -i), x = ready(d); if (x != null) { v = x; on = d; } }
    for (var k = 1; k <= 30; k++) { var h = ready(addDays(on || today, -k)); if (h != null) hist.push(h); }
    var avg = hist.length >= 3 ? hist.reduce(function (p, q) { return p + q; }, 0) / hist.length : null;
    var trend = v == null || avg == null ? null : v - avg > 3 ? "up" : avg - v > 3 ? "down" : "steady";
    return P.stat("health", { value: v, label: "readiness", trend: trend, trend_good: trend === "steady" || trend == null ? null : trend === "up", as_of: on,
      note: v == null ? "Not enough of the last days' readings have arrived for a readiness score." : avg != null ? "30-day average " + Math.round(avg) : null });
  };
  /* Money: net worth, from PPFin.stat(). display is a short amount; the page may hide it until tapped. */
  P.moneyStat = function (fin) {
    fin = fin || {}; var v = num(fin.netWorth), ch = num(fin.changeSinceLastMonth);
    var trend = v == null || ch == null ? null : ch > 0.005 ? "up" : ch < -0.005 ? "down" : "steady";
    return P.stat("money", { value: v, display: v == null ? null : Math.round(v).toLocaleString("de-DE") + " €", label: "net worth", trend: trend, trend_good: trend === "steady" || trend == null ? null : trend === "up", as_of: fin.lastUpdated || null,
      note: v == null ? "No balances yet." : null });
  };
  /* Time: free hours left this week, from PPTime.stat(); lastWeekFree (hours) gives the trend when known. */
  P.timeStat = function (st, today, lastWeekFree, placeLine) {
    var out = P.timeStatHours(st, today, lastWeekFree);
    if (placeLine) { out.place = placeLine; out.note = (out.note ? out.note + ". " : "") + placeLine.charAt(0).toUpperCase() + placeLine.slice(1); }   // V2.4: where, too
    return out;
  };
  P.timeStatHours = function (st, today, lastWeekFree) {
    st = st || {}; var v = num(st.free_hours_left), all = num(st.free_hours), prev = num(lastWeekFree);
    var trend = all == null || prev == null ? null : all - prev > 2 ? "up" : prev - all > 2 ? "down" : "steady";
    return P.stat("time", { value: v, display: v == null ? null : String(v).replace(".", ",") + " h", label: "free hours left this week", trend: trend, trend_good: trend === "steady" || trend == null ? null : trend === "up", as_of: today || null,
      note: v == null ? null : String(num(st.planned_hours_left)).replace(".", ",") + " h of them planned" + (st.assumed && (st.assumed.work || st.assumed.sleep) ? "; work hours or sleep window assumed" : "") });
  };
  /* People: how the close circle (inner and close bands) feels, from PPPeopleScore.stat() (_shared/people.js).
     value is the circle's average tone (0–100); display is the word: positive, neutral or strained. */
  P.peopleStat = function (st) {
    st = st || {}; var v = num(st.value);
    return P.stat("people", { value: v, display: v == null ? null : st.word, label: "close circle", trend: st.trend || null, trend_good: !st.trend || st.trend === "steady" ? null : st.trend === "up", as_of: st.as_of || null,
      note: v == null ? "Nobody is in the inner or close band yet." : st.n + " people: " + st.pos + " positive, " + st.neu + " neutral, " + st.neg + " strained" });
  };
  /* Spirit: two scores, from PPSpirit.stat() (_shared/spirit.js): the past week's mood (word and main emotion) and
     today's life force (0–100). value is life force when there is one, else the mood average; display shows both. */
  P.spiritStat = function (st) {
    st = st || {}; var m = st.mood || {}, l = st.life_force || null;
    var has = (m.known_days || 0) > 0 || l;
    var disp = has ? [m.word ? m.word + (m.emotion ? " · " + m.emotion : "") : null, l ? "life force " + l.value : null].filter(Boolean).join(" · ") : null;
    var trend = l ? l.trend : m.trend || null;
    return Object.assign(P.stat("spirit", { value: !has ? null : l ? l.value : m.avg, display: disp, label: "mood · life force", trend: trend, trend_good: !trend || trend === "steady" ? null : trend === "up", as_of: st.as_of || null,
      note: !has ? "No mood or experiences yet." : (m.words ? "Week: " + m.words : "No mood this week") + (l ? "; life force " + l.value : "") }), { mood: m, life_force: l, curve: st.curve || null });
  };
  /* Planner: admin tasks done this week against planned, and how many Planner tasks are overdue (PPPlan.stat). */
  P.plannerStat = function (st) {
    st = st || {}; var planned = num(st.planned), done = num(st.done), od = num(st.overdue) || 0;
    var has = planned != null && (planned > 0 || od > 0 || done > 0);
    var trend = st.last_week_done == null || done == null ? null : done > st.last_week_done ? "up" : done < st.last_week_done ? "down" : "steady";
    // V2.1: the same numbers, in the same form, as the Admin page's week counter ("done / planned"), overdue on its own line
    return Object.assign(P.stat("admin", { value: has ? done : null, display: has ? done + " / " + planned : null, label: "admin tasks done this week", trend: trend, trend_good: !trend || trend === "steady" ? null : trend === "up", as_of: st.as_of || null,
      note: od ? od + " overdue" + (has ? "" : "; no admin tasks this week") : has ? "Nothing overdue" : "No admin tasks this week." }), { done: done, planned: planned, overdue: od });
  };
  /* V2.9.2: one overdue rule for Home, the Admin week and the Admin stat: an open task (not repeating, not someday,
     not archived) dated before today, whatever its pillar. Missed repeats are not counted. */
  P.isOverdue = function (a, today) {
    if (!a || a.archived_at || a.someday || a.done || a.recurrence) return false;
    var d = a.date ? String(a.date).slice(0, 10) : null; return !!d && d < today;
  };
  /* V2.9.2: the Health score's inputs, built the same way on the page and in the connector. HS is PPHealthScore
     (_shared/healthscore.js); rows: { today, days, workouts, meals, status, notes, actions, appointments, settings },
     read with P.HEALTH_READS. Returns what get_health_stat needs: { result, status, period, openNotes, actions, nextAppointment }. */
  P.HEALTH_READS = {
    days: { table: "health_daily", select: "date,sleep_score,sleep_minutes,sleep_minutes_corrected,resting_hr,hrv_avg,body_battery_high,body_battery_now,stress_avg", back: 42 },
    workouts: { table: "workouts", select: "id,date,started_at,duration_minutes,volume_kg", back: 40 },
    meals: { table: "meals", select: "date,calories", back: 49 },
    status: { table: "health_status", select: "status,start_date,end_date" },
    notes: { table: "body_notes", select: "id,kind,state,next_checkup" },
    actions: { table: "actions", select: "id,title,date,done,pillar,category,source" },
    appointments: { table: "health_appointments", select: "id,date,title,kind,status" }
  };
  P.isHealthAction = function (a) { return !!a && (a.pillar === "health" || String(a.category || "").toLowerCase() === "health" || a.source === "health"); };
  P.healthScoreFrom = function (HS, o) {
    o = o || {}; var today = o.today, status = (o.status || []).slice().sort(function (a, b) { return String(b.start_date).localeCompare(String(a.start_date)); });
    var period = status.filter(function (p) { return p.start_date <= today && (!p.end_date || p.end_date >= today); })[0] || null;
    var open = (o.notes || []).filter(function (n) { return n.state !== "cleared"; }), st = HS.status(period, open);
    var hActs = (o.actions || []).filter(function (a) { return !a.done && P.isHealthAction(a); }), planned = (o.appointments || []).filter(function (a) { return (a.status || "planned") === "planned"; });
    var overdue = hActs.filter(function (a) { return a.date && a.date < today; }).length + planned.filter(function (a) { return a.date < today; }).length + open.filter(function (n) { return n.next_checkup && n.next_checkup < today; }).length;
    var due = hActs.filter(function (a) { return a.date && a.date <= today; }).length + planned.filter(function (a) { return a.date <= today; }).length + open.filter(function (n) { return n.next_checkup && n.next_checkup <= today; }).length;
    var result = HS.compute({ today: today, days: o.days || [], sessions: (o.workouts || []).map(function (w) { return { date: w.date, volume_kg: w.volume_kg }; }), meals: (o.meals || []).map(function (m) { return { date: m.date, kcal: m.calories }; }),
      status: st, openNotes: open.length, recovering: open.filter(function (n) { return n.state === "recovering"; }).length, overdueActions: overdue, calorieTarget: o.settings && o.settings.calorie_target });
    var next = planned.filter(function (a) { return a.date >= today; }).sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); })[0] || null;
    return { result: result, status: st, period: period, openNotes: open.length, actions: { open: hActs.length + planned.filter(function (a) { return a.date >= today; }).length, due: due, overdue: overdue }, nextAppointment: next ? { date: next.date, kind: next.kind } : null };
  };
  /* V2.9.2: the Health stat as get_character gives it: the Health score, with readiness alongside */
  P.healthStatFull = function (HS, h, days, today) {
    return Object.assign({}, HS.stat(h.result, P), { parts: HS.out(h.result).parts, weights: h.result.weights, missing: h.result.missing, status_word: h.status, readiness: P.healthStat(days || [], today) });
  };
  /* V2.9.2: the Work stat's open tasks and next deadline, from PPWork.map (the Work tree), for the page and the connector */
  P.workOpen = function (M, today) {
    var open = M.loose.length, next = null;
    M.goals.forEach(function (gl) { open += gl.tasks.length; gl.projects.forEach(function (p) { open += p.open.length; if (p.deadline && p.deadline.date >= today && (!next || p.deadline.date < next.date)) next = { title: p.deadline.kind === "project due" ? p.title : p.deadline.title, date: p.deadline.date }; }); });
    return { open: open, next: next };
  };
  /* Work (V2.1): open work tasks (the Work tree's: under projects, under goals, and the loose ones) and the next
     deadline; hours on work this week only once work hours are set. o: { open, next: { title, date } | null,
     hours: { done } | null, as_of } */
  P.workStat = function (o) {
    o = o || {}; var open = num(o.open), nx = o.next, h = o.hours && num(o.hours.done) != null ? num(o.hours.done) : null;
    var dm = function (d) { return new Date(String(d).slice(0, 10) + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }); };
    return P.stat("work", { value: open, display: open == null ? null : open + " open", label: "open work tasks", as_of: o.as_of || null,
      note: open == null ? "No work yet." : [nx ? "next: " + nx.title + " " + dm(nx.date) : "no deadline ahead", h != null ? String(h).replace(".", ",") + " h on work this week" : null].filter(Boolean).join(" · ") });
  };
  /* The six stats in pillar order. stats: { key: stat }. Missing ones are "coming". */
  P.character = function (stats, list) {
    return (list || P.LIST).slice().sort(function (a, b) { return a.position - b.position; }).map(function (p) { var s = stats && stats[p.key]; return Object.assign({ name: p.name, colour_token: p.colour_token }, s || P.coming(p.key, P.comingLabel(p.key))); });
  };
  /* Two spoken sentences: the stats that exist, then what is still to come. */
  P.say = function (chars) {
    var word = { up: "up", down: "down", steady: "steady" }, have = chars.filter(function (c) { return c.status === "ok"; }), none = chars.filter(function (c) { return c.status !== "ok"; });
    var a = have.map(function (c) {
      var v = c.pillar === "money" ? Math.round(c.value).toLocaleString("en-GB") + " euros" : c.pillar === "time" ? String(c.value).replace(/\.0$/, "") + " free hours left this week" : String(c.value);
      return (c.pillar === "money" ? "net worth " + v : c.pillar === "time" ? v : c.pillar === "people" ? "close circle " + c.display : c.pillar === "spirit" ? "spirit " + c.display : c.pillar === "planner" || c.pillar === "admin" ? "admin tasks done " + c.display + (c.overdue ? ", " + c.overdue + " overdue" : "") : c.name.toLowerCase() + " " + c.label + " " + v) + (c.trend ? ", " + word[c.trend] : "");
    });
    var s1 = a.length ? a.join("; ").replace(/^./, function (ch) { return ch.toUpperCase(); }) + "." : "No pillar has a value yet.";
    var noData = none.filter(function (c) { return c.status === "no_data"; }).map(function (c) { return c.name; }), coming = none.filter(function (c) { return c.status === "coming"; }).map(function (c) { return c.name; });
    var join = function (l) { return l.length > 1 ? l.slice(0, -1).join(", ") + " and " + l[l.length - 1] : l[0]; };
    var s2 = (noData.length ? join(noData) + (noData.length > 1 ? " have" : " has") + " no data yet. " : "") + (coming.length ? join(coming) + (coming.length > 1 ? " are" : " is") + " still to come." : "");
    return (s1 + " " + s2).trim();
  };

  g.PPPillars = P;
  if (typeof module !== "undefined" && module.exports) module.exports = P;
})(typeof globalThis !== "undefined" ? globalThis : this);
