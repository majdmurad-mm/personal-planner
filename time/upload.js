/* PPTimelineUpload (Planner V2.8): the "Upload Timeline export" button on Places (and in Settings › Location).
   The owner picks or drops the export from the Google Maps app (JSON, or zipped), an older Takeout export, the CSV
   bundle of the first import, or a GPX track. Everything is read and parsed HERE, in the browser: the file is never
   uploaded or stored, never logged, and no coordinates go into a URL. Only the new rows are written, through the
   owner's own signed-in session (row-level security: owner only).
   Steps: read (PPZip) → parse (PPTimeline.parse) → what the planner already has (imported days; on the merge days the
   saved points, stays and trips) → PPTimeline.plan → insert → HOME / WORK → saved places when none is near → the
   caller's afterImport (the Time page's trip finder, which proposes new trips on the Life timeline) → summary, and
   sync_status (service timeline) remembers the last import and how far it reaches. */
(function (g) {
  "use strict";
  var U = {};
  var WANT = /\.(json|csv|gpx)$/i;
  // GPX tracks: <trkpt>/<wpt> with a <time>
  U.gpx = function (text) {
    var out = { points: [], visits: [], trips: [], frequent: [], formats: { gpx: 1 } };
    var doc = new DOMParser().parseFromString(text, "application/xml");
    if (!doc || doc.querySelector("parsererror")) return out;
    doc.querySelectorAll("trkpt, wpt").forEach(function (pt) {
      var lat = parseFloat(pt.getAttribute("lat")), lng = parseFloat(pt.getAttribute("lon")), t = pt.querySelector("time");
      if (isNaN(lat) || isNaN(lng) || !t) return;
      var iso = new Date(t.textContent.trim()); if (isNaN(iso.getTime())) return;
      out.points.push({ recorded_at: iso.toISOString(), lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6, source: "import" });
    });
    out.points.sort(function (a, b) { return a.recorded_at < b.recorded_at ? -1 : 1; });
    return out;
  };
  async function all(q) {
    var out = [], from = 0;
    for (;;) { var r = await q(from, from + 999); if (r.error) throw new Error(r.error.message); out = out.concat(r.data || []); if (!r.data || r.data.length < 1000) return out; from += 1000; }
  }
  var dayStartIso = function (d) { return new Date(new Date(d + "T00:00:00Z").getTime() - 2 * 3600000).toISOString(); };   // a little before Berlin midnight
  var dayEndIso = function (d) { return new Date(new Date(d + "T23:59:59Z").getTime() + 2 * 3600000).toISOString(); };

  /* V2.9.9: a failed upload is remembered (sync_status.timeline: last_failed_at, the reason in plain words), so Places and
     Settings › Health check can say what went wrong instead of nothing */
  U.runSafe = async function (files, ctx) {
    try { return await U.run(files, ctx); }
    catch (e) {
      var msg = String((e && e.message) || e || "unknown").slice(0, 300);
      if (!ctx.dryRun && ctx.sb && ctx.userId) { try { var cur = await ctx.sb.from("sync_status").select("fail_streak").eq("service", "timeline").maybeSingle(); await ctx.sb.from("sync_status").upsert({ user_id: ctx.userId, service: "timeline", last_attempt_at: new Date().toISOString(), last_failed_at: new Date().toISOString(), reason: "Upload failed: " + msg, reason_code: "other", fail_streak: ((cur.data && cur.data.fail_streak) || 0) + 1, updated_at: new Date().toISOString() }, { onConflict: "user_id,service" }); } catch (x) { /* best effort */ } }
      throw e;
    }
  };
  U.run = async function (files, ctx) {
    var T = g.PPTimeline, Z = g.PPZip, sb = ctx.sb, say = ctx.onProgress || function () {};
    if (!files || !files.length) throw new Error("Choose the export file first.");
    say("Reading the file…");
    var texts = await Z.readAll(files, WANT);
    if (!texts.length) throw new Error("No Timeline file found in that upload (expected a .json, a zip with JSON or CSV files, or a .gpx).");
    var gpx = texts.filter(function (f) { return /\.gpx$/i.test(f.name); }), rest = texts.filter(function (f) { return !/\.gpx$/i.test(f.name); });
    var h = T.parse(rest);
    gpx.forEach(function (f) { var x = U.gpx(f.text); h.points = h.points.concat(x.points); h.formats.gpx = (h.formats.gpx || 0) + 1; });
    texts = null;   // the raw text is dropped as soon as it is parsed
    if (!h.points.length && !h.visits.length && !h.trips.length) throw new Error("That file holds no location history the planner can read.");
    var span = T.days(h);
    say("Checking what the planner already has…");
    // days that already have imported data: stays (all of them, few thousand) + the newest imported point
    var oldVisits = await all(function (a, b) { return sb.from("location_visits").select("start_time,lat,lng,source").is("archived_at", null).order("start_time").range(a, b); });
    // V2.9.9: days that already have imported POINTS count as imported too (a day with points but no stays was read
    // as new, and a re-upload would have saved its points a second time). One read per 1000 points, times only.
    var impPts = await all(function (a, b) { return sb.from("gps_pings").select("recorded_at").eq("source", "import").order("recorded_at").range(a, b); });
    var imported = {}; oldVisits.forEach(function (v) { if (v.source === "import") imported[T.day(v.start_time)] = 1; });
    impPts.forEach(function (p) { imported[T.day(p.recorded_at)] = 1; }); impPts = null;
    var have = { importedDays: Object.keys(imported).sort() };
    var win = T.mergeWindow(h, have);
    if (win.length) {
      var from = dayStartIso(win[0]), to = dayEndIso(win[win.length - 1]);
      var winSet = {}; win.forEach(function (d) { winSet[d] = 1; });
      var pts = await all(function (a, b) { return sb.from("gps_pings").select("recorded_at,lat,lng,source").gte("recorded_at", from).lte("recorded_at", to).order("recorded_at").range(a, b); });
      var trs = await all(function (a, b) { return sb.from("location_trips").select("start_time").gte("start_time", from).lte("start_time", to).order("start_time").range(a, b); });
      have.points = pts.filter(function (p) { return winSet[T.day(p.recorded_at)]; });
      have.liveDays = Object.keys(pts.reduce(function (m, p) { if (p.source !== "import") m[T.day(p.recorded_at)] = 1; return m; }, {}));
      have.visits = oldVisits.filter(function (v) { return v.start_time >= from && v.start_time <= to; });
      have.trips = trs;
    }
    var plan = T.plan(h, have);
    var total = plan.points.length + plan.visits.length + plan.trips.length, done = 0;
    if (ctx.dryRun) return { dryRun: true, summary: T.summary(plan, { places: 0, trips: 0 }), plan: { newDays: plan.newDays.length, points: plan.points.length, visits: plan.visits.length, trips: plan.trips.length, skippedDays: plan.skippedDays, duplicates: plan.duplicates, mergeDays: plan.mergeDays.length }, formats: h.formats || null, span: span };
    var step = function () { say("Saving " + Math.min(done, total) + " of " + total + "…"); };
    for (var i = 0; i < plan.points.length; i += 1000) {
      var r = await sb.from("gps_pings").insert(plan.points.slice(i, i + 1000)); if (r.error) throw new Error("Saving points failed: " + r.error.message);
      done += Math.min(1000, plan.points.length - i); step();
    }
    var uid = ctx.userId;
    var up = async function (table, rows) {
      for (var j = 0; j < rows.length; j += 500) {
        var rr = await sb.from(table).upsert(rows.slice(j, j + 500).map(function (x) { return Object.assign({ user_id: uid }, x); }), { onConflict: "user_id,start_time", ignoreDuplicates: true });
        if (rr.error) throw new Error("Saving " + table.replace("location_", "") + " failed: " + rr.error.message);
        done += Math.min(500, rows.length - j); step();
      }
    };
    await up("location_visits", plan.visits);
    await up("location_trips", plan.trips);
    // new places: spots of the new stays that no earlier stay or saved place is near (150 m)
    var pois = (await sb.from("points_of_interest").select("id,name,lat,lng").is("archived_at", null)).data || [];
    var known = oldVisits.concat(pois), spots = [];
    plan.visits.forEach(function (v) {
      if (known.some(function (k) { return T.dist(v.lat, v.lng, +k.lat, +k.lng) <= 150; })) return;
      if (spots.some(function (s) { return T.dist(v.lat, v.lng, s.lat, s.lng) <= 150; })) return;
      spots.push({ lat: v.lat, lng: v.lng });
    });
    // HOME / WORK from Google's frequent places become saved places when none is within 150 m (as the first import)
    var made = 0;
    for (var f = 0; f < h.frequent.length; f++) {
      var fp = h.frequent[f]; if (fp.label !== "HOME" && fp.label !== "WORK") continue;
      if (pois.some(function (p) { return T.dist(fp.lat, fp.lng, +p.lat, +p.lng) <= 150; })) continue;
      var name = fp.label === "HOME" ? "Home" : "Work";
      var ins = await sb.from("points_of_interest").insert({ name: name, lat: fp.lat, lng: fp.lng, notes: "From a Google Timeline upload (V2.8)" }).select("id,name,lat,lng").single();
      if (!ins.error) { pois.push(ins.data); made++; }
    }
    // trips: the Time page's trip finder proposes the new ones on the Life timeline (like the first 14)
    var trips = null;
    if (ctx.afterImport && total) { say("Looking for new trips…"); try { var a = await ctx.afterImport(); trips = a && a.trips != null ? a.trips : null; } catch (e) { trips = null; } }
    var summary = T.summary(plan, { places: spots.length + made, trips: trips == null ? 0 : trips });
    // V2.9.6 (DECISIONS "Google export wins"): the export is the final record for the days it covers. Live stays kept
    // from OwnTracks for that period (location_visits source live) are archived, not deleted; live points of that
    // period are no longer shown or counted (PPPlaces lets the import win). The reply says how many were replaced.
    var replaced = 0, coverText = null;
    if (span.first && span.last) {
      var cFrom = dayStartIso(span.first), cTo = dayEndIso(span.last), P = g.PPPlaces;
      try {
        var kept = await all(function (a, b) { return sb.from("location_visits").select("id,start_time,end_time,lat,lng,source").eq("source", "live").is("archived_at", null).gte("start_time", cFrom).lte("start_time", cTo).order("start_time").range(a, b); });
        var livePts = await all(function (a, b) { return sb.from("gps_pings").select("recorded_at,lat,lng,source,last_seen_at").neq("source", "import").gte("recorded_at", cFrom).lte("recorded_at", cTo).order("recorded_at").range(a, b); });
        var liveStays = P && livePts.length ? P.group(livePts, { now: Date.parse(cTo) }).stays.length : 0;
        replaced = kept.length + liveStays;
        for (var k = 0; k < kept.length; k += 200) {
          var ar = await sb.from("location_visits").update({ archived_at: new Date().toISOString() }).in("id", kept.slice(k, k + 200).map(function (x) { return x.id; })).eq("source", "live");
          if (ar.error) break;
        }
      } catch (e) { /* the import itself is saved; nothing is counted twice anyway (PPPlaces lets the import win) */ }
      var fmt = function (d) { return new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }); };
      coverText = "Google export covers " + fmt(span.first) + " – " + fmt(span.last) + "; " + replaced + " OwnTracks " + (replaced === 1 ? "stay" : "stays") + " in that period replaced";
      summary = coverText + ". " + summary;
    }
    // remember the import: when, and how far the history now reaches (dates and counts only)
    try {
      var cur = await sb.from("sync_status").select("detail").eq("service", "timeline").maybeSingle();
      var was = (cur.data && cur.data.detail) || {};
      var coversTo = [was.covers_to, span.last].filter(Boolean).sort().pop(), coversFrom = [was.covers_from, span.first].filter(Boolean).sort()[0];
      var su = await sb.from("sync_status").upsert({ user_id: uid, service: "timeline", last_ok_at: new Date().toISOString(), last_attempt_at: new Date().toISOString(), fail_streak: 0, reason: null, reason_code: null,
        last_days: plan.newDays.length, detail: { covers_from: coversFrom, covers_to: coversTo, new_days: plan.newDays.length, points: plan.points.length, stays: plan.visits.length, trips_found: trips, skipped_days: plan.skippedDays, summary: summary, export_from: span.first, export_to: span.last, live_replaced: replaced, cover_text: coverText },
        updated_at: new Date().toISOString() }, { onConflict: "user_id,service" });
      if (su && su.error && g.console) console.warn("Timeline: the import is saved, but its date was not recorded: " + su.error.message);   // V2.9.9: never silent
    } catch (e) { /* the import itself is saved */ }
    return { summary: summary, plan: { newDays: plan.newDays.length, points: plan.points.length, visits: plan.visits.length, trips: plan.trips.length, skippedDays: plan.skippedDays, duplicates: plan.duplicates }, coversTo: span.last };
  };

  // the Timeline upload dialog (Places and map, the Places view, Settings › Location)
  U.open = function (ctx) {
    return U.dialog({ title: "Upload Timeline export", accept: ".json,.zip,.csv,.gpx,application/json,application/zip", lastText: ctx.lastText,
      intro: 'On the phone: Google Maps › your profile › <b>Your Timeline</b> › ⋮ › <b>Location and privacy settings</b> › <b>Export Timeline data</b>. Pick that file here (JSON, or zipped). Older Takeout exports and GPX tracks work too.',
      note: "The file is read in this browser and never stored. Only days and points the planner does not have yet are added.",
      run: function (files, say) { return U.runSafe(files, Object.assign({}, ctx, { onProgress: say })); }, onDone: ctx.onDone });
  };
  // a small upload dialog with a file picker (phone and desktop) and a drop zone (desktop): opts = { title, intro,
  // note, accept, lastText, run(files, say) -> { summary }, onDone(result) }
  U.dialog = function (ctx) {
    var host = document.createElement("div");
    host.className = "pp-upload-dlg";
    host.setAttribute("role", "dialog"); host.setAttribute("aria-modal", "true"); host.setAttribute("aria-label", ctx.title);
    var escH = function (s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
    host.innerHTML = '<div class="pud-card"><h2>' + escH(ctx.title) + '</h2>' +
      '<p>' + ctx.intro + '</p>' +
      '<p class="pud-note">' + escH(ctx.note) + '</p>' +
      '<label class="pud-drop" tabindex="0"><input type="file" accept="' + escH(ctx.accept) + '" multiple hidden><span>Choose a file, or drop it here</span></label>' +
      '<p class="pud-status" role="status" aria-live="polite">' + escH(ctx.lastText || "") + '</p>' +
      '<div class="pud-actions"><button type="button" class="pud-close">Close</button></div></div>';
    if (!document.getElementById("ppUploadCss")) {
      var st = document.createElement("style"); st.id = "ppUploadCss";
      st.textContent = ".pp-upload-dlg{position:fixed;inset:0;z-index:9999;background:rgba(10,10,14,.55);display:flex;align-items:center;justify-content:center;padding:16px}" +
        ".pud-card{background:var(--panel,#fff);color:var(--text,#111);border:1px solid var(--border,#ccc);border-radius:12px;max-width:520px;width:100%;padding:20px 22px;font:14px/1.5 system-ui,sans-serif;box-shadow:0 12px 40px rgba(0,0,0,.35)}" +
        ".pud-card h2{margin:0 0 8px;font-size:18px}.pud-note{opacity:.75;font-size:13px}" +
        ".pud-drop{display:flex;align-items:center;justify-content:center;min-height:96px;border:2px dashed var(--border,#999);border-radius:10px;cursor:pointer;margin:12px 0;text-align:center;padding:12px}" +
        ".pud-drop.over,.pud-drop:focus-visible{border-color:var(--accent,#5b7cfa);outline:none;background:rgba(91,124,250,.08)}" +
        ".pud-status{min-height:1.5em;font-weight:500}.pud-actions{display:flex;justify-content:flex-end}" +
        ".pud-close{font:inherit;padding:6px 14px;border-radius:8px;border:1px solid var(--border,#999);background:transparent;color:inherit;cursor:pointer}";
      document.head.appendChild(st);
    }
    document.body.appendChild(host);
    var input = host.querySelector("input"), drop = host.querySelector(".pud-drop"), status = host.querySelector(".pud-status"), busy = false;
    var close = function () { if (!busy) host.remove(); };
    host.querySelector(".pud-close").addEventListener("click", close);
    host.addEventListener("click", function (e) { if (e.target === host) close(); });
    host.addEventListener("keydown", function (e) { if (e.key === "Escape") close(); if ((e.key === "Enter" || e.key === " ") && e.target === drop) { e.preventDefault(); input.click(); } });
    var go = async function (files) {
      if (busy || !files || !files.length) return;
      busy = true; drop.style.pointerEvents = "none";
      try {
        var res = await ctx.run(files, function (t) { status.textContent = t; });
        status.textContent = res.summary;
        if (ctx.onDone) ctx.onDone(res);
      } catch (e) { status.textContent = (e && e.message) || "The upload did not finish."; }
      busy = false; drop.style.pointerEvents = "";
    };
    input.addEventListener("change", function () { var f = input.files; go(f ? [].slice.call(f) : []); input.value = ""; });
    ["dragenter", "dragover"].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add("over"); }); });
    ["dragleave", "drop"].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove("over"); }); });
    drop.addEventListener("drop", function (e) { go(e.dataTransfer && e.dataTransfer.files ? [].slice.call(e.dataTransfer.files) : []); });
    setTimeout(function () { drop.focus(); }, 30);
    return host;
  };
  g.PPTimelineUpload = U;
})(typeof globalThis !== "undefined" ? globalThis : this);
