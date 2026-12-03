/* Health → Body: the main Health page. A status bar, the body figure with four layers (muscles, skeleton,
   organs, outer body) and a measurements chart. Reads body_notes and measurements itself; everything else comes
   from the Health page's own load (ctx.raw, ctx.M). Writes go straight to the owner's rows (RLS) and are
   archived, never deleted. Missing values show "—", never 0.

   PPBodyPage.render(host, ctx)
     ctx = { M, raw, sb, userId, sample, now }   (sb/userId null in sample mode: nothing is written) */
(function () {
  var H = window.PPH, R = window.PPBodyRegions, F = window.PPBodyFigure;
  var esc = H.esc, num = function (v) { return v == null || v === "" || isNaN(+v) ? null : +v; };
  var DAY = 864e5;
  var S = { host: null, ctx: null, layer: "muscle", mode: "load", sel: null, metric: "weight", range: 180, extra: null, extraFor: null, loading: false, msg: "", fig: null, adding: false,
    v3d: null, part3d: null, use2d: (function () { try { return localStorage.getItem("pp_body_2d") === "1"; } catch (e) { return false; } })() };
  var LAYER3D_NAMES = { outer: "Outer body", muscles: "Muscle", skeleton: "Bone or joint", organs: "Organ" };
  /* the 3D models live in the public "anatomy" storage bucket (see LICENSES.md); sample mode passes ctx.anatomyBase */
  function anatomyBase() { var c = S.ctx; if (c.anatomyBase) return c.anatomyBase; try { return c.sb ? c.sb.storage.from("anatomy").getPublicUrl("v1/").data.publicUrl : null; } catch (e) { return null; } }
  function themeOf() { var t = S.host && S.host.closest ? S.host.closest("[data-theme]") : null; return t && t.dataset.theme === "dark" ? "dark" : "light"; }
  function use3d() { return !S.use2d && window.PPBody3D && window.PPBody3D.supported() && !!anatomyBase(); }
  var LAYER_NAMES = { muscle: "Muscles", skeleton: "Skeleton", organ: "Organs", outer: "Outer body" };
  var KINDS = { pain: "Pain", injury: "Injury", condition: "Condition", checkup: "Check-up", result: "Test result", note: "Note" };
  var STATES = { watch: "Watch", recovering: "Recovering", cleared: "Cleared" };
  var BY = { me: "you", claude: "Claude", voice: "voice" };
  var METRICS = { weight: { label: "Weight", unit: "kg", dec: 1 }, waist: { label: "Waist", unit: "cm", dec: 1 }, blood_pressure: { label: "Blood pressure", unit: "mmHg", dec: 0 }, resting_hr: { label: "Resting heart rate", unit: "bpm", dec: 0 } };
  var RANGES = [[90, "3 months"], [180, "6 months"], [365, "1 year"], [0, "All"]];

  var iso = H.iso, pd = H.pd;
  var dlong = function (s) { return pd(s).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }); };
  var fixed = function (v, d) { return v == null ? "—" : (+v).toLocaleString("en-GB", { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 }); };

  /* ---------- data ---------- */
  function db() { var c = S.ctx; return c && !c.sample && c.sb && c.userId ? c.sb : null; }
  function sampleExtra(now) {
    var d = function (n) { return iso(H.addDays(now, -n)); }, notes = [
      { region: "skeleton.knee.r", layer: "skeleton", kind: "pain", state: "watch", title: "Sample: knee after stairs", added_by: "me", since: d(20) },
      { region: "skeleton.lumbar", layer: "skeleton", kind: "pain", state: "recovering", title: "Sample: lower back stiffness", added_by: "claude", since: d(9), highlight: true },
      { region: "organ.throat", layer: "organ", kind: "condition", state: "cleared", title: "Sample: sore throat", added_by: "voice", since: d(14), until: d(8) },
      { region: "outer.forearm.l", layer: "outer", kind: "injury", state: "recovering", title: "Sample: small cut", added_by: "me", since: d(3) },
    ].map(function (n, i) { return Object.assign({ id: "s" + i, note: null, created_at: d(i + 1) + "T09:00:00Z", updated_at: d(i + 1) + "T09:00:00Z", highlight: false }, n); });
    var meas = []; for (var i = 0; i < 26; i++) meas.push({ id: "m" + i, metric: "weight", date: d(i * 7), measured_at: d(i * 7) + "T07:00:00Z", value: Math.round((84 - i * 0.12 + Math.sin(i) * 0.6) * 10) / 10, unit: "kg", source: "manual" });
    return { notes: notes, meas: meas, rhr: [], missing: [] };
  }
  function fetchExtra(done) {
    var c = S.ctx, s = db();
    if (!s) { S.extra = sampleExtra(c.now || new Date()); S.extraFor = "sample"; return done(); }
    S.loading = true;
    var since = iso(H.addDays(c.now || new Date(), -730)), missing = [];
    var run = function (name, q) { return q.then(function (r) { if (r.error) { missing.push(name); return []; } return r.data || []; }, function () { missing.push(name); return []; }); };
    Promise.all([
      run("body_notes", s.from("body_notes").select("*").eq("user_id", c.userId).is("archived_at", null).order("created_at")),
      run("measurements", s.from("measurements").select("id,date,measured_at,metric,value,value2,pulse,unit,source").eq("user_id", c.userId).is("archived_at", null).gte("date", since).order("measured_at")),
      run("health_daily", s.from("health_daily").select("date,resting_hr").eq("user_id", c.userId).is("archived_at", null).gte("date", since).not("resting_hr", "is", null).order("date")),
    ]).then(function (r) {
      S.loading = false; S.extra = { notes: r[0], meas: r[1].slice().sort(function (x, y) { return String(x.measured_at).localeCompare(String(y.measured_at)); }), rhr: r[2], missing: missing }; S.extraFor = c.userId; done();
    });
  }

  /* ---------- status bar ---------- */
  function statusBar() {
    var c = S.ctx, M = c.M, now = c.now || new Date(), today = iso(now);
    var daily = (c.raw.daily || []).slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    var todayRow = daily.filter(function (d) { return d.date === today; })[0] || {};
    var past = function (pick) { var from = iso(H.addDays(now, -30)); return daily.filter(function (d) { return d.date >= from && d.date < today; }).map(pick).filter(function (v) { return v != null; }); };
    var bb = function (d) { return num(d.body_battery_now) != null ? num(d.body_battery_now) : num(d.body_battery_high); };
    var weights = (S.extra ? S.extra.meas : []).filter(function (m) { return m.metric === "weight"; });
    var lastW = weights[weights.length - 1] || null;
    var wBase = lastW ? weights.filter(function (m) { return m.date < lastW.date && m.date >= iso(H.addDays(pd(lastW.date), -30)); }).map(function (m) { return num(m.value); }) : [];
    var tiles = [
      { k: "readiness", label: "Readiness", v: M.ready, unit: "", base: (M.ready30 || []).filter(function (x) { return x != null; }), up: "good" },
      { k: "battery", label: "Body battery", v: M.energy, unit: "", base: past(bb), up: "good" },
      { k: "sleep", label: "Last night's sleep", v: num(todayRow.sleep_score), unit: "", base: past(function (d) { return num(d.sleep_score); }), up: "good",
        sub: num(todayRow.sleep_minutes_corrected) != null ? H.dur(num(todayRow.sleep_minutes_corrected)) : num(todayRow.sleep_minutes) != null ? H.dur(num(todayRow.sleep_minutes)) : null },
      { k: "stress", label: "Average stress", v: num(todayRow.stress_avg), unit: "", base: past(function (d) { return num(d.stress_avg); }), up: "bad" },
      { k: "weight", label: "Weight", v: lastW ? num(lastW.value) : null, unit: "kg", dec: 1, base: wBase, up: "neutral", sub: lastW && lastW.date !== today ? dlong(lastW.date) : null },
    ];
    return '<section class="bp-status" aria-label="Status">' + tiles.map(function (t) {
      var avg = t.base.length >= 3 ? t.base.reduce(function (a, b) { return a + b; }, 0) / t.base.length : null, arrow = "", cls = "flat", say = "";
      if (t.v != null && avg != null) {
        var diff = t.v - avg, tol = Math.max(Math.abs(avg) * (t.k === "weight" ? 0.005 : 0.05), t.k === "weight" ? 0.2 : 1);
        if (diff > tol) { arrow = "↑"; cls = t.up === "good" ? "good" : t.up === "bad" ? "bad" : "flat"; say = "above"; }
        else if (diff < -tol) { arrow = "↓"; cls = t.up === "good" ? "bad" : t.up === "bad" ? "good" : "flat"; say = "below"; }
        else { arrow = "→"; say = "about the same as"; }
      }
      var val = t.v == null ? "—" : fixed(t.v, t.dec);
      return '<div class="bp-tile"><span class="bp-tl">' + t.label + '</span><span class="bp-tv">' + val + (t.v != null && t.unit ? " <small>" + t.unit + "</small>" : "") +
        (arrow ? ' <b class="bp-ar ' + cls + '" aria-hidden="true">' + arrow + "</b>" : "") + "</span>" +
        '<span class="bp-ts">' + (t.sub ? esc(t.sub) + " · " : "") + (avg != null ? (t.v != null ? '<span class="sr">' + say + " </span>" : "") + "30-day avg " + fixed(avg, t.dec) : "No 30-day average yet") + "</span></div>";
    }).join("") + "</section>";
  }

  /* ---------- muscles: load and strength from Hevy ---------- */
  function muscleData() {
    var c = S.ctx, M = c.M, now = c.now || new Date(), load = {}, sets = {}, ex = {}, recent = {};
    var day = function (s) { return H.dayDiff(now, s.d); };
    (M.sessions || []).forEach(function (s) {
      var ago = day(s);
      s.ex.forEach(function (e) {
        var m = M.musclesOf(e.name); if (!m || !m[0] || m[0] === "none") return;
        var n = e.work.length; if (!n) return;
        var hits = [[m[0], 1]].concat((m[1] || []).map(function (x) { return [x, 0.5]; }));
        hits.forEach(function (h) {
          if (ago <= 6) load[h[0]] = (load[h[0]] || 0) + n * h[1];
          if (ago <= 30) { (recent[h[0]] = recent[h[0]] || []).push({ date: s.d, name: e.name, work: e.work, primary: h[1] === 1 }); }
        });
        if (ago <= 90) { var k = m[0]; ex[k] = ex[k] || {}; var x = ex[k][e.name] = ex[k][e.name] || { sets: 0, now: null, before: null };
          x.sets += n; e.work.forEach(function (st) { var v = H.e1rm(num(st.weight_kg), num(st.reps)); if (v == null) return; if (ago <= 30) x.now = Math.max(x.now || 0, v); else x.before = Math.max(x.before || 0, v); }); }
      });
    });
    var strength = {};
    Object.keys(ex).forEach(function (m) {
      var best = Object.keys(ex[m]).sort(function (a, b) { return ex[m][b].sets - ex[m][a].sets; })[0], x = ex[m][best];
      var trend = x.now != null && x.before != null ? (x.now > x.before * 1.02 ? "up" : x.now < x.before * 0.98 ? "down" : "flat") : null;
      strength[m] = { exercise: best, e1rm: x.now != null ? x.now : x.before, trend: trend, old: x.now == null };
    });
    Object.keys(load).forEach(function (k) { sets[k] = Math.round(load[k] * 10) / 10; });
    return { sets: sets, strength: strength, recent: recent };
  }

  /* ---------- painting the figure ---------- */
  function noteTone(n) { return n.state === "cleared" ? "cleared" : (n.kind === "pain" || n.kind === "injury") && n.state === "watch" ? "pain" : "watch"; }
  var RANK = { cleared: 0, watch: 1, pain: 2 };
  function paintMap(md) {
    var p = {}, notes = S.extra ? S.extra.notes : [];
    if (S.layer === "muscle") R.list.filter(function (r) { return r.layer === "muscle"; }).forEach(function (r) {
      if (S.mode === "load") { var s = md.sets[r.part] || 0; p[r.id] = { tone: "load", level: Math.min(1, s / 16), say: s ? s + " sets in the last 7 days" : "no sets in the last 7 days", count: s ? s + " sets" : "" }; }
      else { var st = md.strength[r.part]; p[r.id] = st ? { tone: st.trend === "up" ? "good" : st.trend === "down" ? "watch" : null, say: st.exercise + (st.e1rm ? ", estimated 1RM " + fixed(st.e1rm, 1) + " kg" : "") + (st.trend ? ", " + st.trend : ""), count: st.trend === "up" ? "↑" : st.trend === "down" ? "↓" : st.trend === "flat" ? "→" : "" } : { say: "no strength data" }; }
    });
    notes.forEach(function (n) {
      if (n.layer !== S.layer && n.layer !== "any" && !(S.layer === "organ" && (n.region === "organ.blood" || n.region === "organ.skin"))) return;
      var tone = noteTone(n), cur = p[n.region], cnt = (cur && cur.n || 0) + 1;
      if (!cur || !cur.n || RANK[tone] > RANK[cur.tone] || cur.tone === "load" || cur.tone == null || cur.tone === "good") p[n.region] = { tone: tone, highlight: !!n.highlight || !!(cur && cur.highlight), n: cnt };
      else { cur.n = cnt; cur.highlight = cur.highlight || !!n.highlight; }
    });
    Object.keys(p).forEach(function (k) { if (p[k].n) { p[k].count = p[k].n + (p[k].n > 1 ? " notes" : " note"); p[k].say = p[k].count; } });
    return p;
  }

  /* ---------- the side panel ---------- */
  function noteHTML(n) {
    var when = n.created_at ? dlong(n.created_at.slice(0, 10)) : "";
    var span = n.since ? (n.until ? dlong(n.since) + " – " + dlong(n.until) : "since " + dlong(n.since)) : "";
    return '<li class="bp-note" data-id="' + esc(n.id) + '"><div class="bp-nh"><b>' + esc(n.title) + "</b>" + (n.highlight ? '<span class="bp-hl" title="Highlighted">✦</span>' : "") + "</div>" +
      '<div class="bp-pills"><span class="pill k-' + n.kind + '">' + KINDS[n.kind] + '</span><span class="pill s-' + n.state + '">' + STATES[n.state] + "</span></div>" +
      (n.note ? '<p class="bp-nt">' + esc(n.note) + "</p>" : "") +
      '<div class="bp-meta">Added by ' + BY[n.added_by] + (when ? " · " + when : "") + (span ? " · " + span : "") + (n.updated_by && n.updated_at !== n.created_at ? " · changed by " + BY[n.updated_by] : "") + "</div>" +
      '<div class="bp-acts" role="group" aria-label="Change this note">' + Object.keys(STATES).map(function (s) { return '<button type="button" data-bp="state" data-s="' + s + '" aria-pressed="' + (n.state === s) + '">' + STATES[s] + "</button>"; }).join("") +
      '<button type="button" data-bp="hl" aria-pressed="' + !!n.highlight + '">Highlight</button><button type="button" data-bp="archive" class="ghost">Archive</button></div></li>';
  }
  function addForm(region) {
    var r = R.byId[region];
    return '<form class="bp-add" data-bp-form="note"><h3>Add a note</h3>' +
      '<label>Title<input name="title" required maxlength="120" placeholder="What is it?"></label>' +
      '<div class="bp-row"><label>Kind<select name="kind">' + Object.keys(KINDS).map(function (k) { return '<option value="' + k + '"' + (k === (r.layer === "organ" ? "condition" : "pain") ? " selected" : "") + ">" + KINDS[k] + "</option>"; }).join("") + "</select></label>" +
      '<label>State<select name="state">' + Object.keys(STATES).map(function (k) { return '<option value="' + k + '">' + STATES[k] + "</option>"; }).join("") + "</select></label>" +
      '<label>Since<input type="date" name="since"></label></div>' +
      '<label>Note<textarea name="note" rows="2" maxlength="2000"></textarea></label>' +
      '<label class="bp-check"><input type="checkbox" name="highlight"> Highlight the whole ' + esc(r.en.toLowerCase().replace(/, (left|right)$/, "")) + "</label>" +
      '<div class="bp-row end"><button type="button" class="ghost" data-bp="cancel">Cancel</button><button type="submit" class="primary">Save note</button></div><p class="bp-msg" role="status"></p></form>';
  }
  function panelHTML(md) {
    var notes = S.extra ? S.extra.notes : [];
    if (S.part3d && !S.sel) return part3dHTML(S.part3d, md);
    if (!S.sel) {
      var active = notes.filter(function (n) { return n.state !== "cleared"; }), cleared = notes.filter(function (n) { return n.state === "cleared"; });
      var row = function (n) { var r = R.byId[n.region]; return '<li><button type="button" class="bp-jump" data-bp="jump" data-region="' + esc(n.region) + '"><span class="dot t-' + noteTone(n) + '"></span><b>' + esc(n.title) + "</b><span>" + esc(r ? r.en : n.region) + (n.layer === "any" ? "" : " · " + LAYER_NAMES[n.layer].toLowerCase()) + "</span></button></li>"; };
      return '<h2>Body notes</h2>' + (S.loading ? '<p class="muted">Loading notes…</p>' : !notes.length ? '<p class="muted">No notes yet. Tap a part of the body to add one, or tell Claude.</p>' :
        (active.length ? '<h3>Active</h3><ul class="bp-list">' + active.map(row).join("") + "</ul>" : '<p class="muted">Nothing active.</p>') +
        (cleared.length ? '<details class="bp-cleared"><summary>Cleared (' + cleared.length + ")</summary><ul class=\"bp-list\">" + cleared.map(row).join("") + "</ul></details>" : "")) +
        '<p class="muted small">Tap a part of the body to see it, add a note or change one.</p>';
    }
    var r = R.byId[S.sel], h = '<div class="bp-ph"><h2>' + esc(r.en) + '</h2><button type="button" class="ghost" data-bp="close" aria-label="Back to all notes">All notes</button></div>';
    if (r.layer === "muscle") {
      var s = md.sets[r.part] || 0, st = md.strength[r.part], rec = (md.recent[r.part] || []).slice(-6).reverse();
      h += '<div class="bp-mx"><div><span class="bp-tl">Load, last 7 days</span><b>' + (s ? fixed(s, s % 1 ? 1 : 0) + " sets" : "No sets") + "</b></div>" +
        '<div><span class="bp-tl">Strength</span><b>' + (st && st.e1rm ? fixed(st.e1rm, 1) + " kg " + (st.trend === "up" ? "↑" : st.trend === "down" ? "↓" : st.trend === "flat" ? "→" : "") : "—") + "</b>" + (st ? '<span class="muted small">' + esc(st.exercise) + ", estimated 1RM" + (st.old ? ", not trained in 30 days" : "") + "</span>" : "") + "</div></div>" +
        '<p class="muted small">Primary muscle counts every set, a secondary muscle half.</p>' +
        (rec.length ? "<h3>Recent sets</h3><ul class=\"bp-sets\">" + rec.map(function (x) {
          return "<li><b>" + esc(x.name) + "</b>" + (x.primary ? "" : ' <span class="muted small">(secondary)</span>') + '<span class="muted small"> · ' + H.dstr(x.date) + "</span><div>" +
            x.work.map(function (w) { var kg = num(w.weight_kg), reps = num(w.reps); return "<span>" + (kg != null ? fixed(kg, kg % 1 ? 1 : 0) + " kg" : "") + (reps != null ? (kg != null ? " × " : "") + reps : num(w.duration_seconds) != null ? Math.round(num(w.duration_seconds) / 60) + " min" : "") + "</span>"; }).join("") + "</div></li>";
        }).join("") + "</ul>" : '<p class="muted">No sets for this muscle in the last 30 days.</p>');
    }
    var mine = notes.filter(function (n) { return n.region === S.sel; }).sort(function (a, b) { return (a.state === "cleared") - (b.state === "cleared") || (b.created_at || "").localeCompare(a.created_at || ""); });
    h += mine.length ? "<h3>Notes</h3><ul class=\"bp-notes\">" + mine.map(noteHTML).join("") + "</ul>" : r.layer === "muscle" ? "" : '<p class="muted">No notes here yet.</p>';
    h += S.adding ? addForm(S.sel) : '<button type="button" class="primary bp-addbtn" data-bp="add">Add a note</button>';
    if (S.msg) h += '<p class="bp-msg" role="status">' + esc(S.msg) + "</p>";
    return h;
  }

  function part3dHTML(p, md) {
    return '<div class="bp-ph"><h2>' + esc(p.name) + '</h2><button type="button" class="ghost" style="white-space:nowrap" data-bp="close3d" aria-label="Back to all notes">All notes</button></div>' +
      '<p class="muted">' + esc(LAYER3D_NAMES[p.layer] || p.layer) + "</p>" +
      '<p class="muted small">Notes, training load and medical items on this part follow in the next step.</p>';
  }

  /* ---------- measurements chart ---------- */
  function series() {
    var ex = S.extra || { meas: [], rhr: [] }, from = S.range ? iso(H.addDays(S.ctx.now || new Date(), -S.range)) : "0000";
    var pts = ex.meas.filter(function (m) { return m.metric === S.metric && m.date >= from; }).map(function (m) { return { d: m.date, t: new Date(m.measured_at).getTime(), v: num(m.value), v2: num(m.value2), src: m.source }; });
    if (S.metric === "resting_hr") ex.rhr.filter(function (x) { return x.date >= from; }).forEach(function (x) { pts.push({ d: x.date, t: pd(x.date).getTime() + 12 * 36e5, v: num(x.resting_hr), src: "garmin" }); });
    return pts.filter(function (p) { return p.v != null; }).sort(function (a, b) { return a.t - b.t; });
  }
  function chartHTML() {
    var m = METRICS[S.metric], pts = series(), W = Math.max(300, Math.min(1100, ((S.host && S.host.clientWidth) || 640) - 34)), Hh = W < 500 ? 190 : 230, L = 40, Rr = 56, T = 14, B = 26;   // drawn at its real width, so text stays its real size
    var ctrl = '<div class="bp-ctrl"><div class="seg" role="group" aria-label="Measurement">' + Object.keys(METRICS).map(function (k) { return '<button type="button" data-bp="metric" data-v="' + k + '" aria-pressed="' + (S.metric === k) + '">' + METRICS[k].label + "</button>"; }).join("") +
      '</div><div class="seg small" role="group" aria-label="Time range">' + RANGES.map(function (r) { return '<button type="button" data-bp="range" data-v="' + r[0] + '" aria-pressed="' + (S.range === r[0]) + '">' + r[1] + "</button>"; }).join("") + "</div></div>";
    var logForm = '<form class="bp-log" data-bp-form="meas"><label>' + (S.metric === "blood_pressure" ? "Upper" : m.label) + ' <input name="v" type="number" step="0.1" inputmode="decimal" required aria-label="' + m.label + ' value"></label>' +
      (S.metric === "blood_pressure" ? '<label>Lower <input name="v2" type="number" step="1" required></label>' : "") +
      '<span class="muted small">' + m.unit + '</span><label>Date <input name="d" type="date" value="' + iso(S.ctx.now || new Date()) + '" required></label><button type="submit" class="primary">Log</button><span class="bp-msg" role="status"></span></form>';
    if (!pts.length) return ctrl + '<div class="bp-empty">No ' + m.label.toLowerCase() + " readings in this range yet." + (S.metric === "resting_hr" ? " Garmin fills this in." : " Log one below, or tell Claude.") + "</div>" + (S.metric === "resting_hr" ? "" : logForm);
    var vs = [], ts = pts.map(function (p) { return p.t; });
    pts.forEach(function (p) { vs.push(p.v); if (p.v2 != null) vs.push(p.v2); });
    var t0 = Math.min.apply(0, ts), t1 = Math.max.apply(0, ts); if (t1 - t0 < 7 * DAY) { t0 -= 3 * DAY; t1 += 3 * DAY; }
    var lo = Math.min.apply(0, vs), hi = Math.max.apply(0, vs), pad = Math.max((hi - lo) * 0.15, S.metric === "weight" ? 1 : 3); lo -= pad; hi += pad;
    var x = function (t) { return L + (t - t0) / (t1 - t0) * (W - L - Rr); }, y = function (v) { return T + (1 - (v - lo) / (hi - lo)) * (Hh - T - B); };
    var step = (function () { var r = (hi - lo) / 4, p = Math.pow(10, Math.floor(Math.log10(r))), n = r / p; return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * p; })();
    var grid = ""; for (var g = Math.ceil(lo / step) * step; g <= hi; g += step) grid += '<line class="c-grid" x1="' + L + '" x2="' + (W - Rr) + '" y1="' + y(g).toFixed(1) + '" y2="' + y(g).toFixed(1) + '"/><text class="c-ax" x="' + (L - 6) + '" y="' + (y(g) + 4).toFixed(1) + '" text-anchor="end">' + fixed(g, step < 1 ? 1 : 0) + "</text>";
    var months = "", md = new Date(t0); md = new Date(md.getFullYear(), md.getMonth() + 1, 1); var span = (t1 - t0) / DAY, every = span > 400 ? 3 : span > 200 ? 2 : 1;
    for (var i = 0; md.getTime() <= t1 && i < 40; i++) { if (i % every === 0) months += '<text class="c-ax" x="' + x(md.getTime()).toFixed(1) + '" y="' + (Hh - 8) + '" text-anchor="middle">' + md.toLocaleDateString("en-GB", { month: "short" }) + (md.getMonth() === 0 ? " " + md.getFullYear() : "") + "</text>"; md = new Date(md.getFullYear(), md.getMonth() + 1, 1); }
    var path = function (key) { return pts.filter(function (p) { return p[key] != null; }).map(function (p, i) { return (i ? "L" : "M") + x(p.t).toFixed(1) + "," + y(p[key]).toFixed(1); }).join(""); };
    var lastP = pts[pts.length - 1], two = S.metric === "blood_pressure";
    var dots = pts.length <= 40 ? pts.map(function (p) { return '<circle class="c-dot" cx="' + x(p.t).toFixed(1) + '" cy="' + y(p.v).toFixed(1) + '" r="3.2"/>' + (two && p.v2 != null ? '<circle class="c-dot hollow" cx="' + x(p.t).toFixed(1) + '" cy="' + y(p.v2).toFixed(1) + '" r="3.2"/>' : ""); }).join("") : "";
    var lbl = two ? '<text class="c-lab" x="' + (x(lastP.t) + 8) + '" y="' + (y(lastP.v) + 4) + '">Upper</text>' + (lastP.v2 != null ? '<text class="c-lab" x="' + (x(lastP.t) + 8) + '" y="' + (y(lastP.v2) + 4) + '">Lower</text>' : "")
      : '<text class="c-lab" x="' + (x(lastP.t) + 8) + '" y="' + (y(lastP.v) + 4) + '">' + fixed(lastP.v, m.dec) + "</text>";
    S.chart = { pts: pts, x: x, y: y, W: W, two: two, unit: m.unit, dec: m.dec };
    var table = "<details class=\"bp-table\"><summary>Show as a table</summary><table><thead><tr><th>Date</th><th>" + (two ? "Upper</th><th>Lower" : m.label) + "</th><th>Source</th></tr></thead><tbody>" +
      pts.slice().reverse().map(function (p) { return "<tr><td>" + dlong(p.d) + "</td><td>" + fixed(p.v, m.dec) + (two ? "</td><td>" + fixed(p.v2, 0) : "") + "</td><td>" + esc(p.src || "") + "</td></tr>"; }).join("") + "</tbody></table></details>";
    return ctrl + (two ? '<div class="bp-legend"><span><i class="ln"></i>Upper (systolic)</span><span><i class="ln dash"></i>Lower (diastolic)</span></div>' : "") +
      '<div class="bp-chart"><svg id="bpChart" viewBox="0 0 ' + W + " " + Hh + '" role="img" aria-label="' + esc(m.label) + " over time, " + pts.length + ' readings">' + grid + months +
      '<path class="c-line" d="' + path("v") + '"/>' + (two ? '<path class="c-line dash" d="' + path("v2") + '"/>' : "") + dots + lbl +
      '<line class="c-cross" y1="' + T + '" y2="' + (Hh - B) + '" style="display:none"/><rect class="c-hit" x="' + L + '" y="0" width="' + (W - L - Rr) + '" height="' + Hh + '"/></svg><div class="bp-ctip" hidden></div></div>' +
      table + (S.metric === "resting_hr" ? '<p class="muted small">From Garmin, plus any reading you log by hand.</p>' : logForm);
  }
  function wireChart(root) {
    var svg = root.querySelector("#bpChart"); if (!svg || !S.chart) return;
    var C = S.chart, tip = root.querySelector(".bp-ctip"), cross = svg.querySelector(".c-cross");
    var move = function (e) {
      var r = svg.getBoundingClientRect(), mx = (e.clientX - r.left) / r.width * C.W, best = C.pts[0];
      C.pts.forEach(function (p) { if (Math.abs(C.x(p.t) - mx) < Math.abs(C.x(best.t) - mx)) best = p; });
      cross.style.display = ""; cross.setAttribute("x1", C.x(best.t)); cross.setAttribute("x2", C.x(best.t));
      tip.textContent = dlong(best.d) + " · " + (C.two ? fixed(best.v, 0) + "/" + fixed(best.v2, 0) : fixed(best.v, C.dec)) + " " + C.unit;
      tip.hidden = false; var px = C.x(best.t) / C.W * r.width; tip.style.left = Math.max(4, Math.min(r.width - tip.offsetWidth - 4, px - tip.offsetWidth / 2)) + "px";
    };
    svg.addEventListener("pointermove", move); svg.addEventListener("pointerdown", move);
    svg.addEventListener("pointerleave", function () { tip.hidden = true; cross.style.display = "none"; });
  }

  /* ---------- page ---------- */
  function paint(keepFocus) {
    var c = S.ctx, host = S.host, md = muscleData();
    var focusSel = null, ae = host.getRootNode().activeElement;
    if (keepFocus && ae && host.contains(ae)) focusSel = ae.dataset.bp ? '[data-bp="' + ae.dataset.bp + '"]' + (ae.dataset.v ? '[data-v="' + ae.dataset.v + '"]' : "") : null;
    var miss = S.extra && S.extra.missing.length ? '<p class="bp-warn" role="note">Some body tables are not set up yet (' + esc(S.extra.missing.join(", ")) + "). The page shows what it can.</p>" : "";
    host.innerHTML = statusBar() + miss +
      '<section class="bp-body" aria-label="Body"><div class="bp-figcol"><div class="bp-ctrl"' + (use3d() ? ' hidden' : '') + '><div class="seg" role="group" aria-label="Layer">' + R.LAYERS.map(function (l) { return '<button type="button" data-bp="layer" data-v="' + l + '" aria-pressed="' + (S.layer === l) + '">' + LAYER_NAMES[l] + "</button>"; }).join("") + "</div>" +
      (S.layer === "muscle" ? '<div class="seg small" role="group" aria-label="Muscle view"><button type="button" data-bp="mode" data-v="load" aria-pressed="' + (S.mode === "load") + '">Load</button><button type="button" data-bp="mode" data-v="strength" aria-pressed="' + (S.mode === "strength") + '">Strength</button></div>' : "") +
      '</div><div id="bpFig"></div><div class="bp-legendrow">' + legend() + '</div></div><aside class="bp-panel" aria-live="polite">' + panelHTML(md) + "</aside></section>" +
      '<section class="bp-meas" aria-label="Measurements"><h2>Measurements</h2>' + chartHTML() + "</section>";
    if (use3d()) { mount3d(host.querySelector("#bpFig")); wireChart(host); if (focusSel) { var el3 = host.querySelector(focusSel); if (el3) el3.focus({ preventScroll: true }); } return; }
    S.fig = F.render(host.querySelector("#bpFig"), { layer: S.layer, lang: "en", paint: paintMap(md), onSelect: function (id) { S.sel = id; S.adding = false; S.msg = ""; paint(); var p = host.querySelector(".bp-panel h2"); if (p) { p.setAttribute("tabindex", "-1"); if (window.innerWidth < 760) p.scrollIntoView({ behavior: "smooth", block: "start" }); } } });
    wireChart(host);
    if (focusSel) { var el = host.querySelector(focusSel); if (el) el.focus({ preventScroll: true }); }
  }
  function mount3d(slot) {
    if (!slot) return;
    if (!S.v3d) S.v3d = window.PPBody3D.mount(slot, { base: anatomyBase(), theme: themeOf(), onSelect: function (p) { S.part3d = p; S.sel = null; S.adding = false; S.msg = ""; var pn = S.host.querySelector(".bp-panel"); if (pn) { pn.innerHTML = panelHTML(muscleData()); var h2 = pn.querySelector("h2"); if (h2 && p) { h2.setAttribute("tabindex", "-1"); if (window.innerWidth < 760) h2.scrollIntoView({ behavior: "smooth", block: "start" }); } } } });
    else { slot.appendChild(S.v3d.el); S.v3d.setTheme(themeOf()); }
  }
  function legend() { var l = legend2d(); return use3d() ? l : l + back3dBtn(); }
  function back3dBtn() { return !S.use2d || !window.PPBody3D || !window.PPBody3D.supported() || !anatomyBase() ? "" : ' <button type="button" class="ghost small" style="white-space:nowrap" data-bp="fig3d">Show the 3D body</button>'; }
  function legend2d() {
    if (use3d()) return '<span class="muted small">Drag to turn, pinch or scroll to zoom. Tap a part to open it.</span> <button type="button" class="ghost small" style="white-space:nowrap" data-bp="fig2d">Show the 2D figure</button>';
    if (S.layer === "muscle" && S.mode === "load") return '<span><i class="sw load"></i>Sets in the last 7 days: none → 16 or more</span>';
    if (S.layer === "muscle") return '<span><i class="sw good"></i>Stronger than the month before</span><span><i class="sw watch"></i>Weaker</span><span class="muted">Estimated 1RM of the main exercise</span>';
    return '<span><i class="sw watch"></i>Watch or recovering</span><span><i class="sw pain"></i>Pain or injury</span><span><i class="sw cleared"></i>Cleared</span><span><i class="sw glow"></i>Highlighted</span>';
  }

  /* ---------- actions ---------- */
  function noteById(id) { return (S.extra.notes || []).filter(function (n) { return n.id === id; })[0]; }
  function write(q, okMsg) {
    var s = db(); if (!s) { S.msg = "This is sample data, so nothing was saved."; paint(); return; }
    q(s).then(function (r) {
      if (r && r.error) { S.msg = "Couldn’t save: " + r.error.message; paint(); return; }
      S.msg = okMsg || ""; fetchExtra(function () { paint(true); });
    });
  }
  function onClick(e) {
    var t = e.target.closest && e.target.closest("[data-bp]"); if (!t || !S.host.contains(t)) return;
    var a = t.dataset.bp, li = t.closest(".bp-note"), n = li ? noteById(li.dataset.id) : null, now = new Date().toISOString();
    if (a === "layer") { S.layer = t.dataset.v; if (S.sel && R.byId[S.sel].layer !== S.layer && R.byId[S.sel].layer !== "any") S.sel = null; S.adding = false; return paint(true); }
    if (a === "mode") { S.mode = t.dataset.v; return paint(true); }
    if (a === "metric") { S.metric = t.dataset.v; return paint(true); }
    if (a === "range") { S.range = +t.dataset.v; return paint(true); }
    if (a === "close") { S.sel = null; S.adding = false; S.msg = ""; return paint(); }
    if (a === "close3d") { S.part3d = null; if (S.v3d) S.v3d.select(null); return paint(true); }
    if (a === "fig2d" || a === "fig3d") { S.use2d = a === "fig2d"; try { localStorage.setItem("pp_body_2d", S.use2d ? "1" : "0"); } catch (e) {} if (S.use2d && S.v3d) { S.v3d.destroy(); S.v3d = null; S.part3d = null; } return paint(); }
    if (a === "jump") { var rid = t.dataset.region, r = R.byId[rid]; S.sel = rid; if (r && r.layer !== "any") S.layer = r.layer; S.msg = ""; paint(); if (S.fig) S.fig.focus(rid); return; }
    if (a === "add") { S.adding = true; S.msg = ""; paint(); var i = S.host.querySelector('.bp-add input[name="title"]'); if (i) i.focus(); return; }
    if (a === "cancel") { S.adding = false; return paint(); }
    if (!n) return;
    if (a === "state") { var st = t.dataset.s; if (st === n.state) return; return write(function (s) { return s.from("body_notes").update({ state: st, until: st === "cleared" ? (n.until || iso(new Date())) : null, updated_by: "me", updated_at: now }).eq("id", n.id); }, "Marked " + STATES[st].toLowerCase() + "."); }
    if (a === "hl") return write(function (s) { return s.from("body_notes").update({ highlight: !n.highlight, updated_by: "me", updated_at: now }).eq("id", n.id); });
    if (a === "archive") return write(function (s) { return s.from("body_notes").update({ archived_at: now, updated_by: "me", updated_at: now }).eq("id", n.id); }, "Archived. It is kept, just no longer shown.");
  }
  function onSubmit(e) {
    var f = e.target, kind = f.dataset && f.dataset.bpForm; if (!kind) return; e.preventDefault();
    var fd = new FormData(f), c = S.ctx, msg = f.querySelector(".bp-msg");
    if (kind === "note") {
      var r = R.byId[S.sel], title = String(fd.get("title") || "").trim(); if (!title) return;
      var row = { user_id: c.userId, layer: r.layer, region: r.id, kind: fd.get("kind"), state: fd.get("state"), title: title, note: String(fd.get("note") || "").trim() || null, since: fd.get("since") || null, highlight: !!fd.get("highlight"), added_by: "me" };
      S.adding = false; return write(function (s) { return s.from("body_notes").insert(row); }, "Note saved.");
    }
    if (kind === "meas") {
      var v = num(fd.get("v")), v2 = num(fd.get("v2")), d = String(fd.get("d") || iso(new Date()));
      if (v == null) return; if (S.metric === "blood_pressure" && !(v2 < v)) { if (msg) msg.textContent = "The lower value should be smaller than the upper one."; return; }
      var at = d === iso(new Date()) ? new Date().toISOString() : new Date(d + "T08:00:00").toISOString();
      var row2 = { user_id: c.userId, date: d, measured_at: at, metric: S.metric, value: v, value2: S.metric === "blood_pressure" ? v2 : null, unit: METRICS[S.metric].unit, source: "manual" };
      if (!db()) { if (msg) msg.textContent = "This is sample data, so nothing was saved."; return; }
      db().from("measurements").insert(row2).then(function (res) { if (res.error) { if (msg) msg.textContent = "Couldn’t save: " + res.error.message; return; } fetchExtra(function () { paint(true); var m2 = S.host.querySelector(".bp-log .bp-msg"); if (m2) m2.textContent = "Logged."; }); });
    }
  }

  function render(host, ctx) {
    var fresh = S.host !== host;
    S.host = host; S.ctx = ctx;
    if (fresh) {
      host.addEventListener("click", onClick); host.addEventListener("submit", onSubmit);
      var lastW = 0, tm = null; window.addEventListener("resize", function () { clearTimeout(tm); tm = setTimeout(function () { if (!S.host || !S.host.isConnected) return; var w = S.host.clientWidth; if (Math.abs(w - lastW) > 40) { lastW = w; paint(true); } }, 200); });
    }
    var key = ctx.sample || !ctx.userId ? "sample" : ctx.userId;
    if (!S.extra || S.extraFor !== key || ctx.reloadExtra) { S.extra = S.extra && S.extraFor === key ? S.extra : null; paint(); fetchExtra(function () { paint(true); }); }
    else paint();
  }
  window.PPBodyPage = { render: render, state: S, _muscleData: function () { return muscleData(); } };
})();
