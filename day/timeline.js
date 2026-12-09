/* PPDayTimeline: the Day page's 24-hour timeline (Planner V2.3), in the Life map's visual language: thin lanes in
   pillar colours, small stations, hover or focus for the details, click to open the item.
   model(date, raw, o) → { from, to, now, lanes: [{ key, label, items: [...] }] } is pure (tested on its own);
   html(model, o) draws it. A lane without data that day is left out, never drawn as zero.
   Axis: 00:00 to 24:00, starting at the previous evening's bedtime when the night began before midnight, so the sleep
   block is whole. Times are Europe/Berlin (raw times are ISO instants or local HH:MM).
   Lanes, top to bottom: Sleep, Stress, Heart rate (V2.8, a thin line), Body battery, Places, Music (V2.8), Training,
   Day summary (V2.9.3: the summary cards saved with a time, in their pillar colours), Notes and words, Things, Money.
   Privacy: a journal entry (a reflection note) is only "journal entry", never its title or text; health notes are not
   on the timeline at all. Money amounts follow Hide €. */
(function () {
  var TL = window.PPDayTimeline = {}, TZ = "Europe/Berlin";
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var hmFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  var dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
  var clk = function (m) { m = Math.round(m); var d = ((m % 1440) + 1440) % 1440; return ("0" + Math.floor(d / 60)).slice(-2) + ":" + ("0" + (d % 60)).slice(-2); };
  var dur = function (m) { m = Math.round(m); return m < 60 ? m + " min" : Math.floor(m / 60) + " h" + (m % 60 ? " " + (m % 60) + " min" : ""); };
  var hhmm = function (s) { var x = /^(\d{1,2}):(\d{2})/.exec(String(s || "")); return x ? +x[1] * 60 + +x[2] : null; };
  var add = function (d, n) { var x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  /* minutes from the day's midnight (Berlin) for an ISO instant; null when not that day (± the night before) */
  function minOf(iso, date) {
    if (!iso) return null; var t = new Date(iso); if (isNaN(t)) return null;
    var d = dayFmt.format(t), m = hhmm(hmFmt.format(t));
    if (d === date) return m; if (d === add(date, -1)) return m - 1440; if (d === add(date, 1)) return m + 1440; return null;
  }
  TL.minOf = minOf;
  TL.STRESS = function (v) { return v == null ? null : v <= 25 ? "rest" : v <= 50 ? "low" : v <= 75 ? "medium" : "high"; };   // Garmin's bands: rest 0–25, low 26–50, medium 51–75, high 76–100
  TL.isJournal = function (n) { return !n.noteType && !n.note_type ? true : (n.noteType || n.note_type) === "reflection"; };

  TL.model = function (date, raw, o) {
    o = o || {}; raw = raw || {};
    var lanes = [], from = 0, to = 1440;
    var h = (raw.health || []).filter(function (x) { return String(x.date).slice(0, 10) === date; })[0] || null;
    // Sleep: bedtime → wake (stored on the morning you wake). A bedtime after noon is the evening before.
    if (h && (h.bed_time || h.wake_time)) {
      var bed = hhmm(h.bed_time_corrected || h.bed_time), wake = hhmm(h.wake_time_corrected || h.wake_time);
      if (bed != null && bed >= 12 * 60) bed -= 1440;
      if (bed != null && wake != null && wake > bed) {
        from = Math.min(from, Math.floor(bed / 60) * 60);
        var st = ["deep_minutes", "light_minutes", "rem_minutes", "awake_minutes"].map(function (k) { return +h[k] || 0; }), tot = st.reduce(function (a, b) { return a + b; }, 0);
        lanes.push({ key: "sleep", label: "Sleep", pillar: "health", items: [{ kind: "block", s: bed, e: wake, title: "Sleep" + (h.sleep_score != null ? " · score " + h.sleep_score : ""), short: h.sleep_score != null ? String(h.sleep_score) : "",
          detail: clk(bed) + "–" + clk(wake) + " · " + dur(wake - bed) + (tot ? " · deep " + dur(st[0]) + ", light " + dur(st[1]) + ", REM " + dur(st[2]) + ", awake " + dur(st[3]) + " (Garmin stores the totals, not when each stage was)" : ""),
          stages: tot ? [{ k: "deep", v: st[0] / tot }, { k: "light", v: st[1] / tot }, { k: "rem", v: st[2] / tot }, { k: "awake", v: st[3] / tot }] : null, open: { pillar: "health" } }] });
      }
    }
    // Stress: the intraday series when stored, else the day's average as a flat band marked "average only"
    if (h && Array.isArray(h.stress_series) && h.stress_series.length > 1) {
      var pts = h.stress_series.map(function (p) { return { m: Math.round(+p[0] * 60), v: +p[1] }; }).filter(function (p) { return p.v >= 0; });
      var avg = h.stress_avg != null ? h.stress_avg : Math.round(pts.reduce(function (a, p) { return a + p.v; }, 0) / pts.length);
      lanes.push({ key: "stress", label: "Stress", pillar: "health", note: "average " + avg + " (" + TL.STRESS(avg) + ")", items: [{ kind: "series", pts: pts, max: 100, title: "Stress through the day", detail: "average " + avg + " · " + pts.length + " readings · rest 0–25, low 26–50, medium 51–75, high 76–100", level: true }] });
    } else if (h && h.stress_avg != null) {
      lanes.push({ key: "stress", label: "Stress", pillar: "health", note: "average only", items: [{ kind: "band", s: 0, e: 1440, title: "Stress average " + h.stress_avg + " (" + TL.STRESS(h.stress_avg) + ")", short: "average only · " + h.stress_avg, detail: "Only the day's average is stored. The stress timeline appears once a sync sends it (upsert_health stress_series).", level: TL.STRESS(h.stress_avg) }] });
    }
    // V2.8 Heart rate: Garmin's 5-minute averages as a thin line under stress, scaled between the day's lowest and highest
    if (h && Array.isArray(h.heart_rate_series) && h.heart_rate_series.length > 1) {
      var hr = h.heart_rate_series.map(function (p) { return { m: Math.round(+p[0] * 60), raw: +p[1] }; }).filter(function (p) { return p.raw > 0 && isFinite(p.m); });
      if (hr.length > 1) {
        var lo = Math.min.apply(null, hr.map(function (p) { return p.raw; })), hi = Math.max.apply(null, hr.map(function (p) { return p.raw; })), rng = Math.max(20, hi - lo);
        hr.forEach(function (p) { p.v = Math.round((p.raw - lo) / rng * 1000) / 10; });
        lanes.push({ key: "heart", label: "Heart rate", pillar: "health", note: lo + "–" + hi + " bpm", items: [{ kind: "series", thin: true, pts: hr, max: 100, title: "Heart rate", detail: "lowest " + lo + ", highest " + hi + " bpm" + (h.resting_hr != null ? " · resting " + h.resting_hr : "") + " · 5-minute averages" }] });
      }
    }
    // Body battery: only with intraday values
    if (h && Array.isArray(h.body_battery_curve) && h.body_battery_curve.length > 1) {
      var bp = h.body_battery_curve.map(function (p) { return { m: Math.round(+p[0] * 60), v: +p[1] }; });
      lanes.push({ key: "battery", label: "Body battery", pillar: "health", items: [{ kind: "series", pts: bp, max: 100, title: "Body battery", detail: "from " + bp[0].v + " to " + bp[bp.length - 1].v + (h.body_battery_high != null ? " · high " + h.body_battery_high : "") }] });
    }
    // Places: stays and trips (PPPlaces.day: imported visits, or live points grouped into stays)
    if (raw.loc && window.PPPlaces) {
      var pd = window.PPPlaces.day(date, raw.loc, { from: window.PPPlaces.dayStart(date) + from * 60000 });
      var items = [];
      // V2.4: stays are bars over their hours (Home and Work in their own colours), trips thin lines styled by mode
      // V2.5: a stay at a sport place that overlaps a Hevy workout shows them together
      var wks = (raw.workouts || []).filter(function (w) { return w.started_at; });
      pd.stays.forEach(function (s) { if (!s.sport) return; var w = wks.filter(function (x) { var t = new Date(x.started_at).getTime(), e2 = t + (+x.duration_minutes || 45) * 60000; return t < s.endMs && e2 > s.startMs; })[0]; if (w) s.workout = w.title || w.routine || "Workout"; });
      pd.stays.forEach(function (s, i) { items.push({ kind: "stay", pk: "s" + i, s: s.startMin, e: s.endMin, title: s.name + (s.workout ? " · " + s.workout : ""), short: s.name, place: s.home ? "home" : s.work ? "work" : s.sport ? "sport" : "other", liked: !!s.liked,
        detail: s.from + "–" + s.to + " · " + dur(s.minutes) + (s.km_from_home != null && s.kind !== "place" ? " · " + String(s.km_from_home).replace(".", ",") + " km from Home" : "") + " · " + (s.source === "import" ? "Google Timeline" : s.source.indexOf("owntracks") >= 0 ? "OwnTracks" : "live GPS"), unknown: s.kind === "unknown" }); });
      pd.trips.forEach(function (t, i) { items.push({ kind: "trip", pk: "t" + i, s: t.startMin, e: t.endMin, mode: t.mode, title: t.modeLabel, short: dur(t.minutes), detail: t.modeLabel + " · " + t.from + "–" + t.to + " · " + dur(t.minutes) + (t.distance_m ? " · " + String(Math.round(t.distance_m / 100) / 10).replace(".", ",") + " km" : "") }); });
      // V2.9.9: the hours no point and no Timeline stay covers say so, instead of stretching the last known place
      (pd.gaps || []).forEach(function (g) { items.push({ kind: "gap", s: g.startMin, e: g.endMin, title: "No location data", detail: g.from + "–" + g.to + " · " + dur(g.minutes) + " · no point from the phone and no Google Timeline for this time" }); });
      if (items.length) lanes.push({ key: "places", label: "Places", pillar: "time", items: items, source: pd.source, day: pd });
    }
    // V2.8 Music: listening sessions (plays less than 10 minutes apart joined), with the artists of each
    if (raw.music && raw.music.length && window.PPMusic) {
      var MU = window.PPMusic, di = MU.dayPlays(raw.music, date);
      if (di.plays.length) {
        var d0 = window.PPPlaces ? window.PPPlaces.dayStart(date) : new Date(date + "T00:00:00").getTime();
        var ses = MU.lane(di, date, d0).map(function (se) {
          var s = Math.round(se[0] * 60), e = Math.max(s + 4, Math.round(se[1] * 60)), by = {};
          di.plays.forEach(function (p) { var ps = (new Date(p.start).getTime() - d0) / 60000; if (ps >= s - 1 && ps <= e && p.artist) by[p.artist] = (by[p.artist] || 0) + 1; });
          var names = Object.keys(by).sort(function (a, b) { return by[b] - by[a]; }), n = 0; Object.keys(by).forEach(function (k) { n += by[k]; });
          return { kind: "block", s: s, e: e, title: "Listening", short: names[0] || "", detail: clk(s) + "–" + clk(e) + " · " + n + (n === 1 ? " play" : " plays") + (names.length ? " · " + names.slice(0, 3).join(", ") + (names.length > 3 ? " and " + (names.length - 3) + " more" : "") : ""), open: { pillar: "spirit" } };
        });
        if (ses.length) lanes.push({ key: "music", label: "Music", pillar: "spirit", note: di.summary.plays + (di.summary.plays === 1 ? " play" : " plays") + " · " + String(di.summary.hours).replace(".", ",") + " h", items: ses, music: di });
      }
    }
    // Training: Hevy workouts (start → start + duration), Garmin activities
    var tr = [], untimed = [];
    (raw.workouts || []).filter(function (w) { return String(w.date).slice(0, 10) === date; }).forEach(function (w) {
      var s = minOf(w.started_at, date), name = w.title || w.routine || "Workout", vol = w.volume_kg ? Math.round(w.volume_kg).toLocaleString("en-GB") + " kg" : "";
      if (s == null) { untimed.push({ kind: "chip", title: name, short: name + (vol ? " · " + vol : ""), detail: "start time not recorded" + (w.duration_minutes ? " · " + dur(w.duration_minutes) : "") + (vol ? " · volume " + vol : ""), open: { workout: w.id } }); return; }
      tr.push({ kind: "block", s: s, e: s + (+w.duration_minutes || 45), title: name, short: name + (vol ? " · " + vol : ""), detail: clk(s) + "–" + clk(s + (+w.duration_minutes || 45)) + (w.duration_minutes ? " · " + dur(w.duration_minutes) : " · duration not recorded") + (vol ? " · volume " + vol : ""), open: { workout: w.id } });
    });
    (raw.activities || []).filter(function (a) { return String(a.date).slice(0, 10) === date; }).forEach(function (a) {
      var s = minOf(a.started_at, date), name = a.name || a.type || "Activity", d = +a.duration_minutes || 0, km = a.distance_m ? String(Math.round(a.distance_m / 100) / 10).replace(".", ",") + " km" : "";
      if (s == null) { untimed.push({ kind: "chip", title: name, short: name, detail: "start time not recorded" + (d ? " · " + dur(d) : "") + (km ? " · " + km : ""), open: { pillar: "health" } }); return; }
      tr.push({ kind: "block", s: s, e: s + (d || 30), title: name, short: name, detail: clk(s) + " · " + (d ? dur(d) : "duration not recorded") + (km ? " · " + km : ""), open: { pillar: "health" } });
    });
    if (tr.length || untimed.length) lanes.push({ key: "training", label: "Training", pillar: "health", items: tr, untimed: untimed });
    // Notes and words: notes at the time they were written (journal entries only as "journal entry"); Claude's summaries
    var nw = [], nu = [];
    (raw.notes || []).filter(function (n) { return String(n.date).slice(0, 10) === date && !n.archivedAt; }).forEach(function (n) {
      var j = TL.isJournal(n), label = j ? "journal entry" : (n.title || "note"), s = minOf(n.createdAt || n.created_at, date);
      if (s == null && n.timeOfDay) s = hhmm(n.timeOfDay);
      var it = { kind: "station", s: s, title: label, short: j ? "journal entry" : "note", /* a title only on hover or focus */ detail: (s != null ? clk(s) + " · " : "") + (j ? "journal entry (its text stays private)" : (n.noteType || "note")), pillar: "spirit", open: { note: n.id } };
      if (s == null) { it.kind = "chip"; nu.push(it); } else nw.push(it);
    });
    (raw.summaries || []).filter(function (c) { return String(c.date).slice(0, 10) === date && !c.archived_at; }).forEach(function (c) {
      var s = minOf(c.created_at, date), n = (c.cards || []).length;
      if (s == null || s < from || s > 1440) return;
      nw.push({ kind: "station", s: s, title: "Conversation with Claude", short: "Claude", detail: clk(s) + " · saved from " + (c.source === "voice" ? "voice" : "chat") + (n ? " · " + n + (n === 1 ? " card" : " cards") : "") + ((c.summary || []).length ? " · " + c.summary.length + " points" : ""), pillar: "spirit", chat: true, open: { overview: true } });
    });
    // V2.9.3: the day-summary cards Claude saved with a time, at that time, in their pillar's colour (a span when it has an
    // end). Cards without a time are not placed: no time is ever made up. Click one to open it in the Day summary.
    var DY = window.PPDay, sc = [];
    if (DY && DY.cardTimes) (raw.summaries || []).filter(function (c) { return String(c.date).slice(0, 10) === date && !c.archived_at; }).forEach(function (c) {
      (Array.isArray(c.cards) ? c.cards : []).forEach(function (k) {
        if (!k || (!k.title && !k.summary)) return; var tt = DY.cardTimes(k.time, k.time_end); if (!tt.time) return;
        var s = hhmm(tt.time), e = tt.time_end ? hhmm(tt.time_end) : null, col = DY.cardColour(k, c.topics).pillar, nm = col === "time" ? "Time and Place" : DY.pillarName(col);
        if (e != null && e <= s) e += 1440;
        var it = { kind: e != null ? "block" : "station", s: s, title: String(k.title || "From our conversation"), short: String(k.title || ""), detail: tt.time + (tt.time_end ? "–" + tt.time_end : "") + " · " + nm + " · from the day summary", c: "var(--pc-" + col + ")", done: true, open: { card: DY.cardId(k) } };
        if (e != null) it.e = e; sc.push(it);
      });
    });
    if (sc.length) lanes.push({ key: "summary", label: "Day summary", pillar: "spirit", c: "var(--pc-spirit)", note: sc.length + (sc.length === 1 ? " card" : " cards"), items: sc.sort(function (a, b) { return a.s - b.s; }) });
    if (nw.length || nu.length) lanes.push({ key: "notes", label: "Notes and words", pillar: "spirit", items: nw, untimed: nu });
    // Things: tasks done (at their done time), events (start → end), in their pillar colours
    var th = [], tu = [], P = window.PPPillars;
    var pil = function (x) { var k = x.pillar || (P && P.parse ? P.parse(x.area || x.category) : null); return k === "planner" ? "admin" : k || "admin"; };
    (raw.doneToday || []).forEach(function (a) { var s = minOf(a.done_at, date); if (s == null || s < 0) return; th.push({ kind: "station", s: s, title: a.title, short: a.title, detail: "done at " + clk(s) + (a.assumed ? " (time assumed)" : ""), pillar: pil(a), done: true, open: { task: a.id } }); });
    var doneIds = {}; (raw.doneToday || []).forEach(function (a) { doneIds[a.id] = 1; });
    (raw.occ || []).filter(function (x) { return x.date === date; }).forEach(function (x) {
      var p = pil(x);
      if (x.kind === "event" || (x.kind !== "task" && x.time)) {
        var s = hhmm(x.time);
        if (s == null) { tu.push({ kind: "chip", title: x.title, short: x.title, detail: "event, all day", pillar: p, open: { event: x.id } }); return; }
        th.push({ kind: "block", s: s, e: s + (+x.dur || 30), title: x.title, short: x.title, detail: clk(s) + "–" + clk(s + (+x.dur || 30)) + " · event", pillar: p, open: { event: x.id } }); return;
      }
      if (x.done && !doneIds[x.id]) tu.push({ kind: "chip", title: x.title, short: "✓ " + x.title, detail: "done (no time recorded)", pillar: p, open: { task: x.id } });
    });
    if (th.length || tu.length) lanes.push({ key: "things", label: "Things", pillar: "admin", items: th, untimed: tu });
    // Money: banks give a date, not a time: the day's transactions sit on the day line
    var tx = (raw.transactions || []).filter(function (t) { return String(t.date).slice(0, 10) === date && !t.internal && t.kind !== "internal"; });
    if (tx.length) lanes.push({ key: "money", label: "Money", pillar: "money", items: [], untimed: tx.map(function (t) { return { kind: "chip", title: t.counterparty || t.purpose || "Transaction", amount: +t.amount, short: t.counterparty || t.purpose || "Transaction", detail: (t.category || "uncategorised") + " · the bank gives no time", pillar: "money", open: { pillar: "money" } }; }), note: "no times from the bank" });
    var now = o.today === date && o.nowMin != null ? o.nowMin : null;
    return { date: date, from: from, to: to, now: now, lanes: lanes };
  };

  /* ---- drawing ---- */
  var ZOOMS = [1, 2, 4, 8];
  TL.html = function (M, o) {
    o = o || {}; var z = ZOOMS[o.zoom || 0] || 1, span = M.to - M.from;
    var X = function (m) { return Math.max(0, Math.min(100, (m - M.from) / span * 100)); };
    var W = function (s, e) { return Math.max(0.25, X(e) - X(s)); };
    var money = o.money || function (v) { return String(v); };
    if (!M.lanes.length) return "";
    var ticks = "", step = z >= 4 ? 60 : z >= 2 ? 120 : 180;
    // the evening before: a first tick at the axis start when it is not on the step (the midnight line marks the day)
    if (M.from < 0 && M.from % step !== 0 && Math.ceil(M.from / step) * step - M.from >= step / 2) ticks += '<span class="tl-tick" style="left:0%"><i>' + clk(M.from) + "</i></span>";
    for (var t = Math.ceil(M.from / step) * step; t < M.to; t += step) ticks += '<span class="tl-tick" style="left:' + X(t).toFixed(3) + '%"><i>' + clk(t) + (t < 0 ? "<small> (eve)</small>" : "") + "</i></span>";
    var midnight = M.from < 0 ? '<span class="tl-mid" style="left:' + X(0).toFixed(3) + '%" aria-hidden="true"></span>' : "";
    var nowL = M.now != null ? '<span class="tl-now" style="left:' + X(M.now).toFixed(3) + '%"><i>now</i></span>' : "";
    var id = 0, body = "";
    M.lanes.forEach(function (ln) {
      var col = ln.c || "var(--area-" + (ln.pillar === "admin" ? "admin" : ln.pillar) + ")";
      var lab = '<div class="tl-lab" style="--c:' + col + '"><b>' + esc(ln.label) + "</b>" + (ln.note ? "<small>" + esc(ln.note) + "</small>" : "") + "</div>";
      var row = "";
      ln.items.forEach(function (it) {
        var c = it.c || (it.pillar ? "var(--area-" + it.pillar + ")" : col), aria = esc(ln.label + ": " + it.title + (it.detail ? ", " + it.detail : "")), data = openAttr(it.open), k = "tl" + (id++);
        if (it.kind === "series") {
          var pts = it.pts.filter(function (p) { return p.m >= M.from && p.m <= M.to; });
          if (pts.length < 2) return;
          var poly = pts.map(function (p) { return X(p.m).toFixed(2) + "," + (100 - p.v / it.max * 100).toFixed(1); }).join(" ");
          var bands = it.level ? '<rect class="bd b-rest" x="0" y="75" width="100" height="25"/><rect class="bd b-low" x="0" y="50" width="100" height="25"/><rect class="bd b-medium" x="0" y="25" width="100" height="25"/><rect class="bd b-high" x="0" y="0" width="100" height="25"/>' : "";
          var segs = it.level ? pts.slice(1).map(function (p, i) { var a = pts[i], lv = TL.STRESS((a.v + p.v) / 2); return '<line class="lv-' + lv + '" x1="' + X(a.m).toFixed(2) + '" y1="' + (100 - a.v).toFixed(1) + '" x2="' + X(p.m).toFixed(2) + '" y2="' + (100 - p.v).toFixed(1) + '"/>'; }).join("") : '<polyline points="' + poly + '"/>';
          row += '<button type="button" class="tl-it tl-ser' + (it.thin ? " thin" : "") + '" id="' + k + '" style="left:0;width:100%;--c:' + c + '" aria-label="' + aria + '" data-tip="' + esc(it.title + (it.detail ? " · " + it.detail : "")) + '"' + data + '><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">' + bands + (it.level || it.thin ? "" : '<polygon class="area" points="' + X(pts[0].m).toFixed(2) + ",100 " + poly + " " + X(pts[pts.length - 1].m).toFixed(2) + ',100"/>') + segs + "</svg></button>";
          return;
        }
        var s = it.s, e = it.e != null ? it.e : null;
        if (it.kind === "station") row += '<button type="button" class="tl-it tl-st' + (it.chat ? " chat" : "") + (it.done ? " done" : "") + '" id="' + k + '" style="left:' + X(s).toFixed(3) + '%;--c:' + c + '" aria-label="' + aria + '" data-tip="' + esc(it.title + " · " + it.detail) + '"' + data + '><i aria-hidden="true"></i></button>';
        else if (it.kind === "trip") {
          var md = window.PPDayMap ? window.PPDayMap.mode(it.mode) : { c: "#7A7468", dash: null };
          row += '<button type="button" class="tl-it tl-trip m-' + esc(it.mode || "move") + '" id="' + k + '" data-pk="' + it.pk + '" style="left:' + X(s).toFixed(3) + "%;width:" + W(s, e).toFixed(3) + "%;--mc:" + md.c + '" aria-label="' + aria + '" data-tip="' + esc(it.detail) + '"><i class="ln" aria-hidden="true"></i>' + (window.PPDayMap ? '<span class="ti">' + window.PPDayMap.icon(it.mode, 12) + "</span>" : "") + "</button>";
        }
        else if (it.kind === "gap") row += '<span class="tl-it tl-gap" id="' + k + '" style="left:' + X(s).toFixed(3) + "%;width:" + W(s, e).toFixed(3) + '%" role="img" aria-label="' + esc(it.title + ", " + it.detail) + '" data-tip="' + esc(it.title + " · " + it.detail) + '"><span class="tx">no location data</span></span>';
        else if (it.kind === "stay") row += '<button type="button" class="tl-it tl-stay p-' + it.place + (it.unknown ? " unk" : "") + (it.liked ? " liked" : "") + '" id="' + k + '" data-pk="' + it.pk + '" style="left:' + X(s).toFixed(3) + "%;width:" + W(s, e).toFixed(3) + '%" aria-label="' + aria + '" data-tip="' + esc(it.title + (it.liked ? " ★" : "") + " · " + it.detail) + '"><span class="tx">' + (it.liked ? "★ " : "") + esc(it.title) + "</span></button>";
        else row += '<button type="button" class="tl-it tl-bl' + (it.kind === "band" ? " band lv-" + esc(it.level || "") : "") + (it.unknown ? " unk" : "") + '" id="' + k + '" style="left:' + X(s).toFixed(3) + "%;width:" + W(s, e).toFixed(3) + "%;--c:" + c + '" aria-label="' + aria + '" data-tip="' + esc(it.title + " · " + it.detail) + '"' + data + ">" +
          (it.stages ? '<span class="stg" aria-hidden="true">' + it.stages.map(function (g) { return '<i class="s-' + g.k + '" style="flex:' + g.v.toFixed(3) + '"></i>'; }).join("") + "</span>" : "") + '<span class="tx">' + esc(it.short || it.title) + "</span></button>";
      });
      var un = (ln.untimed || []).map(function (it) {
        var c = it.pillar ? "var(--area-" + it.pillar + ")" : col, amt = it.amount != null ? " " + money(it.amount) : "", k = "tl" + (id++);
        return '<button type="button" class="tl-chip" id="' + k + '" style="--c:' + c + '" aria-label="' + esc(ln.label + ": " + it.title + (it.amount != null ? (o.hide ? ", amount hidden" : ", " + it.amount) : "") + ", " + it.detail) + '" data-tip="' + esc(it.title + " · " + it.detail) + '"' + openAttr(it.open) + ">" + esc(it.short) + amt + "</button>";
      }).join("");
      body += '<div class="tl-row" data-lane="' + ln.key + '" style="--c:' + col + '">' + lab + '<div class="tl-cell"><div class="tl-track' + (row ? "" : " empty") + '">' + row + "</div>" + (un ? '<div class="tl-un">' + (ln.items.length ? '<span class="tl-unl">no time:</span>' : "") + un + "</div>" : "") + "</div></div>";
    });
    return '<section class="tl" aria-label="The day hour by hour"><div class="tl-head"><h2>The day, hour by hour</h2><span class="tl-zoom" role="group" aria-label="Zoom"><button type="button" class="btn sm" data-tlzoom="-1" aria-label="Zoom out"' + (z === 1 ? " disabled" : "") + '>−</button><span class="tl-zl">' + (z === 1 ? "whole day" : Math.round(24 / z) + " h") + '</span><button type="button" class="btn sm" data-tlzoom="1" aria-label="Zoom in"' + (z === 8 ? " disabled" : "") + ">+</button></span></div>" +
      '<div class="tl-scroll" tabindex="0" aria-label="Timeline, scroll sideways"><div class="tl-inner" style="--z:' + z + '" data-from="' + M.from + '" data-to="' + M.to + '" data-day0="' + (o.day0 || "") + '">' +
      '<div class="tl-grid" aria-hidden="true">' + ticks + midnight + nowL + "</div>" +
      '<div class="tl-row ax"><div class="tl-lab ax"></div><div class="tl-cell"></div></div>' + body + "</div></div>" +
      legend(M) + '<div class="tl-tip" role="tooltip" hidden></div></section>';
  };
  /* the legend: the place colours and the trip modes that occur this day */
  function legend(M) {
    var pl = M.lanes.filter(function (l) { return l.key === "places"; })[0]; if (!pl || !window.PPDayMap) return "";
    var modes = [], kinds = {}; pl.items.forEach(function (it) { if (it.kind === "trip" && modes.indexOf(it.mode) < 0) modes.push(it.mode); if (it.kind === "stay") kinds[it.place] = 1; });
    var sw = function (k, t) { return '<span class="lg"><i class="sw p-' + k + '"></i>' + t + "</span>"; };
    return '<p class="tl-legend" aria-label="Legend">' + (kinds.home ? sw("home", "Home") : "") + (kinds.work ? sw("work", "Work") : "") + (kinds.sport ? sw("sport", "sport / workout") : "") + (kinds.other ? sw("other", "other places") : "") +
      modes.map(function (m) { var md = window.PPDayMap.mode(m); return '<span class="lg" style="--mc:' + md.c + '"><i class="ml m-' + esc(m) + '"></i>' + window.PPDayMap.icon(m, 12) + esc(md.label) + "</span>"; }).join("") + "</p>";
  }
  function openAttr(op) {
    if (!op) return "";
    if (op.place) return ' data-tlplace="' + esc(op.place.join("|")) + '"';
    if (op.note) return ' data-tlnote="' + esc(op.note) + '"';
    if (op.workout) return ' data-tlworkout="' + esc(op.workout) + '"';
    if (op.task) return ' data-tltask="' + esc(op.task) + '"';
    if (op.event) return ' data-tlevent="' + esc(op.event) + '"';
    if (op.card) return ' data-tlcard="' + esc(op.card) + '"';
    if (op.overview) return ' data-tlov="1"';
    if (op.pillar) return ' data-pillar="' + esc(op.pillar) + '"';
    return "";
  }
})();
