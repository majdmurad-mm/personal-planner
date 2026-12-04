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
    ctx.sb.from("measurements").select("date,measured_at,value").eq("user_id", ctx.userId).eq("metric", "weight").is("archived_at", null).gte("date", since).order("measured_at")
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
      '<span class="pp-stat-v"><span class="hx-v">' + (val == null ? "—" : esc(val)) + "</span>" + (val != null && o.unit ? "<small>" + esc(o.unit) + "</small>" : "") +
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
  window.PPHStrip = { html: html, loadWeights: loadWeights, _w: W, BANDS: BANDS, band: band };
})();
