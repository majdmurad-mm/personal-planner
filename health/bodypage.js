/* Health → Body: the main Health page, on one screen. The stat strip on top (health/strip.js); the 3D body large on
   the left (or the 2D figure where 3D can't run); the four door cards (Training, Rest, Food, Medical) and the body
   notes on the right. The measurements chart is its own view (ctx.view "measurements"), opened from the weight tile.
   Reads body_notes, body_marks and measurements itself; everything else comes from the Health page's own load
   (ctx.raw, ctx.M). Writes go straight to the owner's rows (RLS) and are archived, never deleted.

   PPBodyPage.render(host, ctx)
     ctx = { M, raw, sb, userId, sample, now, view }   (sb/userId null in sample mode: nothing is written) */
(function () {
  var H = window.PPH, R = window.PPBodyRegions, F = window.PPBodyFigure;
  var esc = H.esc, num = function (v) { return v == null || v === "" || isNaN(+v) ? null : +v; };
  var DAY = 864e5;
  var S = { host: null, ctx: null, layer: "muscle", mode: "recovery", sel: null, metric: "weight", range: 180, extra: null, extraFor: null, loading: false, msg: "", fig: null, adding: false,
    v3d: null, part3d: null, point3d: null, load3d: true, paint3d: "recovery", chartKey: null, sc: null, ticked: {}, actMsg: "", view: "body", sums: null, marking: false, openNote: null, openItem: null, use2d: (function () { try { return localStorage.getItem("pp_body_2d") === "1"; } catch (e) { return false; } })() };
  var LAYER3D_NAMES = { muscles: "Muscle", skeleton: "Bone or joint", organs: "Organ" };
  /* the 3D models live in the public "anatomy" storage bucket (see LICENSES.md); sample mode passes ctx.anatomyBase */
  function anatomyBase() { var c = S.ctx; if (c.anatomyBase) return c.anatomyBase; try { return c.sb ? c.sb.storage.from("anatomy").getPublicUrl("v1/").data.publicUrl : null; } catch (e) { return null; } }
  function themeOf() { var t = S.host && S.host.closest ? S.host.closest("[data-theme]") : null; return t && t.dataset.theme === "dark" ? "dark" : "light"; }
  function use3d() { return !S.use2d && window.PPBody3D && window.PPBody3D.supported() && !!anatomyBase(); }
  /* ---------- the 3D body: colours, markers, places ---------- */
  var L3TO2 = { muscles: "muscle", organs: "organ", skeleton: "skeleton" }, L2TO3 = { muscle: "muscles", organ: "organs", skeleton: "skeleton" };   // V2.9.2: no outer layer
  /* V2.9.2: the muscle layer is the body's surface. A muscle note's pin (without its own clicked point) sits on the
     outside of the muscle layer, facing the way its region faces (PPBodyRegions.FACING); body3d finds that spot */
  function facingOf(n) {
    var m = /^muscle.([a-z_]+?)(?:.(l|r))?$/.exec(n.region || ""), f = m && R.FACING ? R.FACING[m[1]] : null, side = m && m[2] ? m[2] : (/, left$/.test(n.part_name || "") ? "l" : /, right$/.test(n.part_name || "") ? "r" : null);
    if (f === "front") return [0, 0, 1]; if (f === "back") return [0, 0, -1]; if (f === "up") return [0, 1, 0];
    if ((f === "lateral" || f === "medial") && side) { var x = side === "l" ? 1 : -1; return [f === "lateral" ? x : -x, 0, 0]; }   // the body's left is +x
    return null;   // the nearest outside
  }
  /* status colours on the model (surfaces need a lighter amber than text); the page shows each with its shape too */
  var TONES = { light: { pain: "#B23A26", watch: "#C48A12", cleared: "#8A877E", medical: "#3F4FB3" }, dark: { pain: "#EE7A63", watch: "#E6B54E", cleared: "#9C988D", medical: "#93A0F0" } };
  function tone(t) { return TONES[themeOf()][t]; }
  var SHAPE = { pain: "pain", watch: "watch", cleared: "cleared" };
  /* muscle load: working sets in the last 7 days on one continuous gradient, green (light) → yellow (moderate) → red
     (at or above the weekly target, intensely trained). Untrained muscles keep the plain study-model material. */
  var LOAD_HIGH = 16;   // sets in 7 days that count as high (the weekly target); red from here on
  var LOAD_STOPS = { light: ["#3E9E58", "#E2B12A", "#C9402E"], dark: ["#5CCB89", "#EBC34B", "#EE6B56"] };
  function loadColor(sets, th) { var t = Math.max(0, Math.min(1, sets / LOAD_HIGH)), c = LOAD_STOPS[th]; return t <= 0.5 ? mix(c[0], c[1], t / 0.5) : mix(c[1], c[2], (t - 0.5) / 0.5); }
  var LOAD_STEPS = [["none", "0"], ["light", "1–5"], ["moderate", "6–15"], ["high", "16+"]];
  /* V2.9.1: recovery (the default): each muscle by the time since it was last trained (PPHealthScore.recovery in
     supabase/functions/_shared/healthscore.js): worked today red, recovering amber (stronger the more is left),
     fresh green once recovered (muscles not trained in the last 7 days keep the plain model colour). The 7-day load
     stays as its own toggle, labelled Load. */
  function recColor(r, th) { var c = LOAD_STOPS[th]; return r.state === "today" ? c[2] : r.state === "recovering" ? mix(c[1], c[2], Math.max(0, Math.min(1, r.fatigue)) * 0.55) : c[0]; }
  var REC_STEPS = [["fresh", 0], ["recovering", 1], ["worked today", 2]];
  function muscleBase(th) { return (window.PPBody3D && window.PPBody3D.baseColor && window.PPBody3D.baseColor("muscles", th)) || (th === "dark" ? "#9C9A95" : "#E4DFD4"); }
  var ITEM_KINDS = { appointment: "Appointment", document: "Document", period: "Sick or injured period" };
  function mix(a, b, t) { var p = function (h, i) { return parseInt(h.slice(1 + i * 2, 3 + i * 2), 16); }; return "#" + [0, 1, 2].map(function (i) { return ("0" + Math.round(p(a, i) + (p(b, i) - p(a, i)) * t).toString(16)).slice(-2); }).join(""); }
  /* the 2D region a 3D part belongs to, when there is a clear one (muscles, through the muscle table) */
  /* the 2D region for a 3D part, so a note added on the 3D body also shows on the 2D figure (the fallback):
     1. muscles through the muscle table, 2. the part named in shared/region_parts.js for a region (clear fits),
     3. with near: the closest region on the same layer to the clicked point , within 15 cm */
  var REV = null, ANCHORS = null;
  function regionIndex() {
    var RP = window.PPRegionParts, v = S.v3d; if (!RP || !v || !v.parts) return false; if (REV) return true;
    var find = function (n) { return v.byName[n] || v.byName[String(n).replace(/, (left|right)$/, "")] || null; };
    REV = {}; ANCHORS = [];
    R.list.forEach(function (r) {
      var f = RP.forRegion(r.id); if (f.fit === "none") return;
      var p = find(f.part), at = f.at ? find(f.at) : p; if (!p) return;
      if (f.fit === "clear" && p.node !== "Body" && !REV[p.node]) REV[p.node] = r.id;
      if (at && at.center) ANCHORS.push({ region: r.id, layer: r.layer, c: at.center });
    });
    return true;
  }
  function regionFor(p, point, near) {
    if (!p) return null;
    var MP = window.PPMuscleParts;
    if (p.layer === "muscles" && MP) { var g = MP.groupOf(p.name); if (g) { var id = "muscle." + g + (p.side ? "." + (p.side === "left" ? "l" : "r") : ""); if (R.byId[id]) return id; if (R.byId["muscle." + g]) return "muscle." + g; } }
    if (!regionIndex()) return null;
    if (REV[p.node]) return REV[p.node];
    if (!near) return null;
    var at = point || p.center, l2 = L3TO2[p.layer]; if (!at) return null;
    var best = null, bd = 0.15; ANCHORS.forEach(function (a) { if (a.layer !== l2) return; var d = Math.hypot(a.c[0] - at[0], a.c[1] - at[1], a.c[2] - at[2]); if (d < bd) { bd = d; best = a.region; } });
    return best;
  }
  function paint3d(md) {
    var th = themeOf(), v = S.v3d, MP = window.PPMuscleParts, p = { muscles: {}, skeleton: {}, organs: {} }, ex = S.extra || {};
    if (S.paint3d === "load" && MP && v && v.parts) {
      Object.keys(MP.GROUPS).forEach(function (g) {
        var s = md.sets[g] || 0; if (!s) return;
        MP.partsOf(g).forEach(function (x) { var node = v.nodeOf(x.name); if (node) p.muscles[node] = { color: loadColor(s * x.weight, th), glow: Math.max(0, Math.min(1, (s * x.weight) / LOAD_HIGH)) }; });   // helpers count half
      });
    }
    if (S.paint3d === "recovery" && MP && v && v.parts) {
      Object.keys(MP.GROUPS).forEach(function (g) {
        var r = md.rec[g]; if (!r) return;
        MP.partsOf(g).forEach(function (x) { var node = v.nodeOf(x.name); if (node) p.muscles[node] = { color: recColor(r, th), glow: r.state === "fresh" ? 0.15 : Math.max(0.3, r.fatigue) * (x.weight < 1 ? 0.6 : 1) }; });
      });
    }
    (ex.notes || []).forEach(function (n) {
      if (!n.part || n.state === "cleared" || !n.highlight) return; var l = L2TO3[n.layer], t = noteTone(n); if (!p[l] || l === "muscles") return;
      if (!(p[l][n.part] && p[l][n.part].tone === "pain")) p[l][n.part] = { color: tone(t), tone: t };
    });
    return p;
  }
  function placeOf(node, point) { if (point && point.length === 3) return point.map(Number); var q = S.v3d && S.v3d.part(node); return q && q.center ? q.center : null; }
  function markers3d() {
    var ex = S.extra || {}, out = [];
    (ex.notes || []).forEach(function (n) { if (!n.part) return; var own = n.point && n.point.length === 3, at = placeOf(n.part, n.point), t = noteTone(n); if (at) out.push({ id: n.id, kind: "note", node: n.part, point: at, onCenter: !own, surface: !own && n.layer === "muscle" ? { dir: facingOf(n) } : null, shape: t, color: tone(t), rim: themeOf() === "dark" ? "#15181C" : "#FBF9F4", label: n.title }); });
    (ex.marks || []).forEach(function (m) { var own = m.point && m.point.length === 3, at = placeOf(m.part, m.point); if (!at) return; var it = itemOf(m); out.push({ id: m.id, kind: "mark", node: m.part, point: at, onCenter: !own, shape: "medical", color: tone("medical"), rim: themeOf() === "dark" ? "#15181C" : "#FBF9F4", label: it ? it.label : ITEM_KINDS[m.item_kind] }); });
    return out;
  }
  function refresh3d(md) { if (!S.v3d) return; S.v3d.setPaint(paint3d(md || muscleData())); S.v3d.setMarkers(markers3d()); S.v3d.setLegend(legend3d()); }
  function itemOf(m) {
    var it = S.extra && S.extra.items && S.extra.items[m.item_kind] && S.extra.items[m.item_kind][m.item_id]; if (!it) return null;
    var label = m.item_kind === "period" ? (({ sick: "Sick", injured: "Injured", "break": "Break" })[it.status] || "Period") + " from " + dlong(it.start_date) : it.title || ITEM_KINDS[m.item_kind];
    return Object.assign({ label: label }, it);
  }
  function panelLabel() { return S.part3d ? (({ muscles: "Muscle", skeleton: "Bone or joint", organs: "Organ" })[S.part3d.layer] || "Part") : S.sel ? "Body area" : "Body notes"; }
  function repaintPanel() { var pn = S.host && S.host.querySelector(".bp-panel"); if (pn) { pn.innerHTML = panelHTML(muscleData()); var lb = pn.parentNode.querySelector(".pp-frame-l"); if (lb) lb.textContent = panelLabel(); } return pn; }

  var LAYER_NAMES = { muscle: "Muscles", skeleton: "Skeleton", organ: "Organs" };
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
      { region: "muscle.thigh_inner.r", layer: "muscle", part: "Adductor longus.r", part_name: "Adductor longus, right", point: null, kind: "injury", state: "recovering", title: "Sample: small cut", added_by: "me", since: d(3) },
    ].map(function (n, i) { return Object.assign({ id: "s" + i, note: null, created_at: d(i + 1) + "T09:00:00Z", updated_at: d(i + 1) + "T09:00:00Z", highlight: false }, n); });
    notes.push({ id: "s9", region: null, layer: "skeleton", part: "Patella.r", part_name: "Patella, right", point: null, kind: "pain", state: "watch", title: "Sample: kneecap after running", added_by: "me", since: d(4), note: null, created_at: d(4) + "T09:00:00Z", updated_at: d(4) + "T09:00:00Z", highlight: false });
    var marks = [{ id: "mk0", part: "Vertebra L4", part_name: "Vertebra L4", layer: "skeleton", item_kind: "appointment", item_id: "a0", point: [0, 1.015, -0.06] }];
    var items = { appointment: { a0: { id: "a0", date: d(-6), kind: "checkup", title: "Sample: back check-up", practice: null, status: "planned", note: null } }, document: { k0: { id: "k0", title: "Sample: scan report", summary: "Sample document tagged health.", tags: ["health"] } }, period: {} };
    var meas = []; for (var i = 0; i < 26; i++) meas.push({ id: "m" + i, metric: "weight", date: d(i * 7), measured_at: d(i * 7) + "T07:00:00Z", value: Math.round((84 - i * 0.12 + Math.sin(i) * 0.6) * 10) / 10, unit: "kg", source: "manual" });
    var actions = [{ id: "sa0", title: "Sample: renew a prescription", date: d(2), done: false }, { id: "sa1", title: "Sample: book a dental check-up", date: d(-12), done: false }];
    return { notes: notes, meas: meas, rhr: [], missing: [], marks: marks, items: items, actions: actions };
  }
  function fetchExtra(done) {
    var c = S.ctx, s = db();
    // the invented examples ("Sample: …") only ever fill the empty demo state; without a database but outside the demo, nothing is shown
    if (!s) { S.extra = c.sample ? sampleExtra(c.now || new Date()) : { notes: [], meas: [], rhr: [], missing: [], marks: [], items: { appointment: {}, document: {}, period: {} }, actions: [] }; S.extraFor = "sample"; return done(); }
    S.loading = true;
    var since = iso(H.addDays(c.now || new Date(), -730)), missing = [];
    var run = function (name, q) { return q.then(function (r) { if (r.error) { missing.push(name); return []; } return r.data || []; }, function () { missing.push(name); return []; }); };
    Promise.all([
      run("body_notes", s.from("body_notes").select("*").eq("user_id", c.userId).is("archived_at", null).order("created_at")),
      run("measurements", H.allRows(function (a, b) { return s.from("measurements").select("id,date,measured_at,metric,value,value2,pulse,unit,source").eq("user_id", c.userId).is("archived_at", null).gte("date", since).order("measured_at").order("id").range(a, b); })),
      run("health_daily", H.allRows(function (a, b) { return s.from("health_daily").select("date,resting_hr").eq("user_id", c.userId).is("archived_at", null).gte("date", since).not("resting_hr", "is", null).order("date").range(a, b); })),
      run("body_marks", s.from("body_marks").select("*").eq("user_id", c.userId).is("archived_at", null).order("created_at")),
      run("health_appointments", s.from("health_appointments").select("id,date,kind,title,practice,status,note").eq("user_id", c.userId).is("archived_at", null).order("date", { ascending: false }).limit(300)),
      run("health_status", s.from("health_status").select("id,status,start_date,end_date,note").eq("user_id", c.userId).is("archived_at", null).order("start_date", { ascending: false }).limit(200)),
      // Knowledge files that belong to Health: tagged "health" or set to the Health area
      run("knowledge_items", s.from("knowledge_items").select("id,title,summary,tags,meta").eq("user_id", c.userId).is("archived_at", null).or("tags.cs.{health},meta->>area.eq.health").order("created_at", { ascending: false }).limit(300)),
      // V2.9.1: health actions (My actions): tasks with pillar health, category Health, or written by the Health page
      run("actions", s.from("actions").select("id,title,date,done,done_at,category,pillar,source,kind").eq("user_id", c.userId).is("archived_at", null).or("pillar.eq.health,category.eq.Health,source.eq.health").order("date", { ascending: true }).limit(300)),
    ]).then(function (r) {
      var byId = function (rows) { var o = {}; rows.forEach(function (x) { o[x.id] = x; }); return o; };
      var items = { appointment: byId(r[4]), period: byId(r[5]), document: byId(r[6]) };
      missing = missing.filter(function (m) { return m !== "knowledge_items" && m !== "health_status" && m !== "actions"; });
      var since3 = new Date(Date.now() - 3 * 864e5).toISOString(), acts = r[7].filter(function (a) { return a.kind !== "block" && (!a.done || (a.done_at && a.done_at >= since3)); });
      S.loading = false; S.extra = { notes: r[0], meas: r[1].slice().sort(function (x, y) { return String(x.measured_at).localeCompare(String(y.measured_at)); }), rhr: r[2], missing: missing, marks: r[3], items: items, actions: acts }; S.extraFor = c.userId; done();
    });
  }

  /* ---------- status bar: replaced by the shared stat strip (health/strip.js); kept for reference ---------- */
  function statusBarOld() {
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
    /* recovery: one hit per muscle per session, timed at the session's end (its start + length; a day without a time
       counts from 18:00); muscles not trained in the last 7 days are left out (plain) */
    var hits = [];
    (M.sessions || []).forEach(function (s) {
      if (day(s) > 6) return; var at = (s.at ? s.at.getTime() : new Date(s.d.getFullYear(), s.d.getMonth(), s.d.getDate(), 18).getTime()) + (s.mins || 0) * 6e4;
      s.ex.forEach(function (e) { var m = M.musclesOf(e.name), n = e.work.length; if (!m || !m[0] || m[0] === "none" || !n) return; hits.push({ muscle: m[0], sets: n, at: at }); (m[1] || []).forEach(function (x) { hits.push({ muscle: x, sets: n * 0.5, at: at }); }); });
    });
    var rec = window.PPHealthScore ? window.PPHealthScore.recovery(hits, now.getTime()) : {};
    return { sets: sets, strength: strength, recent: recent, rec: rec };
  }

  /* ---------- painting the figure ---------- */
  function recSay(rc) { return rc.state === "today" ? "worked today, " + fixed(rc.sets, rc.sets % 1 ? 1 : 0) + " sets" : rc.state === "recovering" ? "recovering, about " + rc.hours + " h left" : "fresh"; }
  function noteTone(n) { return n.state === "cleared" ? "cleared" : (n.kind === "pain" || n.kind === "injury") && n.state === "watch" ? "pain" : "watch"; }
  var RANK = { cleared: 0, watch: 1, pain: 2 };
  function paintMap(md) {
    var p = {}, notes = S.extra ? S.extra.notes : [];
    if (S.layer === "muscle") R.list.filter(function (r) { return r.layer === "muscle" && (R.SURFACE || []).indexOf(r.part) < 0; }).forEach(function (r) {   // surface regions carry notes only
      if (S.mode === "recovery") { var rc = md.rec[r.part]; p[r.id] = rc ? { tone: "load", level: rc.state === "today" ? 1 : rc.state === "recovering" ? 0.5 + rc.fatigue * 0.35 : 0.04, say: recSay(rc), count: rc.state === "today" ? "today" : rc.state === "recovering" ? "≈" + rc.hours + " h" : "" } : { say: "not trained in the last 7 days" }; }
      else if (S.mode === "load") { var s = md.sets[r.part] || 0; p[r.id] = { tone: "load", level: Math.min(1, s / 16), say: s ? s + " sets in the last 7 days" : "no sets in the last 7 days", count: s ? s + " sets" : "" }; }
      else { var st = md.strength[r.part]; p[r.id] = st ? { tone: st.trend === "up" ? "good" : st.trend === "down" ? "watch" : null, say: st.exercise + (st.e1rm ? ", estimated 1RM " + fixed(st.e1rm, 1) + " kg" : "") + (st.trend ? ", " + st.trend : ""), count: st.trend === "up" ? "↑" : st.trend === "down" ? "↓" : st.trend === "flat" ? "→" : "" } : { say: "no strength data" }; }
    });
    notes.forEach(function (n) {
      if (!n.region) return;
      if (n.layer !== S.layer && n.layer !== "any" && !(S.layer === "organ" && (n.region === "organ.blood" || n.region === "organ.skin"))) return;
      var tone = noteTone(n), cur = p[n.region], cnt = (cur && cur.n || 0) + 1;
      if (!cur || !cur.n || RANK[tone] > RANK[cur.tone] || cur.tone === "load" || cur.tone == null || cur.tone === "good") p[n.region] = { tone: tone, highlight: !!n.highlight || !!(cur && cur.highlight), n: cnt };
      else { cur.n = cnt; cur.highlight = cur.highlight || !!n.highlight; }
    });
    Object.keys(p).forEach(function (k) { if (p[k].n) { p[k].count = p[k].n + (p[k].n > 1 ? " notes" : " note"); p[k].say = p[k].count; } });
    return p;
  }

  /* ---------- the side panel ---------- */
  function noteHTML(n, open) {
    var when = n.created_at ? dlong(n.created_at.slice(0, 10)) : "";
    var span = n.since ? (n.until ? dlong(n.since) + " – " + dlong(n.until) : "since " + dlong(n.since)) : "";
    return '<li class="bp-note' + (open ? " open" : "") + '" data-id="' + esc(n.id) + '"><div class="bp-nh"><b>' + esc(n.title) + "</b>" + (n.highlight ? '<span class="bp-hl" title="Highlighted">✦</span>' : "") + "</div>" +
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
      var TONE_WORD = { pain: "Pain", watch: "Watch or recovering", cleared: "Cleared" };
      var row = function (n) { var r = n.region ? R.byId[n.region] : null, t = noteTone(n), k = t === "watch" && n.state === "recovering" ? "recovering" : SHAPE[t]; return '<li><button type="button" class="bp-jump" data-bp="jump" data-region="' + esc(n.region || "") + '" data-part="' + esc(n.part || "") + '" data-note="' + esc(n.id) + '">' + window.PPUI.status(k, k === "recovering" ? "Recovering" : TONE_WORD[t]) + '<b>' + esc(n.title) + "</b><span>" + esc(n.part_name || (r ? r.en : n.region)) + "</span></button></li>"; };
      return (S.ctx.sample && notes.length ? '<p class="hx-ex" role="note"><b>Examples</b> · invented to show the layout, not your notes</p>' : "") + '<div class="hx-nh"><h2 class="pp-sr">Body notes</h2><span class="hx-nc">' + (notes.length ? notes.filter(function (n) { return n.state !== "cleared"; }).length + " active" : "") + '</span><button type="button" class="pp-btn sm br" data-bp="addhint">Add a note</button></div>' +
        (S.loading ? '<p class="muted">Loading notes…</p>' : !notes.length ? '<p class="muted">No notes yet. Click a part of the body to add one, or tell Claude.</p>' :
        (active.length ? '<ul class="bp-list">' + active.map(row).join("") + "</ul>" : '<p class="muted">Nothing active.</p>') +
        (cleared.length ? '<details class="bp-cleared"><summary>Cleared (' + cleared.length + ")</summary><ul class=\"bp-list\">" + cleared.map(row).join("") + "</ul></details>" : "")) +
        (S.msg ? '<p class="bp-msg' + (S.msgBad ? " pp-bad" : "") + '" role="status">' + esc(S.msg) + "</p>" : "");
    }
    var r = R.byId[S.sel], h = '<div class="bp-ph"><h2>' + esc(r.en) + '</h2><button type="button" class="ghost" data-bp="close" aria-label="Back to all notes">All notes</button></div>';
    var surf = (R.SURFACE || []).indexOf(r.part) >= 0;   // V2.9.2: a surface region (skin-level notes) has no training block
    if (r.layer === "muscle" && !surf) h += muscleBlock(r.part, md);
    var mine = notes.filter(function (n) { return n.region === S.sel; }).sort(function (a, b) { return (a.state === "cleared") - (b.state === "cleared") || (b.created_at || "").localeCompare(a.created_at || ""); });
    h += mine.length ? "<h3>Notes</h3><ul class=\"bp-notes\">" + mine.map(function (n) { return noteHTML(n); }).join("") + "</ul>" : r.layer === "muscle" && !surf ? "" : '<p class="muted">No notes here yet.</p>';
    h += S.adding ? addForm(S.sel) : '<button type="button" class="primary bp-addbtn" data-bp="add">Add a note</button>';
    if (S.msg) h += '<p class="bp-msg' + (S.msgBad ? " pp-bad" : "") + '" role="status">' + esc(S.msg) + "</p>";
    return h;
  }

  function muscleBlock(g, md) {
    var s = md.sets[g] || 0, st = md.strength[g], rec = (md.recent[g] || []).slice(-6).reverse();
    var rc = md.rec && md.rec[g];
    return '<div class="bp-mx"><div><span class="bp-tl">Recovery</span><b>' + (rc ? (rc.state === "today" ? "Worked today" : rc.state === "recovering" ? "Recovering" : "Fresh") : "Fresh") + "</b>" + (rc && rc.state !== "fresh" ? '<span class="muted small">about ' + rc.hours + " h until recovered</span>" : "") + '</div><div><span class="bp-tl">Load, last 7 days</span><b>' + (s ? fixed(s, s % 1 ? 1 : 0) + " sets" : "No sets") + "</b></div>" +
      '<div><span class="bp-tl">Strength</span><b>' + (st && st.e1rm ? fixed(st.e1rm, 1) + " kg " + (st.trend === "up" ? "↑" : st.trend === "down" ? "↓" : st.trend === "flat" ? "→" : "") : "—") + "</b>" + (st ? '<span class="muted small">' + esc(st.exercise) + ", estimated 1RM" + (st.old ? ", not trained in 30 days" : "") + "</span>" : "") + "</div></div>" +
      '<p class="muted small">Primary muscle counts every set, a secondary muscle half.</p>' +
      (rec.length ? "<h3>Recent sets</h3><ul class=\"bp-sets\">" + rec.map(function (x) {
        return "<li><b>" + esc(x.name) + "</b>" + (x.primary ? "" : ' <span class="muted small">(secondary)</span>') + '<span class="muted small"> · ' + H.dstr(x.date) + "</span><div>" +
          x.work.map(function (w) { var kg = num(w.weight_kg), reps = num(w.reps); return "<span>" + (kg != null ? fixed(kg, kg % 1 ? 1 : 0) + " kg" : "") + (reps != null ? (kg != null ? " × " : "") + reps : num(w.duration_seconds) != null ? Math.round(num(w.duration_seconds) / 60) + " min" : "") + "</span>"; }).join("") + "</div></li>";
      }).join("") + "</ul>" : '<p class="muted">No sets for this muscle in the last 30 days.</p>');
  }
  function markHTML(m) {
    var it = itemOf(m), body = "";
    if (it && m.item_kind === "appointment") body = "<p>" + dlong(it.date) + " · " + esc(({ appointment: "Appointment", checkup: "Check-up", test: "Test", vaccination: "Vaccination" })[it.kind] || it.kind) + " · " + esc(it.status) + (it.practice ? " · " + esc(it.practice) : "") + "</p>" + (it.note ? '<p class="bp-nt">' + esc(it.note) + "</p>" : "");
    else if (it && m.item_kind === "document") body = (it.summary ? '<p class="bp-nt">' + esc(it.summary) + "</p>" : "") + '<p class="muted small">In Knowledge' + ((it.tags || []).length ? " · " + esc(it.tags.join(", ")) : "") + "</p>";
    else if (it && m.item_kind === "period") body = "<p>" + dlong(it.start_date) + (it.end_date ? " – " + dlong(it.end_date) : ", ongoing") + "</p>" + (it.note ? '<p class="bp-nt">' + esc(it.note) + "</p>" : "");
    else body = '<p class="muted">This item is no longer available (archived).</p>';
    return '<li><details class="bp-mk" data-mark="' + esc(m.id) + '"' + (S.openItem === m.id ? " open" : "") + '><summary><b>' + esc(it ? it.label : ITEM_KINDS[m.item_kind]) + '</b> <span class="pill k-med">' + ITEM_KINDS[m.item_kind] + "</span></summary>" + body +
      '<div class="bp-acts"><button type="button" class="ghost" data-bp="unmark" data-mark="' + esc(m.id) + '">Remove the mark</button></div></details></li>';
  }
  function addForm3d(p) {
    var def = p.layer === "organs" ? "condition" : "pain";
    return '<form class="bp-add" data-bp-form="note3d"><h3>' + (S.point3d ? "Add a note at this point" : "Add a note on this part") + "</h3>" +
      '<label>Title<input name="title" required maxlength="120" placeholder="What is it?"></label>' +
      '<div class="bp-row"><label>Kind<select name="kind">' + Object.keys(KINDS).map(function (k) { return '<option value="' + k + '"' + (k === def ? " selected" : "") + ">" + KINDS[k] + "</option>"; }).join("") + "</select></label>" +
      '<label>State<select name="state">' + Object.keys(STATES).map(function (k) { return '<option value="' + k + '">' + STATES[k] + "</option>"; }).join("") + "</select></label>" +
      '<label>Since<input type="date" name="since"></label></div>' +
      '<label>Note<textarea name="note" rows="2" maxlength="2000"></textarea></label>' +
      '<label class="bp-check"><input type="checkbox" name="highlight"> Highlight the whole part</label>' +
      '<div class="bp-row end"><button type="button" class="ghost" data-bp="cancel">Cancel</button><button type="submit" class="primary">Save note</button></div><p class="bp-msg" role="status"></p></form>';
  }
  function markForm(p) {
    var ex = S.extra || {}, items = ex.items || {}, taken = {};
    (ex.marks || []).forEach(function (m) { if (m.part === p.node) taken[m.item_kind + ":" + m.item_id] = 1; });
    var opts = function (kind, label, rows, text) { rows = rows.filter(function (x) { return !taken[kind + ":" + x.id]; }); return rows.length ? '<optgroup label="' + label + '">' + rows.map(function (x) { return '<option value="' + kind + ":" + esc(x.id) + '">' + esc(text(x)) + "</option>"; }).join("") + "</optgroup>" : ""; };
    var vals = function (o) { return Object.keys(o || {}).map(function (k) { return o[k]; }); };
    var html = opts("appointment", "Appointments", vals(items.appointment), function (x) { return dlong(x.date) + " · " + x.title; }) +
      opts("document", "Knowledge files about health", vals(items.document), function (x) { return x.title; }) +
      opts("period", "Sick and injured periods", vals(items.period), function (x) { return (({ sick: "Sick", injured: "Injured", "break": "Break" })[x.status] || x.status) + " from " + dlong(x.start_date); });
    if (!html) return '<div class="bp-add"><p class="muted">No medical items to mark yet. Add an appointment or a sick period on the Medical page, or tag a Knowledge file “health”.</p><div class="bp-row end"><button type="button" class="ghost" data-bp="cancel">Close</button></div></div>';
    return '<form class="bp-add" data-bp-form="mark"><h3>Mark a medical item on this part</h3><label>Item<select name="item" required>' + html + "</select></label>" +
      '<div class="bp-row end"><button type="button" class="ghost" data-bp="cancel">Cancel</button><button type="submit" class="primary">Mark</button></div><p class="bp-msg" role="status"></p></form>';
  }
  function part3dHTML(p, md) {
    var ex = S.extra || {}, notes = ex.notes || [], MP = window.PPMuscleParts, g = p.layer === "muscles" && MP ? MP.groupOf(p.name) : null, reg = regionFor(p);
    var h = '<div class="bp-ph"><h2>' + esc(p.name) + '</h2><button type="button" class="pp-btn sm br" data-bp="close3d" aria-label="Back to all notes">All notes</button></div>' +
      '<p class="muted">' + esc(LAYER3D_NAMES[p.layer] || p.layer) + (g ? " · part of " + esc(H.MUSCLES[g] || g) : "") + "</p>";
    if (g) h += muscleBlock(g, md);
    var mine = notes.filter(function (n) { return n.part ? n.part === p.node : !!reg && n.region === reg; })
      .sort(function (a, b) { return (b.id === S.openNote) - (a.id === S.openNote) || (a.state === "cleared") - (b.state === "cleared") || (b.created_at || "").localeCompare(a.created_at || ""); });
    h += mine.length ? "<h3>Notes</h3><ul class=\"bp-notes\">" + mine.map(function (n) { return noteHTML(n, n.id === S.openNote); }).join("") + "</ul>" : g ? "" : '<p class="muted">No notes here yet.</p>';
    var mm = (ex.marks || []).filter(function (m) { return m.part === p.node; });
    if (mm.length) h += '<h3>Medical</h3><ul class="bp-med">' + mm.map(markHTML).join("") + "</ul>";
    if (S.adding) h += addForm3d(p);
    else if (S.marking) h += markForm(p);
    else h += '<div class="bp-acts3"><button type="button" class="pp-btn primary" data-bp="add3d">' + (S.point3d ? "Add a note at this point" : "Add a note on this part") + '</button><button type="button" class="pp-btn" data-bp="mark3d">Mark a medical item</button></div>' +
      (S.point3d ? "" : '<p class="muted small">Tip: click the exact spot on the body first to pin the note there.</p>');
    if (S.msg) h += '<p class="bp-msg' + (S.msgBad ? " pp-bad" : "") + '" role="status">' + esc(S.msg) + "</p>";
    return h;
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

  /* ---------- V2.9.1: the dashboard on top (stat rows left, the Health score right), status and My actions ---------- */
  function vals(o) { return Object.keys(o || {}).map(function (k) { return o[k]; }); }
  function scoreInputs() {
    var ex = S.extra || {}, c = S.ctx, key = c.sample || !c.userId ? "sample" : c.userId, sub = window.PPHealthSub && window.PPHealthSub.state, se = sub && sub.ex && sub.exFor === key ? sub.ex : null;
    return { notes: ex.notes || [], appts: vals(ex.items && ex.items.appointment), actions: ex.actions || [], meals: se ? se.meals : null, items: se ? se.items : null, settings: se ? se.settings : null };
  }
  function dashHTML() {
    var P = window.PPHStrip; if (!P || !P.dash) return "";
    S.sc = P.score(S.ctx, scoreInputs());
    var w = P.series(S.ctx, "weight"), wt = w && w.now != null ? (Math.round(w.now * 10) / 10) + " kg" : "—";
    /* V2.9.3: the Health score through the shared score bar (shared/scorebar.js, PPScores); the old column stays inside
       as the fallback until the engine answers. Parts in the order Rest, Training, Food, Medical; a part opens its page. */
    return '<div class="hx-statcol">' + P.dash(S.ctx, S.sc) + "</div>" + '<pp-scorebar pillar="health" layout="column" part-attr="data-tab">' + P.scoreCol(S.ctx, S.sc, wt) + "</pp-scorebar>";
  }
  function refreshDash() {
    var h = S.host, d = h && h.querySelector(".hx-dash"); if (!d) return;
    d.innerHTML = dashHTML(); reopenChart();
    var st = h.querySelector(".hx-status"); if (st) st.outerHTML = statusHTML();
    var ac = h.querySelector(".hx-actsframe"); if (ac) ac.outerHTML = actionsHTML();
  }
  function reopenChart() {
    var box = S.host && S.host.querySelector("#hxChart"); if (!box) return;
    if (!S.chartKey || !window.PPHStrip) { box.hidden = true; box.innerHTML = ""; return; }
    window.PPH.charts.length = 0; box.innerHTML = window.PPHStrip.chart(S.ctx, S.chartKey); box.hidden = false;
    var b = S.host.querySelector('[data-chart="' + S.chartKey + '"]'); if (b) { b.setAttribute("aria-expanded", "true"); b.classList.add("on"); }
    if (window.PPH.wireCharts) window.PPH.wireCharts();
  }
  var SW = { healthy: ["Healthy", "good"], pain: ["Pain", "watch"], sick: ["Sick", "pain"] };
  function statusHTML() {
    var sc = S.sc || {}, k = sc.status || "healthy", w = SW[k] || SW.healthy, U = window.PPUI, cur = S.ctx.M.current;
    var why = k === "sick" ? "a sick period is open" + (cur && cur.from ? " since " + H.dstr(cur.from) : "") : k === "pain" ? (cur && cur.status === "injured" ? "an injury period is open" : "a pain or injury note is open") : (sc.open ? sc.open + (sc.open === 1 ? " note open, none of it pain" : " notes open, none of them pain") : "nothing open");
    return '<div class="hx-status s-' + k + '" role="status"><span class="hx-stw">' + (U ? U.status(w[1] === "good" ? "cleared" : w[1]) : "") + "<b>" + w[0] + '</b></span><span class="hx-sty">' + esc(why) + '</span><span class="hx-sth">Tell Claude “I’m sick today” or “I’m healthy again”.</span></div>';
  }
  /* My actions for health: tasks with pillar health or category Health (check-up reminders too) and planned
     appointments, each tickable in place; ticked ones stay (ticked) until the next load */
  function actList() {
    var ex = S.extra || {}, td = iso(S.ctx.now || new Date()), out = [];
    (ex.actions || []).forEach(function (a) { out.push({ kind: "action", id: a.id, title: a.title, date: a.date ? String(a.date).slice(0, 10) : null, done: !!a.done, what: /check-?up/i.test(a.title || "") ? "Check-up" : "To-do" }); });
    vals(ex.items && ex.items.appointment).forEach(function (a) { if (a.status === "cancelled") return; if (a.status === "done" && !S.ticked[a.id]) return; out.push({ kind: "appt", id: a.id, title: a.title, date: String(a.date).slice(0, 10), done: a.status === "done", what: ({ appointment: "Appointment", checkup: "Check-up", test: "Test", vaccination: "Vaccination" })[a.kind] || "Appointment" }); });
    (ex.notes || []).forEach(function (n) { if (n.next_checkup && n.state !== "cleared") out.push({ kind: "note", id: n.id, title: "Check-up: " + n.title, date: String(n.next_checkup).slice(0, 10), done: false, what: "Check-up" }); });
    return out.map(function (x) { x.overdue = !x.done && x.date && x.date < td; x.due = !x.done && x.date && x.date === td; return x; })
      .sort(function (a, b) { return (a.done - b.done) || ((a.date || "9999") < (b.date || "9999") ? -1 : (a.date || "9999") > (b.date || "9999") ? 1 : String(a.title).localeCompare(String(b.title))); });
  }
  function actionsHTML() {
    var list = actList(), open = list.filter(function (x) { return !x.done; }).length, now = S.ctx.now || new Date();
    var when = function (d) { if (!d) return "no date"; var g = H.dayDiff(pd(d), now); return g === 0 ? "today" : g === 1 ? "tomorrow" : g === -1 ? "yesterday" : g < 0 ? -g + " days ago" : g < 7 ? pd(d).toLocaleDateString("en-GB", { weekday: "short" }) : dlong(d); };
    return '<section class="pp-frame hx-actsframe" aria-label="My actions"><span class="pp-frame-l">My actions · ' + open + " open</span>" +
      (list.length ? '<ul class="hx-acts">' + list.map(function (x) {
        return '<li class="hx-act' + (x.done ? " done" : "") + (x.overdue ? " over" : "") + '"><button type="button" class="hx-tick" data-bp="tick" data-kind="' + x.kind + '" data-id="' + esc(x.id) + '" aria-pressed="' + x.done + '" aria-label="' + (x.done ? "Untick " : "Tick off ") + esc(x.title) + '"' + (x.kind === "note" ? ' title="Done: set the next check-up on the Medical page"' : "") + '></button>' +
          '<span class="hx-at"><b>' + esc(x.title) + '</b><small>' + esc(x.what) + " · " + esc(when(x.date)) + (x.overdue ? " · overdue" : "") + "</small></span></li>";
      }).join("") + "</ul>" : '<p class="muted small">No health actions. Appointments, prescriptions and check-ups show here.</p>') +
      '<form class="hx-actadd" data-bp-form="action"><label class="pp-sr" for="hxAct">New health action</label><input id="hxAct" name="t" maxlength="200" placeholder="Add a health to-do"><input name="d" type="date" aria-label="Date (optional)"><button class="pp-btn br sm" type="submit">Add</button></form>' +
      (S.actMsg ? '<p class="bp-msg" role="status">' + esc(S.actMsg) + "</p>" : "") + "</section>";
  }
  function repaintActions() { var ac = S.host && S.host.querySelector(".hx-actsframe"); if (ac) ac.outerHTML = actionsHTML(); var st = S.host && S.host.querySelector(".hx-status"); var d = S.host && S.host.querySelector(".hx-dash"); if (d) { d.innerHTML = dashHTML(); reopenChart(); } if (st) st.outerHTML = statusHTML(); }

  /* ---------- page ---------- */
  /* ---------- the four door cards: Rest, Training, Food, Medical ---------- */
  function doorsHTML() {
    var c = S.ctx, M = c.M, U = window.PPUI, now = c.now || new Date(), sums = S.sums || {};
    var train = M.paused ? "Paused while " + (M.current && M.current.status === "break" ? "on a break" : "you're " + (M.current ? M.current.status : "away")) : (M.weekDone || 0) + " of " + (M.cfg ? M.cfg.perWeek : 3) + " sessions this week";
    var sl = null; for (var i = (M.days || []).length - 1; i >= 0 && !sl; i--) { var r = M.days[i].r; if (r && num(r.sleep_score) != null) sl = { v: num(r.sleep_score), d: M.days[i].d }; }
    var rest = sl ? "Sleep " + Math.round(sl.v) + " · " + (H.dayDiff(now, sl.d) === 0 ? "last night" : sl.d.toLocaleDateString("en-GB", { day: "numeric", month: "short" })) : "No sleep data yet";
    // number first (Dec): the key figure is the largest thing on each card, the icon small beside it
    var trainFig = M.paused ? "Paused" : (M.weekDone || 0) + " of " + (M.cfg ? M.cfg.perWeek : 3), trainSub = M.paused ? train.replace(/^Paused /, "") : "sessions this week";
    var restFig = sl ? "Sleep " + Math.round(sl.v) : "No sleep data", restSub = sl ? (H.dayDiff(now, sl.d) === 0 ? "last night" : "night of " + sl.d.toLocaleDateString("en-GB", { day: "numeric", month: "short" })) : "it arrives with the next watch sync";
    var wait = window.PPHealthSub ? "…" : "";
    var d = [["rest", "01", "Rest", "rest", restFig, restSub], ["training", "02", "Training", "training", trainFig, trainSub],   /* V2.9.3: Rest, Training, Food, Medical everywhere */ ["food", "03", "Food", "food", sums.foodFig || wait, sums.foodSub || ""], ["medical", "04", "Medical", "medical", sums.medFig || wait, sums.medSub || ""]];
    return '<nav class="pp-frame hx-doorsframe" aria-label="Health pages"><span class="pp-frame-l" aria-hidden="true">Areas</span><div class="pp-doors hx-doors">' + d.map(function (x) { return U.door({ num: x[1], name: x[2], icon: x[3], figure: x[4], summary: x[5], attrs: ' data-tab="' + x[0] + '" data-door="' + x[0] + '" aria-label="' + x[2] + ": " + esc(x[4] + (x[5] ? ", " + x[5] : "")) + '"' }); }).join("") + "</div></nav>";
  }
  function fillDoors() {
    var h = S.host; if (!h || !S.sums) return;
    [["food", S.sums.foodSub, S.sums.foodFig], ["medical", S.sums.medSub, S.sums.medFig]].forEach(function (x) { var b = h.querySelector('[data-door="' + x[0] + '"]'); if (!b) return; var s = b.querySelector(".pp-door-s"); if (s) s.textContent = x[1] || ""; var fg = b.querySelector(".pp-door-fig"); if (fg && x[2]) { fg.firstChild.nodeValue = x[2]; var s2 = fg.querySelector(".pp-door-sub2"); if (s2) s2.textContent = x[1] || ""; } b.setAttribute("aria-label", b.querySelector(".pp-door-h span").textContent + ": " + (x[2] ? x[2] + ", " : "") + (x[1] || "")); });
  }
  function footHTML() {
    var miss = S.extra && S.extra.missing.length ? " Some body tables are not set up yet (" + esc(S.extra.missing.join(", ")) + "); the page shows what it can." : "";
    return '<footer class="hx-foot"><span>Wellness signals from your watch and training log, not medical advice.' + miss + "</span><span>Body: Z-Anatomy, after BodyParts3D, CC BY-SA 4.0.</span></footer>";
  }
  function paintMeasurements() {
    S.host.innerHTML = '<section class="bp-meas hx-meas" aria-label="Measurements">' + chartHTML() + "</section>";
    wireChart(S.host);
  }
  function paint(keepFocus) {
    var c = S.ctx, host = S.host, md = muscleData();
    var focusSel = null, ae = host.getRootNode().activeElement;
    if (keepFocus && ae && host.contains(ae)) focusSel = ae.dataset.bp ? '[data-bp="' + ae.dataset.bp + '"]' + (ae.dataset.v ? '[data-v="' + ae.dataset.v + '"]' : "") : null;
    if (S.view === "measurements") { paintMeasurements(); if (focusSel) { var fm = host.querySelector(focusSel); if (fm) fm.focus({ preventScroll: true }); } return; }
    host.innerHTML = '<section class="hx-dash" aria-label="Health at a glance">' + dashHTML() + "</section>" +
      '<section class="hx-main" aria-label="Body"><div class="hx-figcol' + (use3d() ? " is3d" : " is2d") + '"><div class="bp-ctrl"' + (use3d() ? ' hidden' : '') + '><div class="seg" role="group" aria-label="Layer">' + R.LAYERS.map(function (l) { return '<button type="button" data-bp="layer" data-v="' + l + '" aria-pressed="' + (S.layer === l) + '">' + LAYER_NAMES[l] + "</button>"; }).join("") + "</div>" +
      (S.layer === "muscle" ? '<div class="seg small" role="group" aria-label="Muscle view"><button type="button" data-bp="mode" data-v="recovery" aria-pressed="' + (S.mode === "recovery") + '">Recovery</button><button type="button" data-bp="mode" data-v="load" aria-pressed="' + (S.mode === "load") + '">Load</button><button type="button" data-bp="mode" data-v="strength" aria-pressed="' + (S.mode === "strength") + '">Strength</button></div>' : "") +
      '</div><div id="bpFig" class="hx-fig"></div>' + (use3d() ? "" : '<div class="bp-legendrow pp-legend">' + legend() + "</div>") + '</div><aside class="hx-side"><div class="pp-frame hx-notesframe"><span class="pp-frame-l">' + panelLabel() + '</span>' + statusHTML() + '<div class="bp-panel hx-panel" aria-live="polite">' + panelHTML(md) + '</div></div>' + actionsHTML() + "</aside></section>" + footHTML();
    reopenChart();
    if (use3d()) { mount3d(host.querySelector("#bpFig")); if (focusSel) { var el3 = host.querySelector(focusSel); if (el3) el3.focus({ preventScroll: true }); } return; }
    S.fig = F.render(host.querySelector("#bpFig"), { layer: S.layer, lang: "en", paint: paintMap(md), onSelect: function (id) { S.sel = id; S.adding = false; S.msg = ""; paint(); var p = host.querySelector(".bp-panel h2"); if (p) { p.setAttribute("tabindex", "-1"); if (window.innerWidth < 760) p.scrollIntoView({ behavior: "smooth", block: "start" }); } } });
    if (focusSel) { var el = host.querySelector(focusSel); if (el) el.focus({ preventScroll: true }); }
  }
  function mount3d(slot) {
    if (!slot) return;
    if (!S.v3d) S.v3d = window.PPBody3D.mount(slot, { base: anatomyBase(), theme: themeOf(),
      onSelect: function (p, point) { S.part3d = p; S.point3d = p ? point : null; S.sel = null; S.adding = false; S.marking = false; S.openNote = null; S.openItem = null; S.msg = ""; var pn = repaintPanel(); if (pn) { var h2 = pn.querySelector("h2"); if (h2 && p) { h2.setAttribute("tabindex", "-1"); if (window.innerWidth < 760) h2.scrollIntoView({ behavior: "smooth", block: "start" }); } } },
      onMarker: function (m) { S.v3d.goToNode(m.node).then(function () { if (m.kind === "note") S.openNote = m.id; else S.openItem = m.id; var pn = repaintPanel(); var el = pn && pn.querySelector(m.kind === "note" ? ".bp-note.open" : '.bp-mk[open]'); if (el) el.scrollIntoView({ behavior: "smooth", block: "nearest" }); }); },
      onParts: function () { refresh3d(); } });
    else { slot.appendChild(S.v3d.el); S.v3d.setTheme(themeOf()); }
    refresh3d();
  }
  function legend() { var l = legend2d(); return use3d() ? l : l + back3dBtn(); }
  function back3dBtn() { return !S.use2d || !window.PPBody3D || !window.PPBody3D.supported() || !anatomyBase() ? "" : '<span><button type="button" class="pp-link" data-bp="fig3d">Show the 3D body</button></span>'; }
  /* the one legend line inside the bottom of the 3D canvas (the credit sits next to it) */
  function recLegend() { return '<span class="hx-rec">' + REC_STEPS.map(function (x) { return '<span><i class="hx-rsw r' + x[1] + '" aria-hidden="true"></i>' + x[0] + "</span>"; }).join("") + '<span class="pp-sr">muscles by the time since they were last trained: about 48 to 72 hours, longer after more sets</span></span>'; }
  function loadLegend() { return '<span class="hx-load"><span class="hx-grad" aria-hidden="true"></span><span class="hx-steps">' + LOAD_STEPS.map(function (x) { return "<span><b>" + x[0] + "</b> " + x[1] + "</span>"; }).join('<i aria-hidden="true">·</i>') + '</span><span class="pp-sr">working sets per muscle in the last 7 days</span></span>'; }
  function legend3d() {
    var U = window.PPUI;
    return '<span class="seg small hx-mseg" role="group" aria-label="Muscle colours">' + [["recovery", "Recovery"], ["load", "Load"], ["off", "Off"]].map(function (x) { return '<button type="button" data-bp="paint3d" data-v="' + x[0] + '" aria-pressed="' + (S.paint3d === x[0]) + '">' + x[1] + "</button>"; }).join("") + "</span>" +
      (S.paint3d === "recovery" ? recLegend() : S.paint3d === "load" ? loadLegend() : "") +
      "<span>" + U.status("pain") + "Pain</span><span>" + U.status("watch") + "Watch</span><span>" + U.status("recovering") + "Recovering</span><span>" + U.status("medical") + "Medical</span>" +
      '<span><button type="button" class="pp-link" data-bp="fig2d">Show the 2D figure</button></span>';
  }
  function legend2d() {
    var U = window.PPUI;
    if (use3d()) return legend3d();
    if (S.layer === "muscle" && S.mode === "recovery") return recLegend();
    if (S.layer === "muscle" && S.mode === "load") return loadLegend();
    if (S.layer === "muscle") return '<span><i class="sw good"></i>Stronger than the month before</span><span><i class="sw watch"></i>Weaker</span><span>Estimated 1RM of the main exercise</span>';
    return "<span>" + U.status("watch") + "Watch or recovering</span><span>" + U.status("pain") + "Pain or injury</span><span>" + U.status("cleared") + 'Cleared</span><span><i class="sw glow"></i>Highlighted</span>';
  }

  /* ---------- actions ---------- */
  function noteById(id) { return (S.extra.notes || []).filter(function (n) { return n.id === id; })[0]; }
  function write(q, okMsg) {
    S.msgBad = false;
    var s = db(); if (!s) { S.msg = "This is sample data, so nothing was saved."; paint(); return; }
    q(s).then(function (r) {
      if (r && r.error) { S.msg = "Couldn’t save: " + r.error.message; S.msgBad = true; paint(); return; }
      S.msg = okMsg || ""; fetchExtra(function () { paint(true); });
    });
  }
  /* tick a health action in place: tasks get done (done_at), appointments status done; unticking puts them back */
  function tick(kind, id, on) {
    var ex = S.extra || {}, now = new Date().toISOString();
    if (kind === "note") { S.actMsg = "Set the next check-up on the Medical page; it moves this one on."; return repaintActions(); }
    var a = kind === "action" ? (ex.actions || []).filter(function (x) { return x.id === id; })[0] : (ex.items && ex.items.appointment || {})[id];
    if (!a) return;
    var before = kind === "action" ? { done: a.done, done_at: a.done_at } : { status: a.status };
    if (kind === "action") { a.done = on; a.done_at = on ? now : null; } else a.status = on ? "done" : "planned";
    S.ticked[id] = true; S.actMsg = ""; repaintActions();
    var f = S.host.querySelector('[data-bp="tick"][data-id="' + id.replace(/"/g, '\\"') + '"]'); if (f) f.focus({ preventScroll: true });
    var s = db(); if (!s) { S.actMsg = "This is sample data, so nothing was saved."; return repaintActions(); }
    var q = kind === "action" ? s.from("actions").update({ done: on, done_at: on ? now : null }).eq("id", id) : s.from("health_appointments").update({ status: on ? "done" : "planned", updated_at: now }).eq("id", id);
    q.then(function (r) { if (r && r.error) { Object.assign(a, before); S.actMsg = "Couldn’t save: " + r.error.message; repaintActions(); } });
  }
  function onClick(e) {
    var ch = e.target.closest && e.target.closest("[data-chart]");
    if (ch && S.host.contains(ch)) { var k = ch.dataset.chart; S.chartKey = S.chartKey === k ? null : k; S.host.querySelectorAll("[data-chart]").forEach(function (b) { b.setAttribute("aria-expanded", "false"); b.classList.remove("on"); }); reopenChart(); var bx = S.host.querySelector("#hxChart"); if (S.chartKey && bx && bx.getBoundingClientRect().bottom > window.innerHeight) bx.scrollIntoView({ behavior: "smooth", block: "nearest" }); return; }
    var t = e.target.closest && e.target.closest("[data-bp]"); if (!t || !S.host.contains(t)) return;
    var a = t.dataset.bp, li = t.closest(".bp-note"), n = li ? noteById(li.dataset.id) : null, now = new Date().toISOString();
    if (a === "chartclose") { var was = S.chartKey; S.chartKey = null; reopenChart(); S.host.querySelectorAll("[data-chart]").forEach(function (b) { b.setAttribute("aria-expanded", "false"); b.classList.remove("on"); }); var back = was && S.host.querySelector('[data-chart="' + was + '"]'); if (back) back.focus({ preventScroll: true }); return; }
    if (a === "notesfocus") { var nf = S.host.querySelector(".hx-notesframe"); if (nf) { nf.scrollIntoView({ behavior: "smooth", block: "start" }); var first = nf.querySelector(".bp-jump") || nf.querySelector("button"); if (first) first.focus({ preventScroll: true }); } return; }
    if (a === "tick") return tick(t.dataset.kind, t.dataset.id, t.getAttribute("aria-pressed") !== "true");
    if (a === "layer") { S.layer = t.dataset.v; if (S.sel && R.byId[S.sel].layer !== S.layer && R.byId[S.sel].layer !== "any") S.sel = null; S.adding = false; return paint(true); }
    if (a === "mode") { S.mode = t.dataset.v; return paint(true); }
    if (a === "metric") { S.metric = t.dataset.v; return paint(true); }
    if (a === "range") { S.range = +t.dataset.v; return paint(true); }
    if (a === "close") { S.sel = null; S.adding = false; S.msg = ""; return paint(); }
    if (a === "close3d") { S.part3d = null; S.point3d = null; S.adding = false; S.marking = false; if (S.v3d) S.v3d.select(null); return paint(true); }
    if (a === "paint3d") { S.paint3d = t.dataset.v; refresh3d(); var cb = S.host.querySelector('[data-bp="paint3d"][data-v="' + S.paint3d + '"]'); if (cb) cb.focus(); return; }
    if (a === "addhint") { S.msg = use3d() ? "Click the spot on the body where the note belongs, then choose “Add a note at this point”." : "Tap the part of the body where the note belongs, then choose “Add a note”."; repaintPanel(); var m = S.host.querySelector(".hx-panel .bp-msg"); if (m) m.setAttribute("tabindex", "-1"); return; }
    if (a === "add3d") { S.adding = true; S.marking = false; S.msg = ""; var pn = repaintPanel(); var ti = pn && pn.querySelector('.bp-add input[name="title"]'); if (ti) ti.focus(); return; }
    if (a === "mark3d") { S.marking = true; S.adding = false; S.msg = ""; var pn2 = repaintPanel(); var se = pn2 && pn2.querySelector('.bp-add select'); if (se) se.focus(); return; }
    if (a === "unmark") { var mid = t.dataset.mark; return write(function (s) { return s.from("body_marks").update({ archived_at: now }).eq("id", mid); }, "Mark removed. It is kept, just no longer shown."); }
    if (a === "fig2d" || a === "fig3d") { S.use2d = a === "fig2d"; try { localStorage.setItem("pp_body_2d", S.use2d ? "1" : "0"); } catch (e) {} if (S.use2d && S.v3d) { S.v3d.destroy(); S.v3d = null; S.part3d = null; } return paint(); }
    if (a === "jump" && t.dataset.part && S.v3d) { var nid = t.dataset.note; S.v3d.goToNode(t.dataset.part).then(function () { S.openNote = nid; var pn = repaintPanel(); var el = pn && pn.querySelector(".bp-note.open"); if (el) el.scrollIntoView({ behavior: "smooth", block: "nearest" }); }); return; }
    if (a === "jump" && !t.dataset.region) { S.msg = "This note is on the 3D body. Switch to the 3D body to see it."; return paint(); }
    if (a === "jump") { var rid = t.dataset.region, r = R.byId[rid]; S.sel = rid; if (r && r.layer !== "any") S.layer = r.layer; S.msg = ""; paint(); if (S.fig) S.fig.focus(rid); return; }
    if (a === "add") { S.adding = true; S.msg = ""; paint(); var i = S.host.querySelector('.bp-add input[name="title"]'); if (i) i.focus(); return; }
    if (a === "cancel") { S.adding = false; S.marking = false; if (S.part3d) { repaintPanel(); return; } return paint(); }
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
    if (kind === "note3d" && S.part3d) {
      var p3 = S.part3d, t3 = String(fd.get("title") || "").trim(); if (!t3) return;
      var reg3 = regionFor(p3, S.point3d, true), row3 = { user_id: c.userId, layer: reg3 ? R.byId[reg3].layer : L3TO2[p3.layer], region: reg3, part: p3.node, part_name: p3.name, point: S.point3d || null,
        kind: fd.get("kind"), state: fd.get("state"), title: t3, note: String(fd.get("note") || "").trim() || null, since: fd.get("since") || null, highlight: !!fd.get("highlight"), added_by: "me" };
      S.adding = false; return write(function (s) { return s.from("body_notes").insert(row3); }, "Note saved.");
    }
    if (kind === "mark" && S.part3d) {
      var pm = S.part3d, v = String(fd.get("item") || ""), ik = v.split(":")[0], iid = v.slice(ik.length + 1); if (!ITEM_KINDS[ik] || !iid) return;
      var rowm = { user_id: c.userId, part: pm.node, part_name: pm.name, layer: L3TO2[pm.layer], item_kind: ik, item_id: iid, point: S.point3d || null, added_by: "me" };
      S.marking = false; return write(function (s) { return s.from("body_marks").insert(rowm); }, "Marked.");
    }
    if (kind === "action") {
      var title = String(fd.get("t") || "").trim(), dd = String(fd.get("d") || "") || null; if (!title) return;
      if (!db()) { S.actMsg = "This is sample data, so nothing was saved."; return repaintActions(); }
      var rowA = { user_id: c.userId, title: title, date: dd, kind: "task", category: "Health", pillar: "health", source: "health", priority: "P2", type: "Task", parent_type: "none", parent_id: null, notes_md: "", done: false };
      db().from("actions").insert(rowA).then(function (res) { S.actMsg = res.error ? "Couldn’t save: " + res.error.message : "Added."; fetchExtra(function () { refreshDash(); var i = S.host.querySelector("#hxAct"); if (i) i.focus(); }); });
      return;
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
    S.host = host; S.ctx = ctx; S.view = ctx.view === "measurements" ? "measurements" : "body";
    if (window.PPHStrip) window.PPHStrip.loadWeights(ctx, function () { refreshDash(); });
    if (S.view === "body" && window.PPHealthSub && window.PPHealthSub.summaries) window.PPHealthSub.summaries(ctx, function (s) { S.sums = s; refreshDash(); });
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
