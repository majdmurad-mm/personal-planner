/* Health stat strip (Health redesign): readiness, Body Battery, sleep, stress and weight in one compact row, on the
   Body page and on every Health sub-page. A tile never shows a bare "—" when an earlier value exists: with nothing
   today it shows the last value and its date ("71 · 2 Dec"); a value older than 7 days is marked old; the 30-day
   average sits small under each value. Weight is the latest reading from measurements (read here, once per user).
   The weight tile opens the Measurements page; the last item is the refresh button.

   PPHStrip.html(ctx, opts)      opts.compact for sub-pages
   PPHStrip.loadWeights(ctx, done) fetches the weight readings once (done is called when they arrive)  */
(function () {
  var H = window.PPH, U = window.PPUI;
  var num = function (v) { return v == null || v === "" || isNaN(+v) ? null : +v; };
  var short = function (d) { return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" }); };
  var W = { key: null, rows: null, loading: false, waiting: [] };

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
    var M = ctx.M, days = M.days || [], todayIso = H.iso(ctx.now || new Date()), last = null, hist = [];
    for (var i = days.length - 1; i >= 0; i--) { var r = days[i].r; if (!r) continue; var v = pick(r); if (v == null) continue; if (!last) last = { v: v, d: days[i].d, iso: days[i].iso }; }
    days.forEach(function (x) { if (x.iso < todayIso && x.r) { var v = pick(x.r); if (v != null && H.dayDiff(ctx.now || new Date(), x.d) <= 30) hist.push(v); } });
    return { last: last, avg: hist.length >= 3 ? hist.reduce(function (a, b) { return a + b; }, 0) / hist.length : null };
  }
  function tile(ctx, o) {
    var now = ctx.now || new Date(), when = o.last ? o.last.d : null, age = when ? H.dayDiff(now, when) : null;
    var date = when && age !== 0 ? short(when) : null;
    return U.stat({ label: o.label, value: o.last ? (o.dec ? (+o.last.v).toFixed(o.dec) : Math.round(o.last.v)) : null, unit: o.unit, date: date, old: age != null && age > 7,
      avg: o.avg == null ? null : (o.dec ? o.avg.toFixed(o.dec) : Math.round(o.avg)), button: !!o.attrs, attrs: o.attrs || "",
      title: o.last ? o.label + ": " + (o.dec ? (+o.last.v).toFixed(o.dec) : Math.round(o.last.v)) + (o.unit ? " " + o.unit : "") + (date ? ", " + date + (age > 7 ? " (older than a week)" : "") : ", today") : o.label + ": no reading yet" });
  }
  function html(ctx, opts) {
    opts = opts || {}; var M = ctx.M;
    // readiness: today's score, else the latest of the 30 before it (the same formula as the Health page)
    var rd = { last: null, avg: null }, r30 = (M.ready30 || []), base = r30.filter(function (x) { return x != null; });
    if (M.ready != null) rd.last = { v: M.ready, d: ctx.now || new Date() };
    else for (var k = r30.length - 1; k >= 0 && !rd.last; k--) if (r30[k] != null && M.days[59 + k]) rd.last = { v: r30[k], d: M.days[59 + k].d };
    rd.avg = base.length >= 3 ? base.reduce(function (a, b) { return a + b; }, 0) / base.length : null;
    var bb = daily(ctx, function (r) { return num(r.body_battery_now) != null ? num(r.body_battery_now) : num(r.body_battery_high); });
    var sl = daily(ctx, function (r) { return num(r.sleep_score); }), sr = daily(ctx, function (r) { return num(r.stress_avg); });
    // weight: the latest reading; its average covers the 30 days before it
    var ws = (W.rows || []).filter(function (m) { return num(m.value) != null; }).sort(function (a, b) { return String(a.measured_at || a.date).localeCompare(String(b.measured_at || b.date)); }), lw = ws[ws.length - 1] || null, wl = null, wa = null;
    if (lw) { wl = { v: num(lw.value), d: H.pd(String(lw.date).slice(0, 10)) }; var from = H.iso(H.addDays(wl.d, -30)), prev = ws.filter(function (m) { return m.date < lw.date && m.date >= from; }).map(function (m) { return num(m.value); }); wa = prev.length >= 3 ? prev.reduce(function (a, b) { return a + b; }, 0) / prev.length : null; }
    return '<section class="hx-strip pp-frame' + (opts.compact ? " compact" : "") + '" aria-label="Status"><span class="pp-frame-l" aria-hidden="true">Stats</span><div class="pp-stats">' +
      tile(ctx, { label: "Readiness", last: rd.last, avg: rd.avg }) +
      tile(ctx, { label: "Body battery", last: bb.last, avg: bb.avg }) +
      tile(ctx, { label: "Sleep", last: sl.last, avg: sl.avg }) +
      tile(ctx, { label: "Stress", last: sr.last, avg: sr.avg }) +
      tile(ctx, { label: "Weight", last: wl, avg: wa, unit: "kg", dec: 1, attrs: ' data-act="go-measurements"' }) +
      '</div><button type="button" class="pp-btn icon quiet hx-refresh" id="refresh" data-act="refresh" aria-label="Refresh health data" title="Refresh">' + U.icon("refresh") + "</button></section>";
  }
  window.PPHStrip = { html: html, loadWeights: loadWeights, _w: W };
})();
