/* Health sub-pages (Planner V2): Training, Rest, Food and Medical. Training and Rest put their new parts above
   sections reused from the earlier Health page (workout calendar and exercises; nights and readiness); Food and
   Medical are drawn here whole. Reads its own extra tables (meals with items, saved meals, appointments,
   document links, health-like Knowledge items, body notes, weights). Writes go to the owner's rows (RLS) and are
   archived, never deleted. Missing values show "—", never 0.

   PPHealthSub.render(tab, host, ctx)   ctx = { M, raw, sb, userId, sample, now, reload } */
(function () {
  var H = window.PPH, R = window.PPBodyRegions;
  var esc = H.esc, iso = H.iso, pd = H.pd, addDays = H.addDays, dayDiff = H.dayDiff;
  var num = function (v) { return v == null || v === "" || isNaN(+v) ? null : +v; };
  var fx = function (v, d) { return v == null || isNaN(v) ? "—" : (+v).toLocaleString("en-GB", { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 }); };
  var dlong = function (s) { return pd(s).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }); };
  var dyear = function (s) { return pd(s).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }); };
  var monday = function (d) { return addDays(d, -((d.getDay() + 6) % 7)); };
  var hmin = function (m) { return m == null ? "—" : Math.floor(m / 60) + " h " + String(Math.round(m % 60)).padStart(2, "0"); };
  var clockM = function (m) { if (m == null) return "—"; m = ((Math.round(m) % 1440) + 1440) % 1440; return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0"); };
  var MEAL_TYPES = ["breakfast", "shake", "lunch", "dinner", "snack"], MEAL_LABEL = { breakfast: "Breakfast", shake: "Shake", lunch: "Lunch", dinner: "Dinner", snack: "Snack" };
  var STATUS_LABEL = { sick: "Sick", injured: "Injured", "break": "Break" };
  var APPT_KIND = { appointment: "Appointment", checkup: "Check-up", test: "Test", vaccination: "Vaccination" };
  var APPT_STATUS = { planned: "Planned", done: "Done", cancelled: "Cancelled", missed: "Missed" };
  var HEALTH_DOC = /(arzt|ärzt|befund|labor|blut|klinik|krankenhaus|praxis|rezept|attest|krank|medical|medic|doctor|health|gesund|röntgen|mrt|überweisung|impf|vaccin|diagnos|therap|physio|zahn|dental|apothek|pharma|kranken|aok|tk |barmer|befund)/i;
  var S = { tab: null, host: null, ctx: null, ex: null, exFor: null, loading: false, day: null, msg: {}, open: {} };

  function db() { var c = S.ctx; return c && !c.sample && c.sb && c.userId ? c.sb : null; }
  function today() { return iso(S.ctx.now || new Date()); }

  /* ---------- extra data ---------- */
  function fetchExtra(done) {
    var c = S.ctx, s = db(), now = c.now || new Date();
    if (!s) { S.ex = sample(now); S.exFor = "sample"; return done(); }
    S.loading = true;
    var since = function (n) { return iso(addDays(now, -n)); }, missing = [];
    var run = function (name, q) { return q.then(function (r) { if (r.error) { missing.push(name); return []; } return r.data || []; }, function () { missing.push(name); return []; }); };
    var t = function (n) { return s.from(n).select("*").eq("user_id", c.userId); };
    Promise.all([
      run("meals", t("meals").is("archived_at", null).gte("date", since(62)).order("date")),
      run("saved_meals", t("saved_meals").is("archived_at", null).order("last_used_at", { ascending: false })),
      run("health_appointments", t("health_appointments").is("archived_at", null).order("date")),
      run("health_doc_links", t("health_doc_links").is("archived_at", null)),
      run("body_notes", t("body_notes").is("archived_at", null).order("created_at")),
      run("measurements", H.allRows(function (a, b) { return s.from("measurements").select("date,measured_at,value,metric").eq("user_id", c.userId).in("metric", ["weight", "waist"]).is("archived_at", null).gte("date", since(100)).order("measured_at").order("id").range(a, b); })),
      run("health_settings", t("health_settings").limit(1)),
      run("knowledge_items", s.from("knowledge_items").select("id,title,type,zone,remote_path,web_url,url,created_at,remote_modified_at").eq("user_id", c.userId).is("archived_at", null).order("remote_modified_at", { ascending: false }).limit(2000)),
      run("health_status", t("health_status").is("archived_at", null).order("start_date", { ascending: false })),
      // V2.9.1: health actions, so the Medical score here is the same as on the main page
      run("actions", s.from("actions").select("id,title,date,done,done_at,category,pillar,source,kind").eq("user_id", c.userId).is("archived_at", null).eq("done", false).or("pillar.eq.health,category.eq.Health,source.eq.health").limit(300)),
    ]).then(function (r) {
      var meals = r[0], ids = meals.map(function (m) { return m.id; }), chunks = [];
      for (var i = 0; i < ids.length; i += 60) chunks.push(ids.slice(i, i + 60));
      return Promise.all(chunks.map(function (ch) { return run("meal_items", s.from("meal_items").select("*").in("meal_id", ch).is("archived_at", null).order("position")); })).then(function (parts) {
        var items = [].concat.apply([], parts);
        S.ex = { meals: meals, items: items, saved: r[1], appts: r[2], links: r[3], notes: r[4], weights: r[5].filter(function (m) { return (m.metric || "weight") === "weight"; }), waist: r[5].filter(function (m) { return m.metric === "waist"; }), settings: r[6][0] || null,
          docs: r[7].filter(function (k) { return HEALTH_DOC.test((k.title || "") + " " + (k.remote_path || "")); }), allDocs: r[7], status: r[8], actions: (r[9] || []).filter(function (a) { return a.kind !== "block"; }), missing: missing.filter(function (m) { return m !== "actions"; }) };
        S.exFor = c.userId; S.loading = false; done();
      });
    });
  }
  function sample(now) {
    var d = function (n) { return iso(addDays(now, -n)); }, meals = [], items = [];
    for (var i = 0; i < 21; i++) ["breakfast", "lunch", "dinner"].forEach(function (mt, j) {
      var id = "sm" + i + j; meals.push({ id: id, date: d(i), time_of_day: ["08:00", "13:00", "19:30"][j], meal_type: mt, description: "Sample " + mt, source: "chat" });
      items.push({ id: id + "a", meal_id: id, name: "Sample food", amount: 200, unit: "g", kcal: 450 + j * 120 + (i % 4) * 30, protein_g: 25 + j * 8, carbs_g: 50, fat_g: 15, confidence: ["high", "medium", "low"][j] });
    });
    return { meals: meals, items: items, saved: [{ id: "ss1", name: "Sample usual breakfast", meal_type: "breakfast", items: [{ name: "Sample oats", amount: 80, unit: "g", kcal: 300, protein_g: 10, carbs_g: 54, fat_g: 6, confidence: "high" }], use_count: 4 }],
      appts: [{ id: "a1", date: d(-10), time_of_day: "09:30", kind: "checkup", title: "Sample yearly check-up", practice: "Sample practice", status: "planned", body_note_id: null, note: null }],
      links: [], notes: [], actions: [], waist: [0, 14, 28, 42].map(function (n, i) { return { date: d(n), measured_at: d(n) + "T07:00:00Z", value: 92 - i * 0.4, metric: "waist" }; }), weights: [0, 7, 14, 21, 28, 35].map(function (n, i) { return { date: d(n), measured_at: d(n) + "T07:00:00Z", value: 82 - i * 0.2 }; }), settings: { calorie_target: 2200, protein_min: 140, sessions_min: 2, sessions_goal: 3, sessions_bonus: 4 },
      docs: [{ id: "k1", title: "Sample lab result.pdf", remote_path: "/Sample/Health" }], allDocs: [], status: [], missing: [] };
  }

  /* ---------- shared bits ---------- */
  function card(title, inner, cls) { return '<section class="hs-card' + (cls ? " " + cls : "") + '"><h2>' + title + "</h2>" + inner + "</section>"; }
  function msg(k) { var t = S.msg[k] || ""; return '<p class="hs-msg' + (/^Couldn|^Could not|failed/i.test(t) ? " pp-bad" : "") + '" role="status">' + esc(t) + "</p>"; }
  function write(fn, key, ok, alsoReload) {
    var s = db(); if (!s) { S.msg[key] = "This is sample data, so nothing was saved."; return paint(); }
    Promise.resolve(fn(s)).then(function (r) {
      var err = [].concat(r || []).filter(function (x) { return x && x.error; })[0];
      if (err) { S.msg[key] = "Couldn’t save: " + err.error.message; return paint(); }
      S.msg[key] = ok || "Saved.";
      fetchExtra(function () { paint(true); if (alsoReload && S.ctx.reload) S.ctx.reload(); });
    });
  }
  function hostW() { return (S.host && S.host.clientWidth) || 900; }
  function settings() { return Object.assign({}, S.ctx.raw.settings || {}, (S.ex && S.ex.settings) || {}); }

  /* ---------- Training ---------- */
  function isCardio(name) {
    var k = String(name || "").toLowerCase().trim(), row = (S.ctx.raw.muscleMap || []).filter(function (r) { return String(r.exercise_key).toLowerCase() === k; })[0];
    if (row && row.kind) return row.kind === "cardio" ? (row.activity_type || "other") : null;
    return /swim/.test(k) ? "swim" : /row/.test(k) && !/upright|seated|bent|cable|barbell|dumbbell/.test(k) ? "row" : /run|treadmill/.test(k) ? "run" : /walk/.test(k) ? "walk" : /bike|cycl|spin/.test(k) ? "bike" : null;
  }
  function trainingWeeks() {
    var M = S.ctx.M, now = S.ctx.now || new Date(), wk0 = monday(now), out = [];
    var periods = (S.ctx.raw.status || []).filter(function (p) { return !p.archived_at; });
    for (var i = 0; i < 26; i++) {
      var start = addDays(wk0, -7 * i), end = addDays(start, 6), s = iso(start), e = iso(end);
      var sessions = (M.sessions || []).filter(function (x) { var k = iso(x.d); return k >= s && k <= e; });
      var strength = sessions.filter(function (x) { return x.ex.some(function (y) { return !isCardio(y.name) && y.work.length; }); });
      var cardio = {}, seen = {}, add = function (c, k) { if (seen[c + k]) return; seen[c + k] = 1; cardio[c] = (cardio[c] || 0) + 1; };   // one per kind per day, so a swim logged in both Hevy and Garmin counts once
      sessions.forEach(function (x) { x.ex.forEach(function (y) { var c = isCardio(y.name); if (c && y.work.length) add(c, iso(x.d)); }); });
      (M.acts || []).forEach(function (a) { var k = iso(a.d); if (k < s || k > e) return; var t = String((a.type || "") + " " + (a.name || "")).toLowerCase(); var c = /swim/.test(t) ? "swim" : /walk|hik/.test(t) ? "walk" : /run/.test(t) ? "run" : /cycl|bike/.test(t) ? "bike" : null; if (c) add(c, k); });
      var paused = periods.some(function (p) { return p.start_date <= e && (!p.end_date || p.end_date >= s); });
      out.push({ start: start, s: s, e: e, n: strength.length, cardio: cardio, paused: paused, current: i === 0 });
    }
    return out;   // newest first
  }
  function streakOf(weeks, min) {
    var n = 0;
    for (var i = 0; i < weeks.length; i++) { var w = weeks[i];
      if (w.n >= min) { n++; continue; }
      if (w.current || w.paused) continue;   // a week still under way, or a sick/injured/break week, does not break it
      break;
    }
    return n;
  }
  function trainingTop() {
    var M = S.ctx.M, st = settings(), min = num(st.sessions_min) || 2, goal = num(st.sessions_goal) || 3, bonus = num(st.sessions_bonus) || 4;
    var weeks = trainingWeeks(), cur = weeks[0], streak = streakOf(weeks, min), best = 0, run = 0;
    weeks.slice().reverse().forEach(function (w) { if (w.n >= min) { run++; best = Math.max(best, run); } else if (!w.current && !w.paused) run = 0; });
    var state = cur.n >= bonus ? ["bonus", "Bonus week"] : cur.n >= goal ? ["goal", "Goal reached"] : cur.n >= min ? ["min", "Minimum reached"] : ["below", (min - cur.n) + " to the minimum"];
    var rot = M.cfg.rotation || [], next = M.next;
    var rotHTML = '<ol class="hs-rot" aria-label="Rotation">' + rot.map(function (r) { var last = M.last && M.last.routine === r; return '<li class="' + (r === next ? "next" : last ? "last" : "") + '"><b>' + esc(r) + "</b><span>" + (r === next ? "next up" : last ? "last done" : "") + "</span></li>"; }).join("") + "</ol>";
    // this week against the range
    var max = Math.max(bonus + 1, cur.n), pct = function (v) { return (Math.min(v, max) / max * 100).toFixed(1) + "%"; };
    var range = '<div class="hs-range" role="img" aria-label="' + cur.n + " sessions this week. Minimum " + min + ", goal " + goal + ", bonus " + bonus + '"><div class="hs-rtrack"><i class="hs-rband" style="left:' + pct(min) + ";width:calc(" + pct(bonus) + " - " + pct(min) + ')"></i><i class="hs-rfill" style="width:' + pct(cur.n) + '"></i>' +
      [[min, "min"], [goal, "goal"], [bonus, "bonus"]].map(function (m) { return '<span class="hs-rtick" style="left:' + pct(m[0]) + '"><b>' + m[0] + "</b>" + m[1] + "</span>"; }).join("") + "</div></div>";
    // sessions per week, last 12 weeks
    var last12 = weeks.slice(0, 12).reverse(), W = Math.max(280, Math.min(720, hostW() - 34)), Hh = 150, L = 24, B = 22, T = 8, bw = (W - L) / 12, ymax = Math.max(bonus + 1, Math.max.apply(0, last12.map(function (w) { return w.n; })));
    var y = function (v) { return T + (1 - v / ymax) * (Hh - T - B); };
    var bars = last12.map(function (w, i) {
      var x = L + i * bw + 4, h = Math.max(w.n ? 3 : 0, (Hh - B) - y(w.n)), lbl = w.start.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
      return (w.n ? '<path class="hs-bar' + (w.current ? " cur" : w.n < min ? " low" : "") + '" d="M' + x.toFixed(1) + "," + (Hh - B) + "V" + (Hh - B - h + 4).toFixed(1) + "q0,-4 4,-4h" + (bw - 16).toFixed(1) + "q4,0 4,4V" + (Hh - B) + 'Z"/>' : "") +
        '<rect class="hs-hit" tabindex="0" role="img" x="' + (L + i * bw) + '" y="0" width="' + bw.toFixed(1) + '" height="' + Hh + '" data-tip="Week of ' + lbl + ": " + w.n + (w.n === 1 ? " session" : " sessions") + (w.current ? " so far" : "") + (w.paused ? " · paused (sick, injured or break)" : "") + '"/>' +
        ((W < 420 ? i % 3 === 2 : i % 2 === 0 || i === 11) ? '<text class="hs-ax" x="' + (L + i * bw + bw / 2).toFixed(1) + '" y="' + (Hh - 6) + '" text-anchor="middle">' + (w.current ? "now" : lbl) + "</text>" : "");
    }).join("");
    var band = '<rect class="hs-band" x="' + L + '" width="' + (W - L) + '" y="' + y(bonus).toFixed(1) + '" height="' + (y(min) - y(bonus)).toFixed(1) + '"/><line class="hs-goal" x1="' + L + '" x2="' + W + '" y1="' + y(goal).toFixed(1) + '" y2="' + y(goal).toFixed(1) + '"/>' +
      [min, goal, bonus].map(function (v) { return '<text class="hs-ax" x="' + (L - 6) + '" y="' + (y(v) + 4).toFixed(1) + '" text-anchor="end">' + v + "</text>"; }).join("");
    var chart = '<div class="hs-chart"><svg viewBox="0 0 ' + W + " " + Hh + '" role="img" aria-label="Strength sessions per week over the last 12 weeks">' + band + bars + '</svg></div><p class="hs-fine">The band is your range (' + min + " to " + bonus + "), the line your goal of " + goal + ". A session is a Hevy workout with at least one strength exercise.</p>";
    // activities
    var acts = { swim: 0, row: 0, walk: 0, run: 0, bike: 0, other: 0 }; weeks.slice(0, 4).forEach(function (w) { Object.keys(w.cardio).forEach(function (k) { acts[k] = (acts[k] || 0) + w.cardio[k]; }); });
    var AN = { swim: "Swims", row: "Rows", walk: "Walks", run: "Runs", bike: "Rides", other: "Other cardio" };
    var actHTML = '<ul class="hs-acts">' + Object.keys(AN).filter(function (k) { return acts[k] || k === "swim" || k === "walk"; }).map(function (k) { return "<li><b>" + acts[k] + "</b><span>" + AN[k] + "</span></li>"; }).join("") + '</ul><p class="hs-fine">Last 4 weeks. Swims and rows come from Hevy, walks from Garmin activities' + ((M.acts || []).length ? "" : " (none synced yet)") + ".</p>";
    return '<div class="hs-grid3">' +
      card("This week", '<div class="hs-big">' + cur.n + '<small> session' + (cur.n === 1 ? "" : "s") + '</small></div><p class="hs-state ' + state[0] + '">' + state[1] + "</p>" + range) +
      card("Weekly streak", '<div class="hs-big">' + streak + '<small> week' + (streak === 1 ? "" : "s") + '</small></div><p class="hs-sub">In a row with at least ' + min + " sessions" + (best > streak ? ". Best in 6 months: " + best : "") + '.</p><p class="hs-fine">Sick, injured and break weeks pause the streak instead of breaking it. This week counts once it reaches ' + min + ".</p>") +
      card("Rotation", rotHTML + '<p class="hs-fine">Full body, one after the other.</p>') + "</div>" +
      card("Sessions per week", chart) + card("Activities", actHTML);
  }

  /* ---------- Rest ---------- */
  function restTop() {
    var M = S.ctx.M, days = M.days || [], T = M.T || {}, st = settings(), tgt = st.bedtime_target ? String(st.bedtime_target).slice(0, 5) : M.cfg.bed;
    var lastRow = (days[days.length - 1] || {}).r || {};
    var stages = [["deep", "Deep", num(lastRow.deep_minutes)], ["rem", "REM", num(lastRow.rem_minutes)], ["light", "Light", num(lastRow.light_minutes)], ["awake", "Awake", num(lastRow.awake_minutes)]];
    var tot = stages.reduce(function (a, s) { return a + (s[2] || 0); }, 0);
    var stageBar = tot ? '<div class="hs-stages" role="img" aria-label="Sleep stages: ' + stages.map(function (s) { return s[1] + " " + hmin(s[2]); }).join(", ") + '">' + stages.map(function (s) { return s[2] ? '<i class="st-' + s[0] + '" style="flex:' + s[2] + '" data-tip="' + s[1] + ": " + hmin(s[2]) + '"></i>' : ""; }).join("") + "</div>" +
      '<ul class="hs-stleg">' + stages.map(function (s) { return '<li><i class="st-' + s[0] + '"></i>' + s[1] + " <b>" + hmin(s[2]) + "</b></li>"; }).join("") + "</ul>" : '<p class="hs-sub">No sleep stages for last night.</p>';
    var mins = num(lastRow.sleep_minutes), bed = lastRow.bed_time, wake = lastRow.wake_time;
    var lastNight = '<div class="hs-big">' + (num(lastRow.sleep_score) == null ? "—" : lastRow.sleep_score) + '<small> score</small></div><p class="hs-sub">' + hmin(mins) + (bed ? " · " + String(bed).slice(0, 5) + " to " + String(wake || "").slice(0, 5) : "") + (lastRow.corrected ? " · corrected" : "") + "</p>" + stageBar;
    var bb = '<div class="hs-big">' + (M.energy == null ? "—" : Math.round(M.energy)) + '<small> now</small></div><p class="hs-sub">' + (num(lastRow.body_battery_charged) != null ? "+" + lastRow.body_battery_charged + " charged overnight" : "No overnight charge reported") + (num(lastRow.body_battery_drained) != null ? " · −" + lastRow.body_battery_drained + " drained" : "") + "</p>";
    var stress = '<div class="hs-big">' + (num(lastRow.stress_avg) == null ? "—" : lastRow.stress_avg) + '<small> average</small></div><p class="hs-sub">' + (num(lastRow.stress_high_minutes) != null ? hmin(num(lastRow.stress_high_minutes)) + " high · " : "") + (num(lastRow.stress_low_minutes) != null ? hmin(num(lastRow.stress_low_minutes)) + " low" : "") + "</p>";
    // weekly averages
    var wk0 = monday(S.ctx.now || new Date()), rows = [];
    var bedMin = function (r) { var t = r.bed_time; if (!t) return null; var m = H.hm(t); return m < 720 ? m + 1440 : m; };   // after midnight counts as late evening
    for (var i = 0; i < 8; i++) {
      var s = iso(addDays(wk0, -7 * i)), e = iso(addDays(wk0, -7 * i + 6)), rs = days.filter(function (x) { return x.r && x.iso >= s && x.iso <= e; }).map(function (x) { return x.r; });
      var av = function (f) { var v = rs.map(f).filter(function (x) { return x != null; }); return v.length ? v.reduce(function (a, b) { return a + b; }, 0) / v.length : null; };
      rows.push({ s: s, n: rs.length, score: av(function (r) { return num(r.sleep_score); }), mins: av(function (r) { return num(r.sleep_minutes); }), bed: av(bedMin), stress: av(function (r) { return num(r.stress_avg); }), bb: av(function (r) { return num(r.body_battery_charged); }) });
    }
    var weekly = '<div class="hs-tablewrap"><table class="hs-table"><thead><tr><th>Week of</th><th>Sleep score</th><th>Sleep</th><th>Bedtime</th><th>Stress</th><th>Charged</th><th>Nights</th></tr></thead><tbody>' +
      rows.map(function (r, i) { return "<tr" + (i === 0 ? ' class="cur"' : "") + "><td>" + (i === 0 ? "This week" : pd(r.s).toLocaleDateString("en-GB", { day: "numeric", month: "short" })) + "</td><td>" + fx(r.score) + "</td><td>" + hmin(r.mins) + "</td><td>" + clockM(r.bed) + "</td><td>" + fx(r.stress) + "</td><td>" + (r.bb == null ? "—" : "+" + fx(r.bb)) + "</td><td>" + r.n + "</td></tr>"; }).join("") + "</tbody></table></div>";
    // regular bedtime
    var t0 = H.hm(tgt), tN = t0 < 720 ? t0 + 1440 : t0, nights = days.slice(-14), onTime = 0, have = 0, vals = [];
    var strip = nights.map(function (x) {
      var b = x.r ? bedMin(x.r) : null, lab = H.wday(x.d) + " " + H.dstr(x.d);
      if (b == null) return '<i class="hs-n none" data-tip="' + lab + ': no bedtime"></i>';
      have++; vals.push(b); var late = b - tN, ok = late <= 30; if (ok) onTime++;
      return '<i class="hs-n ' + (ok ? "ok" : "late") + '" data-tip="' + lab + ": asleep " + clockM(b) + (ok ? " · on time" : " · " + Math.round(late) + " min late") + '"></i>';
    }).join("");
    var sd = vals.length > 2 ? Math.sqrt(vals.reduce(function (a, v) { var m = vals.reduce(function (p, q) { return p + q; }, 0) / vals.length; return a + (v - m) * (v - m); }, 0) / vals.length) : null;
    var bedCard = '<div class="hs-big">' + onTime + '<small> of ' + have + ' nights on time</small></div><p class="hs-sub">Target: asleep by <b>' + esc(tgt) + "</b> (on time = up to 30 min after)" + (sd != null ? " · bedtime varies by about ±" + Math.round(sd) + " min" : "") + '</p><div class="hs-strip" aria-label="Last 14 nights">' + strip + "</div>" +
      '<form class="hs-inline" data-hs-form="bedtime"><label>Target <input type="time" name="t" value="' + esc(tgt) + '" required></label><button class="hs-btn" type="submit">Save target</button></form>' + msg("bedtime");
    // check-in (moved here from the old overview)
    var ci = (S.ctx.raw.checkins || []).filter(function (c) { return c.date === today() && c.source === "me"; })[0];
    var checkin = '<form class="hs-inline" data-hs-form="checkin"><span class="hs-sub">Energy today</span><div class="hs-seg" role="radiogroup" aria-label="Energy from 1 to 5">' + [1, 2, 3, 4, 5].map(function (v) { return '<label><input type="radio" name="energy" value="' + v + '"' + (ci && +ci.energy === v ? " checked" : "") + "><span>" + v + "</span></label>"; }).join("") + '</div><input name="note" maxlength="300" placeholder="A few words (optional)" value="' + esc(ci ? ci.note || "" : "") + '"><button class="hs-btn" type="submit">' + (ci ? "Update" : "Save") + " check-in</button></form>" + msg("checkin") +
      '<p class="hs-fine">Feeds the mood on the Day page. Aches go on the Body page as notes.</p>';
    return '<div class="hs-grid3">' + card("Last night", lastNight) + card("Body Battery", bb) + card("Stress today", stress) + "</div>" +
      '<div class="hs-grid2">' + card("Regular bedtime", bedCard) + card("How you feel", checkin) + "</div>" + card("Weekly averages", weekly);
  }

  /* ---------- Food ---------- */
  function mealsOn(day) {
    var ex = S.ex, byMeal = {};
    ex.items.forEach(function (it) { (byMeal[it.meal_id] = byMeal[it.meal_id] || []).push(it); });
    return ex.meals.filter(function (m) { return String(m.date).slice(0, 10) === day; }).map(function (m) {
      var its = byMeal[m.id] || [], sum = function (k, legacy) { var v = its.map(function (i) { return num(i[k]); }).filter(function (x) { return x != null; }); return v.length ? v.reduce(function (a, b) { return a + b; }, 0) : (legacy != null ? num(legacy) : null); };
      return { m: m, items: its, kcal: sum("kcal", m.calories), p: sum("protein_g", m.protein_g), c: sum("carbs_g"), f: sum("fat_g") };
    }).sort(function (a, b) { return (MEAL_TYPES.indexOf(a.m.meal_type || "snack") - MEAL_TYPES.indexOf(b.m.meal_type || "snack")) || String(a.m.time_of_day || "").localeCompare(String(b.m.time_of_day || "")); });
  }
  function dayTotals(day) { var ms = mealsOn(day), t = { kcal: null, p: null, c: null, f: null, n: ms.length }; ms.forEach(function (x) { ["kcal", "p", "c", "f"].forEach(function (k) { if (x[k] != null) t[k] = (t[k] || 0) + x[k]; }); }); return t; }
  function meter(label, v, target, unit) {
    var pct = target ? Math.min(100, (v || 0) / target * 100) : 0, over = target && v > target * 1.1;
    return '<div class="hs-meter"><div class="hs-mh"><span>' + label + "</span><b>" + fx(v) + (unit ? " " + unit : "") + "</b>" + (target ? "<small> of " + fx(target) + "</small>" : "<small> no target set</small>") + "</div>" + (target ? '<div class="hs-mtrack" role="img" aria-label="' + label + " " + fx(v) + " of " + fx(target) + '"><i class="' + (over ? "over" : "") + '" style="width:' + pct.toFixed(1) + '%"></i></div>' : "") + "</div>";
  }
  function foodPage() {
    var st = settings(), day = S.day || today(), t = dayTotals(day), kT = num(st.calorie_target), pT = num(st.protein_min);
    var nav = '<div class="hs-daynav"><button class="hs-btn ghost" data-hs="day" data-d="-1" aria-label="Previous day">←</button><b>' + (day === today() ? "Today" : dlong(day)) + '</b><button class="hs-btn ghost" data-hs="day" data-d="1" aria-label="Next day"' + (day >= today() ? " disabled" : "") + ">→</button></div>";
    var totals = nav + '<div class="hs-meters">' + meter("Calories", t.kcal, kT, "kcal") + meter("Protein", t.p, pT, "g") + '<div class="hs-macros"><span>Carbs <b>' + fx(t.c) + " g</b></span><span>Fat <b>" + fx(t.f) + " g</b></span><span>" + t.n + (t.n === 1 ? " meal" : " meals") + "</span></div></div>" +
      (S.open.targets ? '<form class="hs-inline" data-hs-form="targets"><label>Calories <input type="number" name="kcal" min="800" max="6000" value="' + (kT || "") + '"></label><label>Protein (g) <input type="number" name="p" min="20" max="400" value="' + (pT || "") + '"></label><button class="hs-btn" type="submit">Save targets</button><button class="hs-btn ghost" type="button" data-hs="targets">Cancel</button></form>' : '<button class="hs-link" data-hs="targets">Change targets</button>') + msg("targets");
    var ms = mealsOn(day);
    var CONF = { high: ["", "sure"], medium: ["≈", "estimate"], low: ["≈?", "rough guess"] };
    var mealsHTML = ms.length ? ms.map(function (x) {
      var m = x.m, open = S.open["add-" + m.id];
      return '<article class="hs-meal" data-meal="' + esc(m.id) + '"><header><b>' + (MEAL_LABEL[m.meal_type] || "Meal") + "</b>" + (m.time_of_day ? '<span class="hs-sub"> ' + String(m.time_of_day).slice(0, 5) + "</span>" : "") + '<span class="hs-mt">' + fx(x.kcal) + " kcal · " + fx(x.p) + ' g protein</span></header>' +
        (m.description ? '<p class="hs-desc">“' + esc(m.description) + '”' + (m.source ? ' <span class="hs-sub">· ' + esc(m.source) + "</span>" : "") + "</p>" : "") +
        (x.items.length ? '<table class="hs-items"><thead><tr><th>Item</th><th>Amount</th><th>kcal</th><th>P</th><th>C</th><th>F</th><th><span class="sr">Actions</span></th></tr></thead><tbody>' + x.items.map(function (it) {
          var cf = CONF[it.confidence] || CONF.medium;
          return '<tr data-item="' + esc(it.id) + '"><td>' + esc(it.name) + (it.confidence !== "high" ? ' <span class="hs-conf ' + esc(it.confidence) + '" title="' + cf[1] + '">' + cf[1] + "</span>" : "") + "</td><td>" + (it.amount != null ? fx(it.amount) + " " + esc(it.unit || "") : "—") + "</td><td>" + cf[0] + fx(it.kcal) + "</td><td>" + fx(it.protein_g) + "</td><td>" + fx(it.carbs_g) + "</td><td>" + fx(it.fat_g) + '</td><td><button class="hs-x" data-hs="archive-item" aria-label="Archive ' + esc(it.name) + '">×</button></td></tr>';
        }).join("") + "</tbody></table>" : '<p class="hs-sub">No items: totals come from the meal itself.</p>') +
        '<div class="hs-macts">' + (open ? itemForm("item", m.id) : '<button class="hs-link" data-hs="add-item">Add an item</button>') + '<button class="hs-link" data-hs="save-meal">Save as a saved meal</button><button class="hs-link" data-hs="archive-meal">Archive meal</button></div></article>';
    }).join("") : '<p class="hs-empty">Nothing logged ' + (day === today() ? "today" : "on this day") + '. Tell Claude what you ate, e.g. “log lunch: chicken, rice and salad”, or add it here.</p>';
    var addMeal = S.open.addmeal ? '<form class="hs-form" data-hs-form="meal"><div class="hs-row"><label>Meal<select name="type">' + MEAL_TYPES.map(function (t2) { return '<option value="' + t2 + '">' + MEAL_LABEL[t2] + "</option>"; }).join("") + '</select></label><label>Time<input type="time" name="time"></label></div><label>In your own words<input name="desc" maxlength="300" placeholder="What did you eat?"></label>' + itemFields() + '<div class="hs-row end"><button class="hs-btn ghost" type="button" data-hs="addmeal">Cancel</button><button class="hs-btn" type="submit">Add meal</button></div></form>'
      : '<button class="hs-btn" data-hs="addmeal">Add a meal</button>';
    var saved = S.ex.saved.length ? '<ul class="hs-saved">' + S.ex.saved.map(function (sm) {
      var its = sm.items || [], k = its.reduce(function (a, i) { return a + (num(i.kcal) || 0); }, 0), p = its.reduce(function (a, i) { return a + (num(i.protein_g) || 0); }, 0);
      return '<li data-saved="' + esc(sm.id) + '"><div><b>' + esc(sm.name) + '</b><span class="hs-sub">' + (sm.meal_type ? MEAL_LABEL[sm.meal_type] + " · " : "") + its.length + (its.length === 1 ? " item" : " items") + " · " + fx(k) + " kcal · " + fx(p) + " g protein" + (sm.use_count ? " · used " + sm.use_count + "×" : "") + '</span></div><button class="hs-btn" data-hs="use-saved">Log for ' + (day === today() ? "today" : dlong(day)) + '</button><button class="hs-x" data-hs="archive-saved" aria-label="Archive ' + esc(sm.name) + '">×</button></li>';
    }).join("") + "</ul>" : '<p class="hs-sub">None yet. Save a meal you eat often, then log it with one phrase: “log my usual breakfast”.</p>';
    return bodyCard() + '<div class="hs-grid2 food">' + card("The day", totals) + card("Saved meals", saved + msg("saved")) + "</div>" + card("Meals", mealsHTML + addMeal + msg("meal")) + card("Weekly view", foodWeekly(kT));
  }
  /* V2.9.1: weight belongs to Food: the weight and waist charts here (90 days); the full history stays on Measurements */
  function bodyCard() {
    var now = S.ctx.now || new Date(), w = Math.max(280, Math.min(560, (hostW() - 60) / (hostW() > 700 ? 2 : 1)));
    var fig = function (rows, label, unit) {
      var by = {}; (rows || []).forEach(function (m) { if (num(m.value) != null) by[String(m.date).slice(0, 10)] = num(m.value); });
      var dates = [], vals = []; for (var i = 89; i >= 0; i--) { var d = addDays(now, -i); dates.push(d); vals.push(by[iso(d)] == null ? null : by[iso(d)]); }
      var have = vals.filter(function (v) { return v != null; }), last = have.length ? have[have.length - 1] : null;
      return '<figure class="hs-bodyfig"><figcaption>' + label + (last != null ? " · latest <b>" + fx(last, 1) + " " + unit + "</b>" : "") + "</figcaption>" + H.trend(vals, dates, { unit: unit, dec: 1, dots: true, w: w, h: 170, label: label + ", last 90 days", empty: have.length ? "One reading so far. The line starts with the second." : "No " + label.toLowerCase() + " readings in the last 90 days. Tell Claude, or log one on Measurements." }) + "</figure>";
    };
    return card("Weight and waist", '<div class="hs-pair">' + fig(S.ex.weights, "Weight", "kg") + fig(S.ex.waist, "Waist", "cm") + '</div><p class="hs-fine">Last 90 days. <button type="button" class="hs-link" data-act="go-measurements">Full history on Measurements</button></p>');
  }
  function itemFields() {
    return '<div class="hs-row"><label class="grow">Item<input name="name" maxlength="120" placeholder="e.g. rice"></label><label>Amount<input name="amount" type="number" step="any" min="0"></label><label>Unit<input name="unit" maxlength="12" placeholder="g"></label></div>' +
      '<div class="hs-row"><label>kcal<input name="kcal" type="number" step="any" min="0"></label><label>Protein g<input name="p" type="number" step="any" min="0"></label><label>Carbs g<input name="c" type="number" step="any" min="0"></label><label>Fat g<input name="f" type="number" step="any" min="0"></label><label>How sure<select name="conf"><option value="high">Sure</option><option value="medium" selected>Estimate</option><option value="low">Rough guess</option></select></label></div>';
  }
  function itemForm(kind, mealId) { return '<form class="hs-form" data-hs-form="' + kind + '" data-meal="' + esc(mealId) + '">' + itemFields() + '<div class="hs-row end"><button class="hs-btn ghost" type="button" data-hs="add-item">Cancel</button><button class="hs-btn" type="submit">Add item</button></div></form>'; }
  function itemRow(fd, userId, mealId, pos) {
    return { user_id: userId, meal_id: mealId, position: pos || 0, name: String(fd.get("name") || "").trim(), amount: num(fd.get("amount")), unit: String(fd.get("unit") || "").trim() || null, kcal: num(fd.get("kcal")), protein_g: num(fd.get("p")), carbs_g: num(fd.get("c")), fat_g: num(fd.get("f")), confidence: fd.get("conf") || "medium" };
  }
  function foodWeekly(kT) {
    var wk0 = monday(S.ctx.now || new Date()), weeks = [];
    for (var i = 7; i >= 0; i--) {
      var start = addDays(wk0, -7 * i), ks = [], ps = [];
      for (var j = 0; j < 7; j++) { var dd = iso(addDays(start, j)); if (dd > today()) break; var t = dayTotals(dd); if (t.n && t.kcal != null) ks.push(t.kcal); if (t.n && t.p != null) ps.push(t.p); }
      var s = iso(start), e = iso(addDays(start, 6)), ws = S.ex.weights.filter(function (w) { return w.date >= s && w.date <= e; }).map(function (w) { return num(w.value); });
      var av = function (a) { return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : null; };
      weeks.push({ start: start, kcal: av(ks), p: av(ps), days: ks.length, w: av(ws), cur: i === 0 });
    }
    var hw = hostW() - 34, W = Math.max(250, Math.min(560, hw < 586 ? hw : (hw - 18) / 2)), Hh = 150, L = 34, B = 22, T = 10, bw = (W - L) / weeks.length;   // real width: one column on a phone, two otherwise
    var kmax = Math.max.apply(0, weeks.map(function (w) { return w.kcal || 0; }).concat([kT || 0, 1])) * 1.1, yk = function (v) { return T + (1 - v / kmax) * (Hh - T - B); };
    var xl = function (i) { return L + i * bw + bw / 2; }, lab = function (w, i) { return i % 2 === 1 || w.cur ? '<text class="hs-ax" x="' + xl(i).toFixed(1) + '" y="' + (Hh - 6) + '" text-anchor="middle">' + (w.cur ? "now" : w.start.toLocaleDateString("en-GB", { day: "numeric", month: "short" })) + "</text>" : ""; };
    var kbars = weeks.map(function (w, i) { var x = L + i * bw + 3, h = w.kcal ? (Hh - B) - yk(w.kcal) : 0; return (h ? '<path class="hs-bar' + (w.cur ? " cur" : "") + '" d="M' + x.toFixed(1) + "," + (Hh - B) + "V" + (Hh - B - h + 3).toFixed(1) + "q0,-3 3,-3h" + (bw - 12).toFixed(1) + "q3,0 3,3V" + (Hh - B) + 'Z"/>' : "") + '<rect class="hs-hit" tabindex="0" role="img" x="' + (L + i * bw) + '" y="0" width="' + bw.toFixed(1) + '" height="' + Hh + '" data-tip="Week of ' + w.start.toLocaleDateString("en-GB", { day: "numeric", month: "short" }) + ": " + (w.kcal ? fx(w.kcal) + " kcal a day, " + fx(w.p) + " g protein (" + w.days + (w.days === 1 ? " day" : " days") + " logged)" : "nothing logged") + '"/>' + lab(w, i); }).join("");
    var kChart = '<svg viewBox="0 0 ' + W + " " + Hh + '" role="img" aria-label="Average calories a day, by week">' + (kT ? '<line class="hs-goal" x1="' + L + '" x2="' + W + '" y1="' + yk(kT).toFixed(1) + '" y2="' + yk(kT).toFixed(1) + '"/><text class="hs-ax" x="' + (L - 4) + '" y="' + (yk(kT) + 4).toFixed(1) + '" text-anchor="end">' + fx(kT / 1000, 1) + "k</text>" : "") + kbars + "</svg>";
    var wv = weeks.map(function (w) { return w.w; }).filter(function (v) { return v != null; }), wChart;
    if (wv.length < 2) wChart = '<div class="hs-empty sm">' + (wv.length ? "One weigh-in so far. The trend shows from two weeks with a weigh-in." : "No weigh-ins in these weeks. Log weight on the Body page.") + "</div>";
    else {
      var lo = Math.min.apply(0, wv) - 0.8, hi = Math.max.apply(0, wv) + 0.8, yw = function (v) { return T + (1 - (v - lo) / (hi - lo)) * (Hh - T - B); }, pts = [];
      weeks.forEach(function (w, i) { if (w.w != null) pts.push([xl(i), yw(w.w), w, i]); });
      wChart = '<svg viewBox="0 0 ' + W + " " + Hh + '" role="img" aria-label="Average weight, by week"><text class="hs-ax" x="' + (L - 4) + '" y="' + (yw(hi - 0.8) + 4).toFixed(1) + '" text-anchor="end">' + fx(hi - 0.8, 1) + '</text><text class="hs-ax" x="' + (L - 4) + '" y="' + (yw(lo + 0.8) + 4).toFixed(1) + '" text-anchor="end">' + fx(lo + 0.8, 1) + "</text>" +
        '<path class="hs-line" d="' + pts.map(function (p, i) { return (i ? "L" : "M") + p[0].toFixed(1) + "," + p[1].toFixed(1); }).join("") + '"/>' + pts.map(function (p) { return '<circle class="hs-dot" cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="4" data-tip="Week of ' + p[2].start.toLocaleDateString("en-GB", { day: "numeric", month: "short" }) + ": " + fx(p[2].w, 1) + ' kg"/>'; }).join("") + weeks.map(lab).join("") + "</svg>";
    }
    return '<div class="hs-pair"><figure><figcaption>Calories a day, weekly average</figcaption>' + kChart + '</figure><figure><figcaption>Weight, weekly average (kg)</figcaption>' + wChart + '</figure></div><p class="hs-fine">Only days with something logged count toward the average. Two charts side by side, same weeks, so each keeps its own scale.' + (kT ? " The line is your calorie target." : "") + "</p>";
  }

  /* ---------- Medical ---------- */
  function docsFor(field, id) {
    var links = S.ex.links.filter(function (l) { return l[field] === id; }), byId = {}; S.ex.allDocs.forEach(function (k) { byId[k.id] = k; });
    return links.map(function (l) { var k = byId[l.knowledge_item_id]; return '<li data-link="' + esc(l.id) + '">📄 ' + (k ? (k.web_url || k.url ? '<a href="' + esc(k.web_url || k.url) + '" target="_blank" rel="noopener">' + esc(k.title) + "</a>" : esc(k.title)) : "A document") + ' <button class="hs-x" data-hs="unlink" aria-label="Remove this link">×</button></li>'; }).join("");
  }
  function medicalPage() {
    var ex = S.ex, td = today();
    // sick and injured periods
    var periods = ex.status.map(function (p) {
      var open = !p.end_date || p.end_date >= td, days = dayDiff(p.end_date ? pd(p.end_date) : S.ctx.now || new Date(), pd(p.start_date)) + 1;
      return '<li data-status="' + esc(p.id) + '" class="' + (open ? "open" : "") + '"><div><b>' + STATUS_LABEL[p.status] + "</b> " + dyear(p.start_date) + (p.end_date ? " – " + dyear(p.end_date) : " – ongoing") + '<span class="hs-sub"> · ' + days + (days === 1 ? " day" : " days") + "</span>" + (p.note ? '<p class="hs-sub">' + esc(p.note) + "</p>" : "") + "</div>" +
        (open ? '<form class="hs-inline" data-hs-form="close"><label>Last sick day <input type="date" name="end" value="' + iso(addDays(S.ctx.now || new Date(), -1)) + '" min="' + esc(p.start_date) + '" max="' + td + '"></label><button class="hs-btn" type="submit">Close period</button></form>' : "") +
        (docsFor("status_id", p.id) ? '<ul class="hs-docs">' + docsFor("status_id", p.id) + "</ul>" : "") + "</li>";
    }).join("");
    var addPeriod = S.open.period ? '<form class="hs-form" data-hs-form="period"><div class="hs-row"><label>Kind<select name="status"><option value="sick">Sick</option><option value="injured">Injured</option><option value="break">Break</option></select></label><label>From<input type="date" name="start" value="' + td + '" required></label><label>To (leave empty if ongoing)<input type="date" name="end"></label></div><label>Note<input name="note" maxlength="300"></label><div class="hs-row end"><button class="hs-btn ghost" type="button" data-hs="period">Cancel</button><button class="hs-btn" type="submit">Add period</button></div></form>' : '<button class="hs-btn" data-hs="period">Add a sick, injured or break period</button>';
    var perCard = card("Sick and injured periods", (periods ? '<ul class="hs-periods">' + periods + "</ul>" : '<p class="hs-sub">None recorded.</p>') + addPeriod + msg("period") + '<p class="hs-fine">An open period pauses training targets and the weekly streak.</p>');
    // conditions and check-ups (body notes)
    var conds = ex.notes.filter(function (n) { return n.kind === "condition" || n.kind === "checkup" || n.kind === "result" || n.next_checkup; });
    var condHTML = conds.length ? '<ul class="hs-conds">' + conds.map(function (n) {
      var r = R && R.byId[n.region], editing = S.open["chk-" + n.id];
      return '<li data-note="' + esc(n.id) + '"><div class="hs-ch"><span class="hs-dot2 ' + (n.state === "cleared" ? "cleared" : "watch") + '"></span><b>' + esc(n.title) + '</b><span class="hs-sub"> · ' + esc(r ? r.en : n.region) + " · " + esc(n.state) + "</span></div>" +
        '<p class="hs-sub">' + (n.next_checkup ? "Next check-up " + dyear(n.next_checkup) + (dayDiff(pd(n.next_checkup), S.ctx.now || new Date()) < 0 ? " (overdue)" : " (in " + dayDiff(pd(n.next_checkup), S.ctx.now || new Date()) + " days)") : "No check-up date") + (n.checkup_every_months ? " · every " + n.checkup_every_months + " months" : "") + "</p>" +
        (editing ? '<form class="hs-inline" data-hs-form="checkup"><label>Next check-up <input type="date" name="next" value="' + esc(n.next_checkup || "") + '"></label><label>Every (months) <input type="number" name="every" min="1" max="120" value="' + (n.checkup_every_months || "") + '"></label><button class="hs-btn" type="submit">Save</button><button class="hs-btn ghost" type="button" data-hs="chk">Cancel</button></form>' : '<button class="hs-link" data-hs="chk">Set check-up</button>') +
        (docsFor("body_note_id", n.id) ? '<ul class="hs-docs">' + docsFor("body_note_id", n.id) + "</ul>" : "") + "</li>";
    }).join("") + "</ul>" : '<p class="hs-sub">No conditions yet. Add one on the Body page (Organs layer), or tell Claude.</p>';
    var condCard = card("Conditions and check-ups", condHTML + msg("checkup") + '<p class="hs-fine">These are body notes of kind condition, check-up or test result. Open the Body page to move one onto an organ.</p>');
    // appointments
    var up = ex.appts.filter(function (a) { return a.date >= td && a.status === "planned"; }), past = ex.appts.filter(function (a) { return !(a.date >= td && a.status === "planned"); }).reverse();
    var apptLi = function (a) {
      return '<li data-appt="' + esc(a.id) + '"><div><b>' + esc(a.title) + '</b><span class="hs-sub"> · ' + APPT_KIND[a.kind] + "</span><p class=\"hs-sub\">" + dlong(a.date) + (a.time_of_day ? " " + String(a.time_of_day).slice(0, 5) : "") + (a.practice ? " · " + esc(a.practice) : "") + " · " + APPT_STATUS[a.status] + "</p>" + (a.note ? '<p class="hs-sub">' + esc(a.note) + "</p>" : "") + "</div>" +
        '<div class="hs-acts2">' + (a.status === "planned" ? '<button class="hs-link" data-hs="appt-status" data-v="done">Done</button><button class="hs-link" data-hs="appt-status" data-v="cancelled">Cancelled</button>' : "") + '<button class="hs-link" data-hs="archive-appt">Archive</button></div>' +
        (docsFor("appointment_id", a.id) ? '<ul class="hs-docs">' + docsFor("appointment_id", a.id) + "</ul>" : "") + "</li>";
    };
    var addAppt = S.open.appt ? '<form class="hs-form" data-hs-form="appt"><div class="hs-row"><label class="grow">What<input name="title" required maxlength="120" placeholder="e.g. yearly check-up"></label><label>Kind<select name="kind">' + Object.keys(APPT_KIND).map(function (k) { return '<option value="' + k + '">' + APPT_KIND[k] + "</option>"; }).join("") + '</select></label></div><div class="hs-row"><label>Date<input type="date" name="date" required value="' + td + '"></label><label>Time<input type="time" name="time"></label><label class="grow">Doctor or practice<input name="practice" maxlength="120"></label></div>' +
      '<label>About a condition<select name="note"><option value="">None</option>' + conds.map(function (n) { return '<option value="' + esc(n.id) + '">' + esc(n.title) + "</option>"; }).join("") + '</select></label><div class="hs-row end"><button class="hs-btn ghost" type="button" data-hs="appt">Cancel</button><button class="hs-btn" type="submit">Add appointment</button></div></form>' : '<button class="hs-btn" data-hs="appt">Add an appointment</button>';
    var apptCard = card("Appointments", (up.length ? "<h3>Coming up</h3><ul class=\"hs-appts\">" + up.map(apptLi).join("") + "</ul>" : '<p class="hs-sub">Nothing planned.</p>') + addAppt + msg("appt") + (past.length ? '<details class="hs-past"><summary>Past (' + past.length + ")</summary><ul class=\"hs-appts\">" + past.map(apptLi).join("") + "</ul></details>" : ""));
    // documents
    var linked = {}; ex.links.forEach(function (l) { linked[l.knowledge_item_id] = 1; });
    var free = ex.docs.filter(function (k) { return !linked[k.id]; }).slice(0, S.open.alldocs ? 200 : 8);
    var targets = conds.map(function (n) { return ["n:" + n.id, "Condition: " + n.title]; }).concat(ex.appts.map(function (a) { return ["a:" + a.id, "Appointment: " + a.title + " (" + dlong(a.date) + ")"]; }), ex.status.map(function (p) { return ["s:" + p.id, STATUS_LABEL[p.status] + " from " + dyear(p.start_date)]; }));
    var docHTML = free.length ? '<ul class="hs-doclist">' + free.map(function (k) {
      return '<li data-doc="' + esc(k.id) + '"><span>📄 ' + (k.web_url || k.url ? '<a href="' + esc(k.web_url || k.url) + '" target="_blank" rel="noopener">' + esc(k.title) + "</a>" : esc(k.title)) + (k.remote_path ? '<span class="hs-sub"> · ' + esc(String(k.remote_path).split("/").slice(-2, -1)[0] || "") + "</span>" : "") + "</span>" +
        (targets.length ? '<form class="hs-inline" data-hs-form="link"><select name="to" aria-label="Link ' + esc(k.title) + ' to"><option value="">Link to…</option>' + targets.map(function (t) { return '<option value="' + esc(t[0]) + '">' + esc(t[1]) + "</option>"; }).join("") + '</select><button class="hs-btn ghost" type="submit">Link</button></form>' : "") + "</li>";
    }).join("") + "</ul>" + (ex.docs.length - Object.keys(linked).length > 8 && !S.open.alldocs ? '<button class="hs-link" data-hs="alldocs">Show all ' + (ex.docs.length - Object.keys(linked).length) + "</button>" : "") : '<p class="hs-sub">No unlinked health documents found in Knowledge.</p>';
    var docCard = card("Medical documents", '<p class="hs-sub">Health-looking items from Knowledge (matched by name and folder). Link one to a condition, appointment or sick period and it shows there.</p>' + docHTML + msg("link"));
    var M = S.ctx.M, mile = H.sectionHTML ? H.sectionHTML("records", M, S.ctx.ui || {}) : "";
    return '<div class="hs-grid2">' + apptCard + perCard + "</div>" + condCard + docCard + (mile ? '<div class="hs-legacy">' + mile + "</div>" : "");
  }

  /* V2.9.1: this page's score and "How this score works" (PPHStrip.how, the same score as the main page) */
  function howHTML() {
    var P = window.PPHStrip; if (!P || !P.score || !window.PPHealthScore) return "";
    var bp = window.PPBodyPage && window.PPBodyPage.state, be = S.ctx.sample && bp && bp.extraFor === "sample" ? bp.extra : null;   // the demo keeps one set of invented notes
    var sc = P.score(S.ctx, { notes: be ? be.notes : S.ex.notes, appts: be ? Object.keys(be.items.appointment).map(function (k) { return be.items.appointment[k]; }) : S.ex.appts, actions: be ? be.actions : S.ex.actions, meals: S.ex.meals, items: S.ex.items, settings: S.ex.settings });
    return P.how(S.ctx, sc, S.tab);
  }
  /* ---------- paint and events ---------- */
  function paint(keep) {
    if (!S.host) return;
    var focus = null, ae = S.host.getRootNode().activeElement;
    if (keep && ae && S.host.contains(ae) && ae.dataset && ae.dataset.hs) focus = '[data-hs="' + ae.dataset.hs + '"]';
    var miss = S.ex && S.ex.missing.length ? '<p class="hs-warn" role="note">Some tables could not be read (' + esc(S.ex.missing.join(", ")) + "). The page shows what it can.</p>" : "";
    var body = !S.ex ? '<p class="hs-sub">Loading…</p>' : S.tab === "training" ? trainingTop() : S.tab === "rest" ? restTop() : S.tab === "food" ? foodPage() : medicalPage();
    S.host.innerHTML = miss + (S.ex ? howHTML() : "") + body + '<div class="hs-tip" hidden></div>';
    if (H.wireCharts) H.wireCharts();
    Array.prototype.forEach.call(S.host.querySelectorAll("[data-tip][role=img]"), function (el) { el.setAttribute("aria-label", el.getAttribute("data-tip")); });   // keyboard and screen reader users get the same text as the tooltip
    if (focus) { var el = S.host.querySelector(focus); if (el) el.focus({ preventScroll: true }); }
  }
  function onClick(e) {
    var t = e.target.closest && e.target.closest("[data-hs]"); if (!t || !S.host.contains(t)) return;
    var a = t.dataset.hs, now = new Date().toISOString(), meal = t.closest("[data-meal]"), item = t.closest("[data-item]"), sv = t.closest("[data-saved]"), appt = t.closest("[data-appt]"), note = t.closest("[data-note]"), link = t.closest("[data-link]");
    var toggle = function (k) { S.open[k] = !S.open[k]; paint(); };
    if (a === "day") { var d = addDays(pd(S.day || today()), +t.dataset.d); S.day = iso(d) > today() ? today() : iso(d); return paint(true); }
    if (a === "targets" || a === "addmeal" || a === "period" || a === "appt" || a === "alldocs") return toggle(a);
    if (a === "add-item") return toggle("add-" + meal.dataset.meal);
    if (a === "chk") return toggle("chk-" + note.dataset.note);
    if (a === "archive-item") return write(function (s) { return s.from("meal_items").update({ archived_at: now, updated_at: now }).eq("id", item.dataset.item); }, "meal", "Item archived.");
    if (a === "archive-meal") return write(function (s) { return s.from("meals").update({ archived_at: now, updated_at: now }).eq("id", meal.dataset.meal); }, "meal", "Meal archived. It is kept, just no longer shown.");
    if (a === "save-meal") {
      var mm = mealsOn(S.day || today()).filter(function (x) { return x.m.id === meal.dataset.meal; })[0]; if (!mm) return;
      var name = (MEAL_LABEL[mm.m.meal_type] || "Meal") + ": " + (mm.m.description || mm.items.map(function (i) { return i.name; }).join(", ")).slice(0, 60);
      var items = mm.items.map(function (i) { return { name: i.name, amount: num(i.amount), unit: i.unit, kcal: num(i.kcal), protein_g: num(i.protein_g), carbs_g: num(i.carbs_g), fat_g: num(i.fat_g), confidence: i.confidence }; });
      return write(function (s) { return s.from("saved_meals").insert({ user_id: S.ctx.userId, name: name, meal_type: mm.m.meal_type || null, items: items }); }, "saved", "Saved as “" + name + "”. Rename it by telling Claude.");
    }
    if (a === "use-saved") {
      var smv = S.ex.saved.filter(function (x) { return x.id === sv.dataset.saved; })[0]; if (!smv) return;
      return write(function (s) {
        return s.from("meals").insert({ user_id: S.ctx.userId, date: S.day || today(), meal_type: smv.meal_type || "snack", label: smv.meal_type === "shake" ? "snack" : smv.meal_type || "snack", description: smv.name, source: "app", saved_meal_id: smv.id }).select("id").single().then(function (r) {
          if (r.error) return r;
          var rows = (smv.items || []).map(function (i, k) { return { user_id: S.ctx.userId, meal_id: r.data.id, position: k, name: i.name, amount: num(i.amount), unit: i.unit || null, kcal: num(i.kcal), protein_g: num(i.protein_g), carbs_g: num(i.carbs_g), fat_g: num(i.fat_g), confidence: i.confidence || "medium" }; });
          return Promise.all([rows.length ? s.from("meal_items").insert(rows) : null, s.from("saved_meals").update({ use_count: (smv.use_count || 0) + 1, last_used_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", smv.id)]);
        });
      }, "saved", "Logged “" + smv.name + "”.");
    }
    if (a === "archive-saved") return write(function (s) { return s.from("saved_meals").update({ archived_at: now, updated_at: now }).eq("id", sv.dataset.saved); }, "saved", "Saved meal archived.");
    if (a === "appt-status") return write(function (s) { return s.from("health_appointments").update({ status: t.dataset.v, updated_at: now }).eq("id", appt.dataset.appt); }, "appt", "Marked " + APPT_STATUS[t.dataset.v].toLowerCase() + ".");
    if (a === "archive-appt") return write(function (s) { return s.from("health_appointments").update({ archived_at: now, updated_at: now }).eq("id", appt.dataset.appt); }, "appt", "Archived.");
    if (a === "unlink") return write(function (s) { return s.from("health_doc_links").update({ archived_at: now }).eq("id", link.dataset.link); }, "link", "Link removed. The document stays in Knowledge.");
  }
  function onSubmit(e) {
    var f = e.target, k = f.dataset && f.dataset.hsForm; if (!k) return; e.preventDefault();
    var fd = new FormData(f), uid = S.ctx.userId, now = new Date().toISOString(), say = function (key, text) { S.msg[key] = text; paint(); };
    if (k === "bedtime") return write(function (s) { return s.from("health_settings").update({ bedtime_target: fd.get("t"), updated_at: now }).eq("user_id", uid); }, "bedtime", "Target saved.", true);
    if (k === "targets") { var kc = num(fd.get("kcal")), pp = num(fd.get("p")); S.open.targets = false; return write(function (s) { return s.from("health_settings").update({ calorie_target: kc, protein_min: pp, updated_at: now }).eq("user_id", uid); }, "targets", "Targets saved.", true); }
    if (k === "checkin") { var en = num(fd.get("energy")); if (!en) return say("checkin", "Pick a number from 1 to 5."); return write(function (s) { return s.from("health_checkins").upsert({ user_id: uid, date: today(), source: "me", energy: en, note: String(fd.get("note") || "").trim() || null, updated_at: now, archived_at: null }, { onConflict: "user_id,date,source" }); }, "checkin", "Check-in saved.", true); }
    if (k === "meal") {
      var type = fd.get("type"), row = { user_id: uid, date: S.day || today(), time_of_day: fd.get("time") || null, meal_type: type, label: type === "shake" ? "snack" : type, description: String(fd.get("desc") || "").trim(), source: "app" };
      var it = itemRow(fd, uid, null, 0); S.open.addmeal = false;
      if (!row.description && !it.name) return say("meal", "Write what you ate, or add an item.");
      return write(function (s) { return s.from("meals").insert(row).select("id").single().then(function (r) { if (r.error || !it.name) return r; it.meal_id = r.data.id; return s.from("meal_items").insert(it); }); }, "meal", "Meal added.");
    }
    if (k === "item") { var it2 = itemRow(fd, uid, f.dataset.meal, 99); if (!it2.name) return; S.open["add-" + f.dataset.meal] = false; return write(function (s) { return s.from("meal_items").insert(it2); }, "meal", "Item added."); }
    if (k === "close") {
      var sid = f.closest("[data-status]").dataset.status, end = fd.get("end"), p = S.ex.status.filter(function (x) { return x.id === sid; })[0];
      if (!end || (p && end < p.start_date)) return say("period", "The last day can’t be before the first.");
      return write(function (s) { return s.from("health_status").update({ end_date: end, updated_at: now }).eq("id", sid); }, "period", "Period closed.", true);
    }
    if (k === "period") {
      var st = fd.get("start"), en2 = fd.get("end") || null; if (en2 && en2 < st) return say("period", "The end can’t be before the start.");
      S.open.period = false; return write(function (s) { return s.from("health_status").insert({ user_id: uid, status: fd.get("status"), start_date: st, end_date: en2, note: String(fd.get("note") || "").trim() || null }); }, "period", "Period added.", true);
    }
    if (k === "checkup") { var nid = f.closest("[data-note]").dataset.note; S.open["chk-" + nid] = false; return write(function (s) { return s.from("body_notes").update({ next_checkup: fd.get("next") || null, checkup_every_months: num(fd.get("every")), updated_by: "me", updated_at: now }).eq("id", nid); }, "checkup", "Check-up saved."); }
    if (k === "appt") {
      var ar = { user_id: uid, date: fd.get("date"), time_of_day: fd.get("time") || null, kind: fd.get("kind"), title: String(fd.get("title") || "").trim(), practice: String(fd.get("practice") || "").trim() || null, body_note_id: fd.get("note") || null, added_by: "me" };
      if (!ar.title) return; S.open.appt = false; return write(function (s) { return s.from("health_appointments").insert(ar); }, "appt", "Appointment added.");
    }
    if (k === "link") {
      var to = String(fd.get("to") || ""), docId = f.closest("[data-doc]").dataset.doc; if (!to) return say("link", "Pick what to link it to.");
      var lr = { user_id: uid, knowledge_item_id: docId, added_by: "me", body_note_id: null, appointment_id: null, status_id: null };
      lr[{ n: "body_note_id", a: "appointment_id", s: "status_id" }[to[0]]] = to.slice(2);
      return write(function (s) { return s.from("health_doc_links").insert(lr); }, "link", "Linked.");
    }
  }
  function onHover(e) {
    var tip = S.host && S.host.querySelector(".hs-tip"); if (!tip) return;
    var t = e.target.closest && e.target.closest("[data-tip]");
    if (!t || !S.host.contains(t)) { tip.hidden = true; return; }
    tip.textContent = t.getAttribute("data-tip"); tip.hidden = false;
    var hb = S.host.getBoundingClientRect(), r = t.getBoundingClientRect();
    tip.style.left = Math.max(4, Math.min(hb.width - tip.offsetWidth - 4, r.left - hb.left + r.width / 2 - tip.offsetWidth / 2)) + "px";
    tip.style.top = (r.top - hb.top - tip.offsetHeight - 6) + "px";
  }

  function render(tab, host, ctx) {
    var fresh = S.host !== host;
    S.tab = tab; S.host = host; S.ctx = ctx;
    if (fresh) { var lw = 0, tm = null; window.addEventListener("resize", function () { clearTimeout(tm); tm = setTimeout(function () { if (S.host && S.host.isConnected && S.ex && Math.abs(S.host.clientWidth - lw) > 40) { lw = S.host.clientWidth; paint(true); } }, 200); });
      host.addEventListener("click", onClick); host.addEventListener("submit", onSubmit); host.addEventListener("pointerover", onHover); host.addEventListener("pointerleave", function () { var tip = host.querySelector(".hs-tip"); if (tip) tip.hidden = true; }); host.addEventListener("focusin", onHover); }
    var key = ctx.sample || !ctx.userId ? "sample" : ctx.userId;
    if (!S.ex || S.exFor !== key) { S.ex = null; paint(); fetchExtra(function () { paint(true); }); }
    else paint();
  }
  /* one live line each for the Food and Medical door cards on the Body page (loads the same extra data, once) */
  function summaries(ctx, done) {
    var key = ctx.sample || !ctx.userId ? "sample" : ctx.userId;
    var out = function () {
      var td = today(), t = dayTotals(td), food = t.n ? fx(t.kcal) + " kcal · " + fx(t.p) + " g protein" : "Nothing logged yet";
      var open = (S.ex.status || []).filter(function (p) { return !p.end_date || String(p.end_date) >= td; }).sort(function (a, b) { return String(b.start_date).localeCompare(String(a.start_date)); })[0];
      var next = (S.ex.appts || []).filter(function (a) { return (a.status || "planned") === "planned" && String(a.date) >= td; }).sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); })[0];
      var medical = open ? (STATUS_LABEL[open.status] || "Sick") + " since " + dlong(String(open.start_date).slice(0, 10)) : next ? (APPT_KIND[next.kind] || "Appointment") + " · " + dlong(String(next.date).slice(0, 10)) : "Nothing open";
      // number first (Dec): this week's logged meals, the last one and its time; nothing logged says how to log
      var mon = (function () { var x = new Date(td + "T12:00:00"); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x.toISOString().slice(0, 10); })();
      var wk = (S.ex.meals || []).filter(function (m) { var d = String(m.date).slice(0, 10); return !m.archived_at && d >= mon && d <= td; }).sort(function (a, b) { return (String(a.date) + (a.time_of_day || "")).localeCompare(String(b.date) + (b.time_of_day || "")); });
      var lm = wk[wk.length - 1], lmDay = lm ? (String(lm.date).slice(0, 10) === td ? "" : new Date(String(lm.date).slice(0, 10) + "T12:00:00").toLocaleDateString("en-GB", { weekday: "short" }) + " ") : "";
      var foodFig = wk.length ? wk.length + (wk.length === 1 ? " meal" : " meals") : "No meals yet";
      var foodSub = wk.length ? "this week · last: " + (MEAL_LABEL[lm.meal_type] || "meal").toLowerCase() + ", " + lmDay + (lm.time_of_day ? String(lm.time_of_day).slice(0, 5) : "") + (t.n ? " · " + fx(t.kcal) + " kcal today" : "") : "Tell Claude what you ate";
      var medFig = open ? (STATUS_LABEL[open.status] || "Sick") : next ? (APPT_KIND[next.kind] || "Appointment") : "Nothing open";
      var medSub = open ? "since " + dlong(String(open.start_date).slice(0, 10)) : next ? dlong(String(next.date).slice(0, 10)) : "no illness, no appointment ahead";
      done({ food: food, medical: medical, foodFig: foodFig, foodSub: foodSub, medFig: medFig, medSub: medSub });
    };
    if (S.ex && S.exFor === key) return out();
    if (!S.ctx || S.exFor !== key) S.ctx = ctx;
    fetchExtra(out);
  }
  window.PPHealthSub = { render: render, state: S, summaries: summaries, _weeks: function () { return trainingWeeks(); }, _streak: streakOf };
})();
