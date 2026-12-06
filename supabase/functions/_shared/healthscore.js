/* PPHealthScore: THE Health score and its four parts, and muscle recovery for the 3D body, in ONE place (V2.9.1).
   The Health page, Home and the connector (get_health_stat, get_body, get_character) all load this file, so the
   number is the same everywhere. Pure functions: no database, no DOM. Rows come in as the tables store them.
   The exact formulas are written out in DECISIONS.md (V2.9.1).

   compute({ today, days, sessions, meals, status, openNotes, overdueActions, recovering?, calorieTarget? })
     today      "YYYY-MM-DD"
     days       health_daily rows (about 35 days, any order)
     sessions   [{ date, volume_kg }]  one per logged workout (Hevy)
     meals      [{ date, kcal? }]      meals logged (Food switches on by itself, see food())
     status     "healthy" | "pain" | "sick" | null (null = healthy)
     openNotes  open body notes (not cleared);  recovering: how many of them are "recovering" (optional)
     overdueActions  health actions, appointments or check-ups past their date and not done
   → { score, word, trend, weights, parts: { rest, training, medical, food }, missing: ["Training: no data"] }

   PARTS (each 0–100, or null when there is no data that day; a part with no data is left out and named, never 0)
     Rest      readiness 40 · sleep score 25 · Body Battery (morning high) 20 · calm (100 − average stress) 15,
               re-weighted over what arrived. Today's row, else yesterday's (the nightly sync lands after midnight).
     Training  sessions this week against the pace of my usual week (40) · volume of the last 7 days against my
               4-week weekly average, capped at 100 % so heavy days earn no bonus (30) · days since the last
               session (30). No sessions logged at all → no data. While sick it is paused (left out).
     Medical   100, − 40 sick, − 10 pain, − 2 per open note (at most − 6), − 8 per overdue action (at most − 24).
     Food      off until meals were logged on at least 4 days in each of two weeks in a row; then 100 when the
               last 7 logged days average at or under the calorie target, − 4 per % over it.
   SCORE  weighted over the parts that have data: Rest 35 · Training 35 · Medical 30 (Food 0); with Food on,
          Food 15 and the other three × 0.85 (29.75 / 29.75 / 25.5). No Rest and no Training → no score.
   TREND  the score now minus the score 7 days ago (same inputs cut at that day; Medical as today).

   recovery(hits, now, tz?) → { muscle: { state: fresh|recovering|today, fatigue 0–1, hours, readyAt, lastAt, sets } }
     hits  [{ muscle, sets, at }]  one per muscle per session (sets: working sets, a secondary muscle counts half)
     A session needs recoveryHours(sets) = clamp(30 + 8 × sets, 24, 84) hours: about 48–72 h for 2–5 sets.
     Its fatigue fades in a straight line from 1 (just trained) to 0 (recovered); a muscle takes the highest. */
(function (g) {
  var P = {};
  var num = function (v) { return v == null || v === "" || isNaN(+v) ? null : +v; };
  var clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
  /* V2.9.3: a day is a Europe/Berlin calendar day. A plain "YYYY-MM-DD" stays as it is; an instant (a Date, a number,
     or an ISO time such as a workout's started_at "2026-12-02T23:30:00Z") becomes its Berlin date, never its UTC one */
  var berlinFmt = null;
  try { berlinFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }); } catch (e) { berlinFmt = null; }
  var berlinDay = function (t) { var x = t instanceof Date ? t : new Date(t); if (isNaN(x)) return ""; return berlinFmt ? berlinFmt.format(x) : x.toISOString().slice(0, 10); };
  var day = function (s) {
    if (s == null || s === "") return "";
    if (s instanceof Date || typeof s === "number") return berlinDay(s);
    var t = String(s);
    return /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(t) && /(Z|[+-]\d{2}:?\d{2})$/.test(t) ? berlinDay(t) : t.slice(0, 10);
  };
  var add = function (d, n) { var x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  var diff = function (a, b) { return Math.round((new Date(a + "T12:00:00Z") - new Date(b + "T12:00:00Z")) / 864e5); };
  var monday = function (d) { var x = new Date(d + "T12:00:00Z"); return add(d, -((x.getUTCDay() + 6) % 7)); };
  var med = function (a) { var s = a.slice().sort(function (p, q) { return p - q; }); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };

  P.WEIGHTS = { rest: 0.35, training: 0.35, medical: 0.30, food: 0 };
  P.WEIGHTS_FOOD = { rest: 0.2975, training: 0.2975, medical: 0.255, food: 0.15 };
  P.REST_W = { readiness: 40, sleep: 25, battery: 20, calm: 15 };
  P.TRAIN_W = { sessions: 40, volume: 30, recency: 30 };
  P.MEDICAL = { sick: 40, pain: 10, note: 2, noteMax: 6, overdue: 8, overdueMax: 24 };
  P.FOOD_DAYS = 4;   // logged days a week, two weeks in a row
  /* one word for a 0–100 score */
  P.word = function (s) { return s == null ? "no data" : s >= 75 ? "good" : s >= 50 ? "steady" : "low"; };
  P.recoveryHours = function (sets) { return clamp(30 + 8 * (num(sets) || 0), 24, 84); };
  /* V2.9.3: whole Berlin days. berlinDay(instant) → "YYYY-MM-DD"; daysSince(sessions, today) → whole days from the last
     session on or before today (0 = trained today), null without one; sinceText(n) → "today", "yesterday",
     "4 days" (the Health page's card and the connector's inputs.days_since_last are the same number) */
  P.berlinDay = function (t) { return berlinDay(t == null ? new Date() : t); };
  P.day = day;
  P.daysSince = function (sessions, today) {
    var td = day(today) || P.berlinDay(), last = null;
    (sessions || []).forEach(function (s) { var d = day(s && (s.date != null ? s.date : s.started_at)); if (d && d <= td && (!last || d > last)) last = d; });
    return last ? { days: diff(td, last), last: last } : null;
  };
  P.sinceText = function (n) { return n == null ? null : n <= 0 ? "today" : n === 1 ? "yesterday" : n + " days"; };

  /* the rows by date; a corrected night wins */
  function index(days) {
    var by = {}; (days || []).forEach(function (r) { if (r && r.date) by[day(r.date)] = r; });
    return function (d) { return by[d] || null; };
  }
  /* readiness: the Health page's formula (sleep 30, resting heart rate 25, HRV 20, Body Battery 15, yesterday's
     stress 10; re-weighted over what arrived; nothing under 45 % of the weight), against the 30-day medians */
  P.readiness = function (days, d) {
    var row = index(days), T = row(d) || {}, Y = row(add(d, -1)) || {};
    var base = function (k) { var v = []; for (var i = 1; i <= 30; i++) { var r = row(add(d, -i)); if (r && num(r[k]) != null) v.push(num(r[k])); } return med(v); };
    var rhr = base("resting_hr"), hrv = base("hrv_avg");
    var c = [[num(T.sleep_score), 30], [num(T.resting_hr) != null && rhr != null ? clamp(75 + (rhr - num(T.resting_hr)) * 6, 0, 100) : null, 25],
      [num(T.hrv_avg) != null && hrv ? clamp(75 + (num(T.hrv_avg) - hrv) / hrv * 150, 0, 100) : null, 20], [num(T.body_battery_high), 15], [num(Y.stress_avg) == null ? null : 100 - num(Y.stress_avg), 10]];
    var have = c.filter(function (x) { return x[0] != null; }), w = have.reduce(function (p, x) { return p + x[1]; }, 0);
    return w >= 45 ? Math.round(have.reduce(function (p, x) { return p + x[0] * x[1]; }, 0) / w) : null;
  };
  var hm = function (m) { return Math.floor(m / 60) + " h " + String(Math.round(m % 60)).padStart(2, "0"); };

  /* ---------- Rest ---------- */
  P.rest = function (days, today) {
    var row = index(days), on = null;
    var parts = function (d) {
      var r = row(d); if (!r) return null;
      var c = { readiness: P.readiness(days, d), sleep: num(r.sleep_score), battery: num(r.body_battery_high) != null ? num(r.body_battery_high) : num(r.body_battery_now), calm: num(r.stress_avg) == null ? null : clamp(100 - num(r.stress_avg), 0, 100) };
      return Object.keys(c).some(function (k) { return c[k] != null; }) ? { c: c, r: r } : null;
    };
    var x = parts(today); on = today; if (!x) { x = parts(add(today, -1)); on = add(today, -1); }
    if (!x) return { score: null, word: P.word(null), sentence: "no sleep or Body Battery reading yet", missing: true, as_of: null, inputs: null };
    var w = 0, s = 0; Object.keys(P.REST_W).forEach(function (k) { if (x.c[k] != null) { w += P.REST_W[k]; s += x.c[k] * P.REST_W[k]; } });
    var score = Math.round(s / w), mins = num(x.r.sleep_minutes_corrected) != null ? num(x.r.sleep_minutes_corrected) : num(x.r.sleep_minutes), bits = [];
    if (mins != null) bits.push("slept " + hm(mins)); else if (x.c.sleep != null) bits.push("sleep score " + Math.round(x.c.sleep));
    if (x.c.battery != null) bits.push("Body Battery " + Math.round(x.c.battery));
    if (!bits.length && x.c.readiness != null) bits.push("readiness " + x.c.readiness);
    if (!bits.length && x.c.calm != null) bits.push("stress " + Math.round(100 - x.c.calm));
    return { score: score, word: P.word(score), sentence: bits.join(", ") + (on !== today ? " (last night's data from yesterday)" : ""), missing: false, as_of: on, inputs: x.c };
  };

  /* ---------- Training ---------- */
  P.training = function (sessions, today, status) {
    var S = (sessions || []).filter(function (s) { return s && s.date && day(s.date) <= today; }).map(function (s) { return { d: day(s.date), v: num(s.volume_kg) }; });
    if (status === "sick") return { score: null, word: "paused", sentence: "paused while sick", missing: true, paused: true, inputs: null };
    if (!S.length) return { score: null, word: P.word(null), sentence: "no workouts logged", missing: true, inputs: null };
    var mon = monday(today), from4 = add(mon, -28);
    var done = S.filter(function (s) { return s.d >= mon; }).length;
    var usual = S.filter(function (s) { return s.d >= from4 && s.d < mon; }).length / 4;
    var target = Math.max(1, Math.round(usual || 0)), elapsed = diff(today, mon) + 1, expected = (usual || target) * elapsed / 7;
    var sessionsPart = clamp((done + 0.5) / (expected + 0.5), 0, 1);
    var v7 = 0, vPrev = 0, haveV = false;
    S.forEach(function (s) { if (s.v == null) return; haveV = true; var a = diff(today, s.d); if (a <= 6) v7 += s.v; else if (a <= 34) vPrev += s.v; });
    var vAvg = vPrev / 4, volumePart = haveV && vAvg > 0 ? clamp(v7 / vAvg, 0, 1) : null;
    var last = S.reduce(function (m, s) { return s.d > m ? s.d : m; }, "0000"), gap = diff(today, last);
    var recencyPart = gap <= 2 ? 1 : clamp(1 - 0.15 * (gap - 2), 0, 1);
    var w = P.TRAIN_W.sessions + P.TRAIN_W.recency + (volumePart == null ? 0 : P.TRAIN_W.volume);
    var score = Math.round(100 * (sessionsPart * P.TRAIN_W.sessions + recencyPart * P.TRAIN_W.recency + (volumePart || 0) * P.TRAIN_W.volume) / w);
    var since = gap === 0 ? "trained today" : gap + (gap === 1 ? " day" : " days") + " since last";
    return { score: score, word: P.word(score), sentence: done + " of " + target + " this week · " + since, missing: false,
      inputs: { this_week: done, usual: Math.round(usual * 10) / 10, target: target, volume_7d_kg: haveV ? Math.round(v7) : null, volume_avg_kg: haveV ? Math.round(vAvg) : null, days_since_last: gap, last: last,
        sessions_part: Math.round(sessionsPart * 100), volume_part: volumePart == null ? null : Math.round(volumePart * 100), recency_part: Math.round(recencyPart * 100) } };
  };

  /* ---------- Medical ---------- */
  P.medical = function (status, openNotes, overdue, recovering) {
    var st = status === "sick" || status === "pain" ? status : "healthy", n = Math.max(0, num(openNotes) || 0), o = Math.max(0, num(overdue) || 0), M = P.MEDICAL;
    var score = clamp(100 - (st === "sick" ? M.sick : 0) - (st === "pain" ? M.pain : 0) - Math.min(M.noteMax, n * M.note) - Math.min(M.overdueMax, o * M.overdue), 0, 100);
    var rec = Math.max(0, num(recovering) || 0), bits = [st];
    if (n) bits.push(n + (n === 1 ? " open note" : " open notes") + (rec && rec === n ? ", recovering" : rec ? ", " + rec + " recovering" : ""));
    if (o) bits.push(o + (o === 1 ? " health action overdue" : " health actions overdue"));
    if (!n && !o) bits.push("nothing overdue");
    return { score: score, word: P.word(score), sentence: bits.join(" · "), missing: false, inputs: { status: st, open_notes: n, overdue_actions: o } };
  };

  /* ---------- Food ---------- */
  /* on by itself once meals were logged on at least 4 days in each of two weeks in a row (Monday to Sunday; the
     current week counts once it already has 4 days). Read from the meals passed in, so it stays on while logging
     keeps going and goes quiet again after a few weeks without meals. */
  P.foodActive = function (meals, today) {
    var byWeek = {}; (meals || []).forEach(function (m) { var d = day(m && m.date); if (!d || d > today) return; var w = monday(d); (byWeek[w] = byWeek[w] || {})[d] = 1; });
    var mon = monday(today);
    for (var i = 0; i < 6; i++) {
      var a = add(mon, -7 * i), b = add(a, -7), na = Object.keys(byWeek[a] || {}).length, nb = Object.keys(byWeek[b] || {}).length;
      if (na >= P.FOOD_DAYS && nb >= P.FOOD_DAYS) return true;
    }
    return false;
  };
  P.food = function (meals, today, target) {
    var active = P.foodActive(meals, today);
    if (!active) return { active: false, score: null, word: "not active yet", sentence: "not active yet", weight: 0, missing: false };
    var perDay = {}; (meals || []).forEach(function (m) { var d = day(m.date), k = num(m.kcal != null ? m.kcal : m.calories); if (!d || d > today || k == null) return; perDay[d] = (perDay[d] || 0) + k; });
    var ds = Object.keys(perDay).sort().slice(-7), T = num(target);
    if (!ds.length || !T) return { active: true, score: null, word: P.word(null), sentence: !T ? "no calorie target set" : "no calories logged", missing: true };
    var avg = ds.reduce(function (p, d) { return p + perDay[d]; }, 0) / ds.length, over = (avg - T) / T;
    var score = Math.round(clamp(100 - Math.max(0, over) * 400, 0, 100));
    return { active: true, score: score, word: P.word(score), sentence: over <= 0 ? "in a deficit · " + Math.round(avg) + " kcal a day" : Math.round(over * 100) + " % over target · " + Math.round(avg) + " kcal a day", missing: false, inputs: { avg_kcal: Math.round(avg), target: T, days: ds.length } };
  };

  /* ---------- the Health score ---------- */
  function combine(parts, W) {
    var w = 0, s = 0, missing = [];
    [["rest", "Rest"], ["training", "Training"], ["food", "Food"], ["medical", "Medical"]].forEach(function (k) {
      var p = parts[k[0]]; p.weight = W[k[0]];
      if (k[0] === "food" && !p.active) return;
      if (p.score == null) { missing.push(k[1] + ": " + (p.paused ? "paused while sick" : "no data")); return; }
      w += W[k[0]]; s += p.score * W[k[0]];
    });
    var core = parts.rest.score != null || parts.training.score != null;
    return { score: core && w ? Math.round(s / w) : null, missing: missing };
  }
  P.compute = function (o) {
    o = o || {}; var today = day(o.today) || P.berlinDay();   // V2.9.3: Berlin's today, never UTC's
    var status = o.status === "sick" || o.status === "pain" ? o.status : o.status ? "healthy" : null;
    var run = function (d) {
      var parts = { rest: P.rest(o.days, d), training: P.training((o.sessions || []).filter(function (s) { return day(s.date) <= d; }), d, status), medical: P.medical(status, o.openNotes, o.overdueActions, o.recovering), food: P.food((o.meals || []).filter(function (m) { return day(m.date) <= d; }), d, o.calorieTarget) };
      var W = parts.food.active ? P.WEIGHTS_FOOD : P.WEIGHTS, c = combine(parts, W);
      return { score: c.score, parts: parts, weights: Object.assign({}, W), missing: c.missing };
    };
    var now = run(today), before = run(add(today, -7));
    /* each part's own trend against 7 days ago (Medical has no history: its inputs are today's) */
    ["rest", "training", "food"].forEach(function (k) { var a = now.parts[k].score, b = before.parts[k].score; now.parts[k].trend = a != null && b != null ? a - b : null; });
    now.parts.medical.trend = null;
    return { date: today, score: now.score, word: P.word(now.score), trend: now.score != null && before.score != null ? now.score - before.score : null,
      weights: now.weights, parts: now.parts, missing: now.missing };
  };
  /* in the pillar stat contract (PPPillars.stat), for get_character and Home */
  P.stat = function (r, PP) {
    var t = r.trend, trend = t == null ? null : t >= 3 ? "up" : t <= -3 ? "down" : "steady";
    var o = { value: r.score, label: "health score", display: r.score == null ? null : r.score + " · " + r.word, trend: trend, trend_good: trend === "steady" || trend == null ? null : trend === "up", as_of: r.date,
      note: r.score == null ? "Not enough data for the Health score yet (no Rest or Training data)." : ["rest", "training", "food", "medical"].filter(function (k) { return r.parts[k].score != null; }).map(function (k) { return k.charAt(0).toUpperCase() + k.slice(1) + " " + r.parts[k].score; }).join(" · ") + (r.missing.length ? " · " + r.missing.join(", ") : "") };
    return PP && PP.stat ? PP.stat("health", o) : Object.assign({ pillar: "health", status: r.score == null ? "no_data" : "ok" }, o);
  };
  /* the parts in short, for get_health_stat and get_body */
  P.out = function (r) {
    var o = { score: r.score, word: r.word, trend_7d: r.trend, weights: r.weights, missing: r.missing, parts: {} };
    ["rest", "training", "food", "medical"].forEach(function (k) { var p = r.parts[k]; o.parts[k] = { score: p.score, word: p.word, sentence: p.sentence, weight: p.weight, trend_7d: p.trend == null ? null : p.trend, missing: !!p.missing, active: k === "food" ? !!p.active : undefined, inputs: p.inputs || undefined }; });
    return o;
  };
  /* status in one word, from the open sick period and the open body notes:
     sick when a sick period is open; pain when an injury period is open or a pain or injury note is still at "watch";
     otherwise healthy (a long-term condition or a recovering note does not change the word) */
  P.status = function (period, notes) {
    var p = period && (period.status || period);
    if (p === "sick") return "sick";
    if (p === "injured") return "pain";
    return (notes || []).some(function (n) { return n && n.state === "watch" && (n.kind === "pain" || n.kind === "injury"); }) ? "pain" : "healthy";
  };

  /* ---------- recovery per muscle (the 3D body) ---------- */
  P.recovery = function (hits, now, tz) {
    var t = now == null ? Date.now() : typeof now === "number" ? now : new Date(now).getTime(), out = {}, merged = {};
    var dkey = function (ms) { try { if (tz) return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms)); } catch (e) { /* local day below */ } return new Date(ms).toDateString(); }, todayKey = dkey(t);
    /* one hit per muscle per session: sets from several exercises in the same session add up first */
    (hits || []).forEach(function (h) {
      if (!h || !h.muscle || !(num(h.sets) > 0)) return;
      var at = typeof h.at === "number" ? h.at : new Date(h.at).getTime(); if (isNaN(at) || at > t + 36e5) return;
      var k = h.muscle + "@" + at; if (merged[k]) merged[k].sets += num(h.sets); else merged[k] = { muscle: h.muscle, at: at, sets: num(h.sets) };
    });
    Object.keys(merged).forEach(function (k) {
      var h = merged[k], at = h.at;
      var need = P.recoveryHours(h.sets), hrs = Math.max(0, (t - at) / 36e5), f = clamp(1 - hrs / need, 0, 1);
      var o = out[h.muscle] = out[h.muscle] || { state: "fresh", fatigue: 0, hours: 0, readyAt: null, lastAt: null, sets: 0 };
      if (!o.lastAt || at > o.lastAt) { o.lastAt = at; o.sets = Math.round(h.sets * 10) / 10; }
      if (f > o.fatigue) { o.fatigue = f; o.hours = Math.round(need - hrs); o.readyAt = at + need * 36e5; }
      if (dkey(at) === todayKey) o.state = "today";
    });
    Object.keys(out).forEach(function (m) { var o = out[m]; o.fatigue = Math.round(o.fatigue * 100) / 100; if (o.state !== "today") o.state = o.fatigue > 0 ? "recovering" : "fresh"; });
    return out;
  };

  g.PPHealthScore = P;
  if (typeof module !== "undefined" && module.exports) module.exports = P;
})(typeof globalThis !== "undefined" ? globalThis : this);
