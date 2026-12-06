/* Health stat strip (Health redesign): readiness, Body Battery, sleep, stress and weight in one compact row, on the
   Body page and on every Health sub-page. A tile never shows a bare "—" when an earlier value exists: with nothing
   today it shows the last value and its date ("71 · 2 Dec"); a value older than 7 days is marked old; the 30-day
   average sits small under each value. Weight is the latest reading from measurements (read here, once per user).
   The weight tile opens the Measurements page; the last item is the refresh button.

   PPHStrip.html(ctx, opts)      opts.compact for sub-pages
   PPHStrip.loadWeights(ctx, done) fetches the weight readings once (done is called when they arrive)

   Improvements (Dec): each value is coloured good / okay / poor on a green → yellow → red scale (weight is never judged:
   it stays neutral and shows only its trend), the word is written next to it, and a 30-day sparkline sits under each
   number with today's point marked and the 30-day average as a faint line. Hovering a point shows its day and value;
   focusing a tile shows the 30-day range. An old weigh-in (over 7 days) fades and offers "Weigh in".
   PPHStrip.BANDS is the one place for the thresholds (documented in DECISIONS.md).  */
(function () {
  var H = window.PPH, U = window.PPUI;
  var num = function (v) { return v == null || v === "" || isNaN(+v) ? null : +v; };
  var short = function (d) { return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" }); };
  var W = { key: null, rows: null, loading: false, waiting: [] };
  /* the thresholds, in one place: higher is better for readiness, Body Battery and sleep; lower is better for stress */
  var BANDS = {
    readiness: { dir: "up", good: 70, okay: 50 },     // 70 and over good, 50–69 okay, under 50 poor
    battery: { dir: "up", good: 60, okay: 30 },       // 60 and over good, 30–59 okay, under 30 poor
    sleep: { dir: "up", good: 80, okay: 60 },         // 80 and over good, 60–79 okay, under 60 poor (Garmin's own bands)
    stress: { dir: "down", good: 25, okay: 50 }       // 25 and under good (rest), 26–50 okay (low), over 50 poor
  };
  function band(key, v) {
    var b = BANDS[key]; if (!b || v == null) return null;
    return b.dir === "up" ? (v >= b.good ? "good" : v >= b.okay ? "okay" : "poor") : (v <= b.good ? "good" : v <= b.okay ? "okay" : "poor");
  }
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  /* a 30-day sparkline: points [{ d: Date, v }], the average as a faint line, the last point marked */
  function spark(pts, avg, dec, label) {
    if (!pts || pts.length < 2) return '<span class="hx-spark none" aria-hidden="true"></span>';
    var t0 = pts[0].d.getTime(), t1 = pts[pts.length - 1].d.getTime(), span = Math.max(1, t1 - t0), vs = pts.map(function (p) { return p.v; }).concat(avg != null ? [avg] : []);
    var lo = Math.min.apply(null, vs), hi = Math.max.apply(null, vs); if (hi - lo < 1e-9) { hi += 1; lo -= 1; }
    var X = function (t) { return 2 + 196 * (t - t0) / span; }, Y = function (v) { return 24 - 20 * (v - lo) / (hi - lo); }, f = function (v) { return dec ? (+v).toFixed(dec) : Math.round(v); };
    var line = pts.map(function (p) { return X(p.d.getTime()).toFixed(1) + "," + Y(p.v).toFixed(1); }).join(" "), last = pts[pts.length - 1];
    var hits = pts.map(function (p, i) { var x0 = i ? (X(pts[i - 1].d.getTime()) + X(p.d.getTime())) / 2 : 0, x1 = i < pts.length - 1 ? (X(p.d.getTime()) + X(pts[i + 1].d.getTime())) / 2 : 200; return '<rect x="' + x0.toFixed(1) + '" y="0" width="' + Math.max(1, x1 - x0).toFixed(1) + '" height="28"><title>' + esc(short(p.d) + ": " + f(p.v)) + "</title></rect>"; }).join("");
    return '<span class="hx-spark" role="img" aria-label="' + esc(label) + '"><svg viewBox="0 0 200 28" preserveAspectRatio="none" aria-hidden="true">' + (avg != null ? '<line class="avg" x1="0" x2="200" y1="' + Y(avg).toFixed(1) + '" y2="' + Y(avg).toFixed(1) + '"/>' : "") +
      '<polyline points="' + line + '"/><g class="hits">' + hits + '</g></svg><i class="now" style="left:' + (X(last.d.getTime()) / 2).toFixed(1) + "%;top:" + (Y(last.v) / 28 * 100).toFixed(1) + '%"></i></span>';
  }

  function loadWeights(ctx, done) {
    var key = ctx.sample || !ctx.userId ? "sample" : ctx.userId;
    if (W.key === key && W.rows) return done && done();
    if (done) W.waiting.push(done);
    if (W.loading && W.key === key) return;
    W.key = key; W.loading = true; W.rows = null;
    var finish = function (rows) { W.rows = rows; W.loading = false; var cb = W.waiting; W.waiting = []; cb.forEach(function (f) { f(); }); };
    if (!ctx.sb || !ctx.userId || ctx.sample) {
      var now = ctx.now || new Date(); return finish([0, 7, 14, 21, 35].map(function (n, i) { var d = H.iso(H.addDays(now, -n)); return { date: d, measured_at: d + "T07:00:00Z", value: 80.2 + i * 0.3 }; }));
    }
    var since = H.iso(H.addDays(ctx.now || new Date(), -400));
    H.allRows(function (a, b) { return ctx.sb.from("measurements").select("date,measured_at,value").eq("user_id", ctx.userId).eq("metric", "weight").is("archived_at", null).gte("date", since).order("measured_at").order("id").range(a, b); })
      .then(function (r) { finish(r && !r.error ? r.data || [] : []); }, function () { finish([]); });
  }
  /* the value to show for one daily metric: today's, else the latest earlier one with its date */
  function daily(ctx, pick) {
    var M = ctx.M, days = M.days || [], todayIso = H.iso(ctx.now || new Date()), last = null, hist = [], pts = [];
    for (var i = days.length - 1; i >= 0; i--) { var r = days[i].r; if (!r) continue; var v = pick(r); if (v == null) continue; if (!last) last = { v: v, d: days[i].d, iso: days[i].iso }; }
    days.forEach(function (x) { if (!x.r) return; var v = pick(x.r); if (v == null) return; var age = H.dayDiff(ctx.now || new Date(), x.d); if (age <= 30 && age >= 0) pts.push({ d: x.d, v: v }); if (x.iso < todayIso && age <= 30) hist.push(v); });
    return { last: last, pts: pts, avg: hist.length >= 3 ? hist.reduce(function (a, b) { return a + b; }, 0) / hist.length : null };
  }
  function tile(ctx, o) {
    var now = ctx.now || new Date(), when = o.last ? o.last.d : null, age = when ? H.dayDiff(now, when) : null, old = age != null && age > 7;
    var date = when && age !== 0 ? short(when) : null, f = function (v) { return o.dec ? (+v).toFixed(o.dec) : Math.round(v); };
    var val = o.last ? f(o.last.v) : null, bd = o.last ? band(o.key, o.last.v) : null;
    var pv = (o.pts || []).map(function (p) { return p.v; }), range = pv.length ? f(Math.min.apply(null, pv)) + "–" + f(Math.max.apply(null, pv)) : null;
    var trend = o.key === "weight" && o.last && o.avg != null ? (o.last.v - o.avg > 0.3 ? "↗ up" : o.avg - o.last.v > 0.3 ? "↘ down" : "→ steady") : null;
    var say = o.label + ": " + (val == null ? "no reading yet" : val + (o.unit ? " " + o.unit : "") + (bd ? ", " + bd : "") + (date ? ", " + date + (old ? ", older than a week" : "") : ", today") +
      (o.avg != null ? ". 30-day average " + f(o.avg) : "") + (range ? ", range " + range : "") + (trend ? ", trend " + trend.slice(2) : ""));
    return '<div class="pp-stat hx-stat' + (bd ? " b-" + bd : " b-none") + (old ? " old" : "") + '" tabindex="0" aria-label="' + esc(say) + '" title="' + esc(say) + '">' +
      '<span class="pp-lead"><span class="pp-label">' + esc(o.label) + "</span><i></i></span>" +
      '<span class="pp-stat-v"><span class="hx-v' + (val == null ? " nil" : "") + '">' + (val == null ? "No reading" : esc(val)) + "</span>" + (val != null && o.unit ? "<small>" + esc(o.unit) + "</small>" : "") +
      (bd ? '<span class="hx-band">' + bd + "</span>" : trend ? '<span class="hx-band neutral">' + trend + "</span>" : "") + (date ? '<span class="pp-stat-d' + (old ? " old" : "") + '">· ' + esc(date) + (old ? ", old" : "") + "</span>" : "") + "</span>" +
      spark(o.pts, o.avg, o.dec, o.label + " over the last 30 days" + (range ? ", from " + range : "")) +
      '<span class="pp-stat-a">' + (o.avg != null ? "30-day avg " + esc(f(o.avg)) : "No 30-day average yet") + (range ? '<span class="hx-range"> · range ' + esc(range) + "</span>" : "") + "</span>" +
      (o.key === "weight" ? (old || val == null ? '<button type="button" class="pp-link hx-nudge" data-act="go-measurements">Weigh in</button>' : '<button type="button" class="pp-link hx-nudge quiet" data-act="go-measurements">History</button>') : "") + "</div>";
  }
  function html(ctx, opts) {
    opts = opts || {}; var M = ctx.M;
    // readiness: today's score, else the latest of the 30 before it (the same formula as the Health page)
    var rd = { last: null, avg: null }, r30 = (M.ready30 || []), base = r30.filter(function (x) { return x != null; });
    if (M.ready != null) rd.last = { v: M.ready, d: ctx.now || new Date() };
    else for (var k = r30.length - 1; k >= 0 && !rd.last; k--) if (r30[k] != null && M.days[59 + k]) rd.last = { v: r30[k], d: M.days[59 + k].d };
    rd.avg = base.length >= 3 ? base.reduce(function (a, b) { return a + b; }, 0) / base.length : null;
    rd.pts = []; (M.days || []).forEach(function (x, i) { var k = i - 59; if (k >= 0 && k < r30.length && r30[k] != null && H.dayDiff(ctx.now || new Date(), x.d) <= 30) rd.pts.push({ d: x.d, v: r30[k] }); });
    if (M.ready != null) { var tdy = ctx.now || new Date(); if (!rd.pts.length || H.dayDiff(tdy, rd.pts[rd.pts.length - 1].d) !== 0) rd.pts.push({ d: tdy, v: M.ready }); }
    var bb = daily(ctx, function (r) { return num(r.body_battery_now) != null ? num(r.body_battery_now) : num(r.body_battery_high); });
    var sl = daily(ctx, function (r) { return num(r.sleep_score); }), sr = daily(ctx, function (r) { return num(r.stress_avg); });
    // weight: the latest reading; its average covers the 30 days before it
    var ws = (W.rows || []).filter(function (m) { return num(m.value) != null; }).sort(function (a, b) { return String(a.measured_at || a.date).localeCompare(String(b.measured_at || b.date)); }), lw = ws[ws.length - 1] || null, wl = null, wa = null;
    var wp = [];
    if (lw) { wl = { v: num(lw.value), d: H.pd(String(lw.date).slice(0, 10)) }; var from = H.iso(H.addDays(wl.d, -30)), prev = ws.filter(function (m) { return m.date < lw.date && m.date >= from; }).map(function (m) { return num(m.value); }); wa = prev.length >= 3 ? prev.reduce(function (a, b) { return a + b; }, 0) / prev.length : null;
      wp = ws.filter(function (m) { return String(m.date).slice(0, 10) >= from; }).map(function (m) { return { d: H.pd(String(m.date).slice(0, 10)), v: num(m.value) }; }); }
    return '<section class="hx-strip pp-frame' + (opts.compact ? " compact" : "") + '" aria-label="Status"><span class="pp-frame-l" aria-hidden="true">Stats</span><div class="pp-stats">' +
      tile(ctx, { key: "readiness", label: "Readiness", last: rd.last, avg: rd.avg, pts: rd.pts }) +
      tile(ctx, { key: "battery", label: "Body battery", last: bb.last, avg: bb.avg, pts: bb.pts }) +
      tile(ctx, { key: "sleep", label: "Sleep", last: sl.last, avg: sl.avg, pts: sl.pts }) +
      tile(ctx, { key: "stress", label: "Stress", last: sr.last, avg: sr.avg, pts: sr.pts }) +
      tile(ctx, { key: "weight", label: "Weight", last: wl, avg: wa, unit: "kg", dec: 1, pts: wp }) +
      '</div><button type="button" class="pp-btn icon quiet hx-refresh" id="refresh" data-act="refresh" aria-label="Refresh health data" title="Refresh">' + U.icon("refresh") + "</button></section>";
  }

  /* ---------- V2.9.1: the Health dashboard (the main Health page) ----------
     Left: the stat cards in three rows, one per sub-pillar (Rest; Training; Food and Medical). Each card shows the
     last-30-days average large and today's value small; a card opens its chart (or its page). Right: the Health score
     (PPHealthScore, supabase/functions/_shared/healthscore.js) with the four area cards under it.
     PPHStrip.score(ctx, x)  the score and the medical counts, from ctx.M and x = { notes, appts, actions, meals, items }
     PPHStrip.dash(ctx, sc)  the three stat rows (sc from score())
     PPHStrip.scoreCol(ctx, sc) the score column with the area cards
     PPHStrip.chart(ctx, key) the chart behind one card */
  var mean = function (a) { a = a.filter(function (v) { return v != null; }); return a.length ? a.reduce(function (p, q) { return p + q; }, 0) / a.length : null; };
  function score(ctx, x) {
    x = x || {}; var lib = window.PPHealthScore || null, M = ctx.M, td = lib && lib.berlinDay ? lib.berlinDay(ctx.now || new Date()) : H.iso(ctx.now || new Date()),   /* V2.9.3: the Berlin day, as the connector */ d10 = function (v) { return String(v || "").slice(0, 10); };
    var notes = (x.notes || []).filter(function (n) { return n.state !== "cleared"; });
    var appts = (x.appts || []).filter(function (a) { return (a.status || "planned") === "planned"; });
    var acts = (x.actions || []).filter(function (a) { return !a.done; });
    var past = function (pick, cmp) { return acts.filter(function (a) { return a.date && cmp(d10(a.date)); }).length + appts.filter(function (a) { return cmp(d10(a.date)); }).length + notes.filter(function (n) { return n.next_checkup && cmp(d10(n.next_checkup)); }).length; };
    var overdue = past(null, function (d) { return d < td; }), due = past(null, function (d) { return d <= td; });
    var next = appts.filter(function (a) { return d10(a.date) >= td; }).sort(function (a, b) { return d10(a.date).localeCompare(d10(b.date)); })[0] || null;
    var cond = (M.nextCheckup && !next) ? M.nextCheckup : null;
    var status = lib ? lib.status(M.current, notes) : (M.current && M.current.status === "sick" ? "sick" : "healthy");
    var kcal = {}; (x.items || []).forEach(function (it) { if (num(it.kcal) != null) kcal[it.meal_id] = (kcal[it.meal_id] || 0) + num(it.kcal); });
    var meals = (x.meals || M.raw.meals || []).filter(function (m) { return !m.archived_at; }).map(function (m) { return { date: d10(m.date), kcal: kcal[m.id] != null ? kcal[m.id] : num(m.calories) }; });
    var st = Object.assign({}, M.raw.settings || {}, x.settings || {});
    var r = lib ? lib.compute({ today: td, days: M.raw.daily || [], sessions: (M.sessions || []).map(function (s) { return { date: H.iso(s.d), volume_kg: s.vol }; }), meals: meals,
      status: status, openNotes: notes.length, recovering: notes.filter(function (n) { return n.state === "recovering"; }).length, overdueActions: overdue, calorieTarget: num(st.calorie_target) }) : null;
    return { r: r, status: status, notes: notes, open: notes.length, recovering: notes.filter(function (n) { return n.state === "recovering"; }).length, overdue: overdue, due: due, next: next, cond: cond, acts: acts, appts: appts, today: td };
  }
  var STATUS_WORD = { healthy: "Healthy", pain: "Pain", sick: "Sick" };
  /* V2.9.2: Body Battery for one day. Garmin's morning high is often missing on synced rows, so the day's curve peak
     (body_battery_curve: [t, value] or [t, ?, value, ?] points) or the latest reading stand in for it */
  function bbDay(r) {
    var h = num(r.body_battery_high); if (h != null) return h;
    var c = r.body_battery_curve, best = null;
    if (Array.isArray(c)) c.forEach(function (p) { var v = Array.isArray(p) ? num(p.length >= 3 ? p[2] : p[1]) : num(p); if (v != null && v >= 0 && v <= 100 && (best == null || v > best)) best = v; });
    if (best != null) return best;
    return num(r.body_battery_now);
  }
  /* the numbers behind each card: daily (or weekly) values for the chart, the 30-day average, today's value */
  function series(ctx, key) {
    var M = ctx.M, now = ctx.now || new Date(), days = M.days || [], lib = window.PPHealthScore, last60 = days.slice(-60);
    var col = function (pick) { return last60.map(function (x) { return x.r ? pick(x.r) : null; }); };
    var d60 = last60.map(function (x) { return x.d; }), out = null;
    var avg30 = function (vals) { return mean(vals.slice(-31, -1)); };
    if (key === "readiness") { var rv = last60.map(function (x) { return lib ? lib.readiness(M.raw.daily || [], x.iso) : null; }); out = { vals: rv, dates: d60, avg: avg30(rv), now: rv[rv.length - 1], unit: "", band: "readiness" }; }
    else if (key === "battery") { var bv = col(bbDay); /* V2.9.2: the high, else the curve peak, else the latest reading */ out = { vals: bv, dates: d60, avg: avg30(bv), now: num((M.T || {}).body_battery_now) != null ? num(M.T.body_battery_now) : bv[bv.length - 1], unit: "", band: "battery", note: "Morning high per day (the day's peak or latest reading when there is no high); today's value is the latest reading." }; }
    else if (key === "sleep") { var sv = col(function (r) { return num(r.sleep_score); }); out = { vals: sv, dates: d60, avg: avg30(sv), now: sv[sv.length - 1], unit: "", band: "sleep" }; }
    else if (key === "stress") { var tv = col(function (r) { return num(r.stress_avg); }); out = { vals: tv, dates: d60, avg: avg30(tv), now: tv[tv.length - 1], unit: "", band: "stress" }; }
    else if (key === "sessions" || key === "volume") {
      var mon = H.addDays(now, -((now.getDay() + 6) % 7)), wv = [], wd = [];
      for (var i = 11; i >= 0; i--) { var a = H.addDays(mon, -7 * i), b = H.addDays(a, 7), ss = (M.sessions || []).filter(function (s) { return s.d >= a && s.d < b; }); wd.push(a); wv.push(key === "sessions" ? ss.length : Math.round(ss.reduce(function (p, s) { return p + (s.vol || 0); }, 0) / 100) / 10); }
      var last28 = (M.sessions || []).filter(function (s) { var g = H.dayDiff(now, s.d); return g >= 0 && g < 28; });
      var av = key === "sessions" ? last28.length / 4 : Math.round(last28.reduce(function (p, s) { return p + (s.vol || 0); }, 0) / 4 / 100) / 10;
      out = { vals: wv, dates: wd, avg: (M.sessions || []).length ? av : null, now: (M.sessions || []).length ? wv[wv.length - 1] : null, unit: key === "sessions" ? "/wk" : "t", dec: key === "sessions" ? 1 : 1, weekly: true, nowLabel: "this week", note: key === "sessions" ? "Strength sessions per week (Hevy). The average covers the last 4 weeks." : "Tonnes lifted per week (Hevy volume). The average covers the last 4 weeks." };
    }
    else if (key === "since") {
      var ses = (M.sessions || []).map(function (s) { return s.d; }), gv = last60.map(function (x) { var l = null; ses.forEach(function (d) { if (d <= x.d && (!l || d > l)) l = d; }); return l ? H.dayDiff(x.d, l) : null; });
      out = { vals: gv, dates: d60, avg: mean(gv.slice(-30)), now: gv[gv.length - 1], unit: "d", dec: 1, nowLabel: "today", note: "Days since the last workout, day by day. Lower and steady is the aim." };
    }
    else if (key === "active") {
      var im = days.map(function (x) { return x.r ? num(x.r.intensity_minutes) : null; }), roll = [];
      for (var k = days.length - 60; k < days.length; k++) { var w7 = im.slice(Math.max(0, k - 6), k + 1), have = w7.filter(function (v) { return v != null; }); roll.push(have.length >= 1 ? have.reduce(function (p, q) { return p + q; }, 0) * 7 / have.length : null); }
      var im30 = im.slice(-31, -1), aIm = mean(im30);   // V2.9.2: the 30 days before today, any day with a reading
      out = { vals: roll, dates: d60, avg: aIm == null ? null : aIm * 7, now: roll[roll.length - 1], unit: "min", nowLabel: "last 7 days", note: "Intensity minutes from Garmin, summed over the 7 days up to each day." };
    }
    else if (key === "weight") {
      var ws = (W.rows || []).filter(function (m) { return num(m.value) != null; }), by = {};
      ws.forEach(function (m) { by[String(m.date).slice(0, 10)] = num(m.value); });
      var dd = [], vv = []; for (var j = 89; j >= 0; j--) { var dj = H.addDays(now, -j); dd.push(dj); vv.push(by[H.iso(dj)] == null ? null : by[H.iso(dj)]); }
      var lastW = ws.length ? ws.slice().sort(function (a, b) { return String(a.measured_at || a.date).localeCompare(String(b.measured_at || b.date)); }).pop() : null;
      out = { vals: vv, dates: dd, avg: mean(vv.slice(-30)), now: lastW ? num(lastW.value) : null, nowDate: lastW ? H.pd(String(lastW.date).slice(0, 10)) : null, unit: "kg", dec: 1, note: "Weigh-ins over 90 days. The full history is on the Measurements page." };
    }
    return out;
  }
  var f1 = function (v, dec) { return v == null ? "—" : dec ? (Math.round(v * Math.pow(10, dec)) / Math.pow(10, dec)).toLocaleString("en-GB", { minimumFractionDigits: v % 1 ? dec : 0, maximumFractionDigits: dec }) : String(Math.round(v)); };
  function card(ctx, key, label, o) {
    o = o || {}; var sr = o.s || series(ctx, key) || {}, bd = sr.band ? band(sr.band, sr.avg) : null, nowB = sr.band ? band(sr.band, sr.now) : null;
    var pts = []; (sr.vals || []).forEach(function (v, i) { if (v != null && (sr.weekly || H.dayDiff(ctx.now || new Date(), sr.dates[i]) <= 30)) pts.push({ d: sr.dates[i], v: v }); });
    var big = o.big != null ? o.big : f1(sr.avg, sr.dec), unit = o.unit != null ? o.unit : sr.unit || "", nil = false, noAvg = false;
    /* V2.9.2: never a bare dash. No 30-day average: the latest value stands in, its date said in words
       ("last 101.3 kg · 24 Oct"); no value at all: "No data" and "no reading this week" / "in 30 days" */
    if (o.big == null && big === "—") {
      if (sr.now != null) { big = f1(sr.now, sr.dec); noAvg = true; }
      else { big = "No data"; nil = true; }
    }
    var lastDate = sr.nowDate ? (H.dayDiff(ctx.now || new Date(), sr.nowDate) ? short(sr.nowDate) : "today") : null;
    var small = o.small != null ? o.small : nil ? (sr.weekly || key === "active" ? "no reading this week" : "no reading in 30 days") :
      noAvg ? (lastDate ? "last " + f1(sr.now, sr.dec) + (unit && unit !== "/wk" ? " " + unit : "") + " · " + lastDate : (sr.nowLabel || "today") + " · not enough days for an average yet") : (sr.now == null ? (sr.weekly ? "no reading this week" : "no reading today") : (sr.nowLabel || (sr.nowDate && H.dayDiff(ctx.now || new Date(), sr.nowDate) ? short(sr.nowDate) : "today")) + " " + f1(sr.now, sr.dec) + (unit && unit !== "/wk" ? " " + unit : "") + (nowB ? " · " + nowB : ""));
    var say = label + ": " + (o.say || ((nil ? "no data" : noAvg ? "no 30-day average yet, " + big + (unit ? " " + unit : "") : "30-day average " + big + (unit ? " " + unit : "")) + ". " + small));
    var attrs = o.tab ? ' data-tab="' + o.tab + '"' : o.act ? ' data-bp="' + o.act + '"' : ' data-chart="' + key + '" aria-expanded="false"';
    return '<button type="button" class="pp-stat hx-stat hx-card' + (bd ? " b-" + bd : " b-none") + (o.cls ? " " + o.cls : "") + '"' + attrs + ' aria-label="' + esc(say) + '" title="' + esc(say) + '">' +
      '<span class="pp-lead"><span class="pp-label">' + esc(label) + "</span></span>" +
      '<span class="pp-stat-v"><span class="hx-v' + (nil ? " nil" : "") + '">' + esc(big) + "</span>" + (unit && !nil ? "<small>" + esc(unit) + "</small>" : "") + (o.word ? '<span class="hx-band neutral">' + esc(o.word) + "</span>" : bd && !o.big ? '<span class="hx-band">' + bd + "</span>" : "") + "</span>" +
      (o.noSpark ? "" : spark(pts, sr.avg, sr.dec, label + (sr.weekly ? " per week" : " over the last 30 days"))) +
      '<span class="pp-stat-a">' + (o.big == null && !o.tab && !o.act && !nil && !noAvg ? "30-day avg · " : "") + esc(small) + "</span></button>";
  }
  /* V2.9.3: "Days since workout" is whole Berlin days from the last session, the same number as the connector's
     training inputs.days_since_last (PPHealthScore.daysSince); never a 30-day average ("1.5 days" was one). The chart
     behind it still shows the gap day by day. 0 → "Today", 1 → "1 day" (yesterday), else "4 days". */
  function sinceCard(ctx, sc) {
    var lib = window.PPHealthScore, tr = sc && sc.r && sc.r.parts ? sc.r.parts.training : null, td = (sc && sc.today) || H.iso(ctx.now || new Date());
    var ses = (ctx.M.sessions || []).map(function (s) { return { date: H.iso(s.d) }; });
    var g = tr && tr.inputs && tr.inputs.days_since_last != null ? { days: tr.inputs.days_since_last, last: tr.inputs.last } : lib && lib.daysSince ? lib.daysSince(ses, td) : null;
    if (!g) return card(ctx, "since", "Days since workout", { big: "No data", unit: "", small: "no workout logged", say: "No workout logged" });
    var n = g.days, lastD = g.last ? H.pd(g.last) : null;
    var big = n <= 0 ? "Today" : String(n), unit = n <= 0 ? "" : n === 1 ? "day" : "days";
    var small = n <= 0 ? "trained today" : n === 1 ? "last workout yesterday" : "last workout " + (lastD ? short(lastD) : n + " days ago");
    var say = n <= 0 ? "Trained today" : (n === 1 ? "1 day" : n + " days") + " since the last workout" + (lastD ? ", " + short(lastD) : "");
    return card(ctx, "since", "Days since workout", { big: big, unit: unit, small: small, say: say });
  }
  function row(name, cls, cards) { return '<section class="pp-frame hx-row ' + cls + '" aria-label="' + esc(name) + '"><span class="pp-frame-l">' + esc(name) + '</span><div class="hx-rowc">' + cards.join("") + "</div></section>"; }
  function dash(ctx, sc) {
    sc = sc || {}; var lib = window.PPHealthScore, food = sc.r ? sc.r.parts.food : null;
    var rest = row("Rest", "r-rest", [card(ctx, "readiness", "Readiness"), card(ctx, "battery", "Body Battery"), card(ctx, "sleep", "Sleep"), card(ctx, "stress", "Stress")]);
    var train = row("Training", "r-train", [card(ctx, "sessions", "Sessions a week"), card(ctx, "volume", "Weekly volume"), sinceCard(ctx, sc), card(ctx, "active", "Active minutes a week")]);
    var nx = sc.next, nd = nx ? H.pd(String(nx.date).slice(0, 10)) : sc.cond ? sc.cond.next : null, gap = nd ? H.dayDiff(nd, ctx.now || new Date()) : null;
    var stW = STATUS_WORD[sc.status] || "Healthy", cur = ctx.M.current;
    var med = [
      card(ctx, "weight", "Weight" + (food && food.active ? "" : "")),
      card(ctx, "status", "My status", { big: stW, unit: "", noSpark: true, tab: "medical", cls: "s-" + (sc.status || "healthy"), small: cur && (cur.status === "sick" || cur.status === "injured") ? "since " + short(cur.from) : sc.status === "pain" ? "a pain note is open" : "nothing open", say: "Status " + stW }),
      card(ctx, "notes", "Open body notes", { big: String(sc.open || 0), unit: "", noSpark: true, act: "notesfocus", small: sc.open ? (sc.recovering ? sc.recovering + " recovering" : "none recovering yet") : "none open", say: (sc.open || 0) + " open body notes" }),
      card(ctx, "appt", "Next appointment", { big: nd ? short(nd) : "None", unit: "", noSpark: true, tab: "medical", small: nd ? (gap === 0 ? "today" : gap === 1 ? "tomorrow" : "in " + gap + " days") + " · " + (nx ? ({ appointment: "appointment", checkup: "check-up", test: "test", vaccination: "vaccination" })[nx.kind] || "appointment" : "check-up") : "nothing planned", say: nd ? "Next appointment " + short(nd) : "No appointment planned" })
    ];
    void lib;
    return '<div class="hx-rows">' + rest + train + row("Food · Medical", "r-med", med) + '<div class="hx-chartbox pp-frame" id="hxChart" hidden></div></div>';
  }
  /* the chart behind one card, with a link to the page it belongs to */
  var CHART_PAGE = { readiness: ["rest", "Rest"], battery: ["rest", "Rest"], sleep: ["rest", "Rest"], stress: ["rest", "Rest"], sessions: ["training", "Training"], volume: ["training", "Training"], since: ["training", "Training"], active: ["training", "Training"], weight: ["food", "Food"] };
  var CHART_NAME = { readiness: "Readiness", battery: "Body Battery", sleep: "Sleep score", stress: "Average stress", sessions: "Sessions a week", volume: "Weekly volume (t)", since: "Days since the last workout", active: "Active minutes, 7-day sum", weight: "Weight (kg)" };
  function chart(ctx, key) {
    var sr = series(ctx, key); if (!sr) return "";
    var pg = CHART_PAGE[key];
    return '<span class="pp-frame-l">' + esc(CHART_NAME[key]) + '</span><div class="hx-chh"><span class="muted small">' + esc(sr.note || (sr.weekly ? "Per week, last 12 weeks." : "Last " + sr.vals.length + " days. Gaps mean no reading that day.")) + '</span><span class="hx-chb">' +
      (pg ? '<button type="button" class="pp-link" data-tab="' + pg[0] + '">Open ' + pg[1] + "</button>" : "") + (key === "weight" ? '<button type="button" class="pp-link" data-act="go-measurements">Measurements</button>' : "") +
      '<button type="button" class="pp-btn sm br" data-bp="chartclose">Close</button></span></div>' +
      H.trend(sr.vals, sr.dates, { unit: sr.unit === "/wk" ? "" : sr.unit, dec: sr.dec, dots: sr.weekly || key === "weight", label: CHART_NAME[key], empty: "Not enough readings yet to draw this chart.", periods: ctx.M.periods });
  }
  var TREND = function (t) { return t == null ? "" : t >= 3 ? "↗ +" + t : t <= -3 ? "↘ " + t : "→ " + (t > 0 ? "+" + t : t); };
  function scoreCol(ctx, sc, weightTxt) {
    var r = sc && sc.r, U = window.PPUI;
    if (!r) return '<section class="pp-frame hx-score" aria-label="Health score"><span class="pp-frame-l">Health score</span><p class="muted small">The score could not be computed.</p></section>';
    var area = function (k, name, icon) {
      var p = r.parts[k], inactive = k === "food" && !p.active;
      var fig = inactive ? (weightTxt || "No weight") : p.score == null ? "No data" : String(p.score), word = inactive ? "not active yet" : p.missing ? (p.paused ? "paused" : "no data") : p.word;
      var line = inactive ? "Weight belongs here. Scores switch on after two weeks of logged meals." : p.missing ? (p.paused ? "Paused while sick." : "No data today: left out of the score.") : p.sentence;
      return '<button type="button" class="hx-area a-' + k + (p.missing || inactive ? " off" : "") + '" data-tab="' + k + '" aria-label="' + esc(name + ": " + fig + (inactive ? "" : " of 100") + ", " + word + ". " + line) + '">' +
        '<span class="hx-ah">' + (U ? U.icon(icon) : "") + "<span>" + name + "</span>" + (!inactive && r.weights[k] ? '<i class="hx-aw">' + Math.round(r.weights[k] * 100) + " %</i>" : "") + "</span>" +
        '<span class="hx-af"><b>' + esc(fig) + "</b>" + (!inactive && p.score != null ? "<small>/100</small>" : "") + '<em class="hx-aword">' + esc(word) + "</em>" + (p.trend != null && !inactive ? '<i class="hx-at">' + TREND(p.trend) + "</i>" : "") + "</span>" +
        '<span class="hx-as">' + esc(line) + "</span></button>";
    };
    return '<section class="pp-frame hx-score" aria-label="Health score"><span class="pp-frame-l">Health score</span>' +
      '<div class="hx-sbig"><span class="hx-snum' + (r.score == null ? " nil" : "") + '">' + (r.score == null ? "No score" : r.score) + "</span>" + (r.score == null ? "" : "<small>/100</small>") + "</div>" +
      '<p class="hx-sword">' + esc(r.score == null ? "not enough data" : r.word) + (r.trend != null ? ' <span class="hx-strend" title="Against 7 days ago">' + TREND(r.trend) + " vs last week</span>" : "") + "</p>" +
      (r.missing.length ? '<p class="hx-smiss">' + esc(r.missing.join(" · ")) + "</p>" : "") +
      '<nav class="hx-areas" aria-label="What the score is made of">' + area("rest", "Rest", "rest") + area("training", "Training", "training") + area("food", "Food", "food") + area("medical", "Medical", "medical") + "</nav></section>";
  }
  /* "How this score works", for each sub-page */
  var HOW = {
    rest: "Rest is a weighted mix of today's readings: readiness 40 %, sleep score 25 %, Body Battery (the morning high) 20 % and calm (100 minus average stress) 15 %. When one is missing, the others share its weight. Readiness leads when there is one. Without today's row, yesterday's is used (the nightly sync lands after midnight). Rest counts 35 % of the Health score.",
    training: "Training rewards steadiness. Sessions this week against the pace of your usual week (the 4-week average) count 40 %, the last 7 days' volume against your 4-week weekly average 30 % (capped at 100 %, so a heavy day earns no bonus), and days since the last session 30 % (full marks up to 2 days, then 15 points less each day). While you are marked sick it is paused. Training counts 35 % of the Health score.",
    food: "Food is not active yet. It switches on by itself once meals are logged on at least 4 days a week for two weeks in a row. Then it scores whether you are in a calorie deficit: 100 when the last 7 logged days average at or under your calorie target, 4 points less for each percent over. When it is active it counts 15 % and Rest, Training and Medical shrink in proportion (about 30 / 30 / 25).",
    medical: "Medical starts at 100 when you are healthy and nothing is overdue. Being sick takes 40, an open pain or injury 10, each open body note 2 (at most 6) and each overdue health action, appointment or check-up 8 (at most 24). Medical counts 30 % of the Health score."
  };
  function how(ctx, sc, k) {
    var r = sc && sc.r; if (!r) return "";
    var p = r.parts[k], inactive = k === "food" && !p.active;
    return '<section class="hs-card hx-how"><h2>' + ({ rest: "Rest", training: "Training", food: "Food", medical: "Medical" })[k] + ' score</h2><div class="hx-howh"><span class="hx-howv">' + (inactive ? "Off" : p.score == null ? "No data" : p.score) + (inactive || p.score == null ? "" : "<small>/100</small>") + '</span><span><b>' + esc(inactive ? "not active yet" : p.missing ? "no data today" : p.word) + "</b> · " + esc(inactive ? "weight and meals are shown below" : p.sentence) + "</span></div>" +
      '<details class="hx-howd"><summary>How this score works</summary><p>' + esc(HOW[k]) + "</p></details></section>";
  }
  window.PPHStrip = { html: html, loadWeights: loadWeights, _w: W, BANDS: BANDS, band: band, score: score, dash: dash, scoreCol: scoreCol, chart: chart, how: how, series: series };
})();
