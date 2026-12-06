/* People page, part 4: the page itself. Mounted by the planner into a shadow root, on the shared look
   (shared/ui/tokens.css + components.css, class "ppui", People blue as the accent). Three views:
   Constellation (the live map), Tree and Table; the right panel (signals, or one person) sits beside all three.
   The planner owns the people rows (saved through opts.savePerson); this file owns person_situations,
   person_links, person_profile_notes and person_band_history, and writes each person's daily connection score.
   Nothing is ever deleted from here: notes, links, photos and people are archived and can come back. */
(function () {
  "use strict";
  var SRC = document.currentScript && document.currentScript.src || "", BASE = SRC.replace(/[^\/]*$/, ""), VER = (SRC.match(/[?&]v=([^&]+)/) || [])[1] || "1";
  var C = window.PPPeopleCore, K = window.PPPeopleSky, T = window.PPPeopleTree, TB = window.PPPeopleTable, SC = window.PPPeopleScore, esc = K.esc, av = K.av, BANDS = C.BANDS, QL = C.QL, EN = C.EN;
  var S = { opts: null, root: null, pp: null, M: null, raw: null, sits: [], links: [], profile: [], history: [], moments: [], photos: {}, photoFor: {}, profReady: null, loadedFor: null, sitsReady: false, sample: false, view: "sky", persisted: {},
    st: { sel: null, hov: null, showConn: false, flt: {}, group: "", band: "", quality: "", q: "", narrow: false, all: false, sort: { k: "band", dir: 1 } }, open: null, crop: null };
  var Z = { box: { sky: null, tree: null }, ptrs: {}, n: 0, moved: false };   // zoom: the current viewBox per view (null = fit)
  function $(sel) { return S.root.querySelector(sel); }
  function say(msg) { if (S.opts.toast) S.opts.toast(msg); }
  function theme() { if (S.pp) S.pp.dataset.theme = document.documentElement.dataset.theme === "dark" ? "dark" : "light"; }
  var reduced = function () { return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches); };

  /* ---------- shell ---------- */
  function shell() {
    S.pp.innerHTML =
      '<div class="sample" id="sample" hidden><b>SAMPLE</b> · these people are invented. Yours appear here once you are signed in and have added someone.</div>' +
      '<header class="top"><div class="title"><div class="pp-label">People</div><h1 class="pp-title" id="h1"></h1><p class="sub" id="sub"></p></div>' +
      '<div class="pp-tabs views" role="group" aria-label="View"><button class="pp-tab" data-view="sky">Constellation</button><button class="pp-tab" data-view="tree">Tree</button><button class="pp-tab" data-view="table">Table</button></div>' +
      '<button class="pp-btn br primary" id="new">New person</button></header>' +
      '<pp-scorebar pillar="people" class="pe-score"></pp-scorebar>' +   // V2.9.3: the People score bar (shared/scorebar.js)
      '<div class="filters" role="search"><input class="search" id="q" type="search" placeholder="Search a name" aria-label="Search people">' +
      '<button class="pp-chip" data-f="thread" aria-pressed="false">Open thread<span class="n"></span></button><button class="pp-chip" data-f="drift" aria-pressed="false">Drifting<span class="n"></span></button><button class="pp-chip" data-f="tense" aria-pressed="false">Tension<span class="n"></span></button>' +
      '<select class="sel" id="fGroup" aria-label="Group"></select><select class="sel" id="fBand" aria-label="Band"></select><select class="sel" id="fQual" aria-label="Tie"></select>' +
      '<button class="pp-chip tbl-only" data-f="archived" aria-pressed="false">Archived<span class="n"></span></button></div>' +
      '<button class="pill" id="pill" aria-expanded="false"></button>' +
      '<main class="stage"><div class="chart" id="chart"><svg id="sky" viewBox="-520 -520 1040 1040" role="application" aria-roledescription="map" aria-label="Constellation of people around you. Arrow keys move between people, Enter opens one."></svg>' +
      '<div class="legend" id="legend"></div>' +
      '<div class="cornertools"><button class="pp-btn br sm" id="showAll" aria-pressed="false" hidden>Show all</button><button class="pp-btn br sm tree-only" id="famBtn">Family roles</button><button class="pp-btn br sm sky-only" id="conn" aria-pressed="false">Show connections</button>' +
      '<span class="zoom" role="group" aria-label="Zoom"><button class="pp-btn sm icon" id="zOut" aria-label="Zoom out">−</button><button class="pp-btn sm icon" id="zIn" aria-label="Zoom in">+</button><button class="pp-btn br sm" id="zHome" title="Fit everything on screen">Fit</button></span></div></div>' +
      '<div class="tbl" id="tbl" hidden></div>' +
      '<aside class="rail" id="rail" aria-label="Signals and person details"><div class="pulse" id="pulse"></div><div class="panel" id="panel"></div></aside></main>' +
      '<div class="famshade" id="fam" hidden></div><div class="famshade" id="crop" hidden></div><input type="file" id="photoIn" accept="image/*" hidden>';
    $("#legend").innerHTML = '<span><i class="lg-dot"></i>Nearer and brighter = closer</span><span><i class="lg-ml"></i>Strained lately</span><span><i class="lg-ml c"></i>Conflict lately</span><span><i class="lg-thr"></i>Open thread</span><span class="soft">Hover or focus a dot for the name and number</span>';
    $("#fBand").innerHTML = '<option value="">Band</option>' + [1, 2, 3, 4, 5].map(function (c) { return '<option value="' + c + '">' + BANDS[c] + "</option>"; }).join("");
    $("#fQual").innerHTML = '<option value="">Tie</option>' + Object.keys(QL).map(function (q) { return '<option value="' + q + '">' + QL[q] + "</option>"; }).join("");
    S.root.addEventListener("click", onClick); zoomWire($("#sky"));
    var sky = $("#sky");
    sky.addEventListener("pointerover", function (e) { var n = e.target.closest && e.target.closest(".nd"); hover(n ? n.getAttribute("data-id") : null); });
    sky.addEventListener("pointerleave", function () { hover(null); });
    sky.addEventListener("focusin", function (e) { var n = e.target.closest && e.target.closest(".nd"); if (n) hover(n.getAttribute("data-id")); });
    S.root.addEventListener("submit", function (e) {
      if (e.target.dataset && e.target.dataset.closeform) { e.preventDefault(); return saveClose(S.st.sel); }
      var f = e.target, kind = f.dataset && f.dataset.pform; if (!kind) return; e.preventDefault();
      var fd = new FormData(f), who = String(fd.get("who") || "").trim().toLowerCase(), msg = f.querySelector(".msg");
      var hits = S.M.P.filter(function (p) { return !p.archived && p.name.toLowerCase() === who; });
      if (!hits.length) hits = S.M.P.filter(function (p) { return !p.archived && p.name.toLowerCase().indexOf(who) === 0; });
      if (hits.length !== 1) { msg.textContent = hits.length ? "More than one person matches; type the full name." : "Nobody with that name in People."; return; }
      if (kind === "bday") { var d = +fd.get("day"), m = +fd.get("month"); if (!(d >= 1 && d <= 31 && m >= 1 && m <= 12)) { msg.textContent = "Pick a day and a month."; return; } patch(hits[0].id, { birthdayMonth: m, birthdayDay: d }); }
      else addSit(hits[0].id, String(fd.get("text") || "").trim());
    });
    S.root.addEventListener("change", function (e) {
      var t = e.target;
      if (t.id === "photoIn") { var file = t.files && t.files[0]; t.value = ""; if (file) cropOpen(file); return; }
      var k = t.getAttribute && t.getAttribute("data-fam"), id = k && t.getAttribute("data-id"); if (!k) return;
      var p = person(id); if (!p) return;
      if (k === "role") patch(id, { kinRole: t.value || null, kinSide: C.KIN_SIDED[t.value] ? (p.kinSide || null) : null });
      else if (k === "side") patch(id, { kinSide: t.value || null });
      else if (k === "parent") famParent(p, t.value);
    });
    S.root.addEventListener("keydown", onKey);
    $("#q").addEventListener("input", function () { S.st.q = this.value.trim().toLowerCase(); body(S.view === "tree"); if (S.view === "tree") centreOnHit(); });
    [["#fGroup", "group"], ["#fBand", "band"], ["#fQual", "quality"]].forEach(function (f) { $(f[0]).addEventListener("change", function () { S.st[f[1]] = this.value; this.classList.toggle("set", !!this.value); body(); }); });
  }
  function hover(id) { if (S.st.hov === id) return; S.st.hov = id; if (S.view === "sky" && S.M) K.paint($("#sky"), S.M, S.st); }

  /* ---------- keyboard ---------- */
  function onKey(e) {
    var t = e.target, n = t.closest && t.closest(".nd");
    if (S.crop && cropKey(e)) return;
    var ex = t.closest && t.closest("[data-exes],[data-fold],[data-side]");
    if (ex && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); ex.dispatchEvent(new MouseEvent("click", { bubbles: true })); return; }
    if (n && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); select(n.getAttribute("data-id")); return; }
    if (n && S.view === "sky" && /^Arrow/.test(e.key)) { e.preventDefault(); stepFocus(n, e.key); return; }
    if (n && S.view === "sky" && e.key === "Home") { e.preventDefault(); var f0 = firstNode(); if (f0) focusNode(f0); return; }
    if (e.key === "Escape" && S.famOpen) { S.famOpen = false; $("#fam").hidden = true; var fb2 = $("#famBtn"); if (fb2) fb2.focus(); return; }
    if (e.key === "Escape" && (S.open || S.st.sel)) { var back = S.st.sel; if (S.open) { S.open = null; panel(); } else { select(null); refocus(back); } return; }
    if (e.key === "Enter" && t.id === "linkName") { e.preventDefault(); addLink(); }
  }
  function nodes() { return [].slice.call($("#sky").querySelectorAll(".nd")); }
  function xy(g) { var m = /translate\(([-\d.]+),([-\d.]+)\)/.exec(g.getAttribute("transform") || ""); return m ? [+m[1], +m[2]] : [0, 0]; }
  function firstNode() { var ns = nodes(); ns.sort(function (a, b) { var p = xy(a), q = xy(b); return Math.hypot(p[0], p[1]) - Math.hypot(q[0], q[1]); }); return ns[0] || null; }
  function focusNode(g) { nodes().forEach(function (x) { x.setAttribute("tabindex", "-1"); }); g.setAttribute("tabindex", "0"); g.focus(); }
  /* arrow keys: the nearest person in that direction (within 60° of it), on screen terms */
  function stepFocus(g, key) {
    var d = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[key], a = xy(g), best = null, bs = 1e12;
    nodes().forEach(function (o) {
      if (o === g) return; var b = xy(o), dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1, cos = (dx * d[0] + dy * d[1]) / L;
      if (cos < 0.5) return; var s = L * (1 + 2.2 * (1 - cos)); if (s < bs) { bs = s; best = o; }
    });
    if (best) focusNode(best);
  }
  function refocus(id) { var g = id && $("#sky").querySelector('.nd[data-id="' + id + '"]'); if (g && S.view === "sky") focusNode(g); }

  /* ---------- data ---------- */
  // V2.9.1 Family Saturdays: Saturday evenings at the person's home place, from the location history (PPPlaces.saturdays).
  // Gaps are plain dots (no red), a Saturday away on a trip is excused, a Saturday without location data is just empty.
  function satRow(p) {
    S.sat = S.sat || {};
    var c = S.sat[p.id];
    if (c === undefined) { S.sat[p.id] = null; satLoad(p); }
    if (!c) return "";
    if (c.weeks.filter(function (w) { return w.state === "there"; }).length < 2) return "";
    var DOT = { there: "there", away: "away", missed: "gap", unknown: "gap", future: "future" };
    var lab = { there: "there", away: "away on a trip", missed: "", unknown: "", future: "" };
    return '<div class="row fam-sat"><div class="pp-label">Saturday evenings at ' + esc(c.place) + ' <small>' + c.year + "</small></div>" +
      '<div class="sat-dots" role="img" aria-label="' + c.total + " Saturday evenings there this year, streak " + c.streak + '">' +
      c.weeks.map(function (w) { return '<i class="' + DOT[w.state] + '" title="' + C.fmtDay(w.date) + (lab[w.state] ? " · " + lab[w.state] : "") + '"></i>'; }).join("") + "</div>" +
      '<p class="soft">' + c.total + (c.total === 1 ? " Saturday" : " Saturdays") + " this year" + (c.streak > 1 ? " · " + c.streak + " in a row now" : c.streak === 1 ? " · last Saturday too" : "") + (c.away ? " · " + c.away + " away on trips" : "") + "</p></div>";
  }
  // their home: the saved place set as their home, else a saved place named after them ("Sam's place") or after their
  // family role ("Dad's place" for a father: dad, baba, papa, father; mum, mama, mom, mother for a mother)
  var KIN_WORDS = { father: ["dad", "baba", "papa", "father", "vater"], mother: ["mum", "mom", "mama", "mother", "mutter"], grandfather: ["grandpa", "opa", "jiddo"], grandmother: ["grandma", "oma", "teta"] };
  function satPlace(p, places) {
    if (p.homePlaceId) { var own = places.filter(function (x) { return x.id === p.homePlaceId; })[0]; if (own) return own; }
    var first = String(p.name || "").split(" ")[0].toLowerCase(), words = [first].concat(KIN_WORDS[p.kinRole] || []).filter(function (w) { return w && w.length > 1; });
    return places.filter(function (x) { var n = String(x.name || "").toLowerCase(); return words.some(function (w) { return n.indexOf(w) === 0 && /^(['’]s)?(\s|$)/.test(n.slice(w.length)); }) && !/\bold\b|former/.test(n); })[0] || null;
  }
  function satLoad(p) {
    var o = S.opts, today = rawNow().today, year = today.slice(0, 4);
    var need = window.PPPlaces ? Promise.resolve() : new Promise(function (res, rej) { var s = document.createElement("script"); s.src = "supabase/functions/_shared/places.js?v=" + (o.ver || "291"); s.onload = res; s.onerror = rej; document.head.appendChild(s); });
    need.then(function () {
      return Promise.all([o.sb.from("points_of_interest").select("id,name,lat,lng,archived_at").is("archived_at", null).limit(500),
        o.sb.from("location_visits").select("start_time,end_time,lat,lng,archived_at").is("archived_at", null).gte("start_time", year + "-01-01").order("start_time").limit(5000)]);
    }).then(function (r) {
      var pl = satPlace(p, r[0].data || []), vis = r[1].data || []; if (!pl || pl.lat == null) { S.sat[p.id] = false; return; }
      var lastVisit = vis.length ? vis[vis.length - 1].end_time : year + "-01-01T00:00:00Z";
      // live points after the import (OwnTracks): grouped into stays the same way as the Day page
      return o.sb.from("gps_pings").select("recorded_at,lat,lng,source").gt("recorded_at", lastVisit).order("recorded_at").limit(20000).then(function (g) {
        var live = window.PPPlaces.group(g.data || []).stays.map(function (s) { return { start: s.start, end: s.end, lat: s.lat, lng: s.lng }; });
        var res = window.PPPlaces.saturdays(vis.concat(live), pl, year, today);
        S.sat[p.id] = { place: pl.name, year: year, weeks: res.weeks, total: res.total, streak: res.streak, away: res.weeks.filter(function (w) { return w.state === "away"; }).length };
        if (S.st && S.st.sel) panel();
      });
    }).catch(function () { S.sat[p.id] = false; });
  }
  function rawNow() {
    var o = S.opts, ctx = o.ctx ? o.ctx() : {}, today = ctx.today || new Date().toISOString().slice(0, 10);
    S.sample = !o.userId || !(o.people || []).length;
    if (S.sample) {
      if (!S.raw || !S.raw.isSample) { S.raw = C.sample(today); S.raw.isSample = true; S.raw.notesRaw = S.raw.notes.map(function (n) { return { date: n.date, text: n.text, linked_objects: n.people.map(function (id) { return { kind: "person", id: id }; }) }; }); }
      S.raw.photos = S.photos; return S.raw;
    }
    S.raw = { people: o.people, actions: ctx.actions, events: ctx.events, notes: ctx.notes, notesRaw: ctx.notesRaw || [], sits: S.sits, links: S.links, profile: S.profile, history: S.history, moments: S.moments, summaries: S.summaries || [], photos: S.photos, today: today };
    return S.raw;
  }
  function load() {
    var o = S.opts; if (!o.sb || !o.userId || S.loadedFor === o.userId) return;
    S.loadedFor = o.userId;
    var from = C.isoAdd(rawNow().today, -120);
    Promise.all([o.sb.from("person_situations").select("*").is("archived_at", null).order("noted_on", { ascending: false }).limit(5000), o.sb.from("person_links").select("*").is("archived_at", null).limit(5000),
      o.sb.from("person_band_history").select("*").is("archived_at", null).gte("changed_on", from).order("changed_on", { ascending: false }).limit(5000)])
      .then(function (r) {
        if (r[0].error || r[1].error) { console.warn(r[0].error || r[1].error); say("Some People details could not be loaded."); }
        S.sits = r[0].data || []; S.links = r[1].data || []; S.history = r[2].error ? [] : (r[2].data || []); S.sitsReady = !r[0].error; refresh(); photos();
      }).catch(function (e) { console.warn(e); S.loadedFor = null; });
    // V2.7: trips together (milestone_people) and experiences shared (experiences.people), newest first
    Promise.all([o.sb.from("milestone_people").select("milestone_id,person_id,role").is("archived_at", null).limit(5000), o.sb.from("milestones").select("id,title,date,year,month,until,ongoing,kind,line,legacy_table,archived_at").is("archived_at", null).limit(5000), o.sb.from("experiences").select("id,title,date,end_date,type,people,status,archived_at").is("archived_at", null).limit(5000)])
      .then(function (r) {
        var ms = {}; (r[1].data || []).forEach(function (m) { ms[m.id] = m; }); var T2 = {};
        var add = function (pid, x) { (T2[pid] = T2[pid] || []).push(x); };
        (r[0].error ? [] : r[0].data || []).forEach(function (l) { var m = ms[l.milestone_id]; if (!m) return; var d = m.date || (m.year ? m.year + "-" + (m.month ? ("0" + m.month).slice(-2) : "01") + "-01" : null); if (!d) return; add(l.person_id, { kind: m.line === "places.trips" || m.legacy_table === "location" || m.kind === "travel" ? "trip" : "moment", title: m.title, from: String(d).slice(0, 10), to: m.until ? String(m.until).slice(0, 10) : null, role: l.role }); });
        (r[2].error ? [] : r[2].data || []).forEach(function (e) { if (e.status === "planned" || !e.date) return; (e.people || []).forEach(function (pid) { add(pid, { kind: "experience", title: e.title, from: String(e.date).slice(0, 10), to: e.end_date ? String(e.end_date).slice(0, 10) : null, type: e.type }); }); });
        Object.keys(T2).forEach(function (k) { T2[k].sort(function (a, b) { return a.from < b.from ? 1 : -1; }); });
        S.together = T2; if (S.st && S.st.sel) panel();
      }, function () {});
    // person moments (Data pass): private like notes, owner-only rows
    o.sb.from("person_moments").select("*").is("archived_at", null).order("date", { ascending: false }).limit(5000).then(function (r) { if (!r.error) { S.moments = r.data || []; refresh(); } }, function () {});
    // V2.9.2 Mentions: the day summaries, read only, for cards that name someone without a stored moment that day
    o.sb.from("day_summaries").select("id,date,cards,archived_at").is("archived_at", null).order("date", { ascending: false }).limit(1500).then(function (r) { if (!r.error) { S.summaries = r.data || []; S.mmemo = null; refresh(); } }, function () {});
    // profile notes (your view, research)
    o.sb.from("person_profile_notes").select("*").is("archived_at", null).order("noted_on", { ascending: false }).limit(5000).then(function (r) {
      if (r.error) { S.profReady = false; if (S.st && S.st.sel) panel(); return; }
      S.profReady = true; S.profile = r.data || []; refresh();
    }, function () { S.profReady = false; });
  }
  /* photos live in the private bucket people-photos; the page shows them through short-lived signed links */
  function photos() {
    var o = S.opts; if (S.sample || !o.sb || !o.sb.storage) return;
    var want = (o.people || []).filter(function (p) { return p.photoPath && S.photoFor[p.id] !== p.photoPath; });
    if (!want.length) return;
    o.sb.storage.from("people-photos").createSignedUrls(want.map(function (p) { return p.photoPath; }), 3600).then(function (r) {
      if (r.error) { console.warn(r.error); return; }
      (r.data || []).forEach(function (x, i) { if (x && x.signedUrl) { S.photos[want[i].id] = x.signedUrl; S.photoFor[want[i].id] = want[i].photoPath; } });
      refresh();
    }, function (e) { console.warn(e); });
  }
  function person(id) { return S.M && S.M.byId[id]; }
  function rawPerson(id) { return (S.raw.people || []).filter(function (p) { return p.id === id; })[0]; }

  /* Today's score and band for everyone, saved once a day (and again when a pin or a fact changes it).
     Only after the situation notes have loaded, so tone is never worked out from half the signals. */
  function persist() {
    var o = S.opts, M = S.M; if (S.sample || !o.sb || !S.sitsReady || !M) return;
    var today = M.today, todo = M.P.filter(function (p) {
      if (p.archived) return false;
      var key = p.id + "|" + p.sband + "|" + p.score + "|" + today; if (S.persisted[key]) return false;
      return p.saved.scoreOn !== today || p.saved.band !== p.sband || p.saved.bandSince !== p.bandSince || p.saved.score !== p.score;
    });
    if (!todo.length) return;
    todo.forEach(function (p) { S.persisted[p.id + "|" + p.sband + "|" + p.score + "|" + today] = 1; });   // marked before any save, so an overlapping refresh never writes twice
    var chunk = function (i) {
      var part = todo.slice(i, i + 8); if (!part.length) { if (o.onScored) o.onScored(); return; }
      Promise.all(part.map(function (p) {
        var sc = p.sc, row = { connection_score: p.score, score_on: today, band: p.sband, band_since: p.bandSince,
          connection_parts: { tie: sc.parts.tie, tone: sc.parts.tone, contact: sc.parts.contact, tie_type: sc.tieType, mentions_90: sc.mentions90, positive: sc.pos, neutral: sc.neu, strained: sc.neg, days_since: sc.daysSince, v: sc.v } };
        return o.sb.from("people").update(row).eq("id", p.id).then(function (r) {
          if (r.error) throw r.error;
          var rp = rawPerson(p.id); if (rp) { rp.connectionScore = p.score; rp.scoreOn = today; rp.band = p.sband; rp.bandSince = p.bandSince; rp.connectionParts = row.connection_parts; }
          if (o.onScored) o.onScored(p.id, { connectionScore: p.score, scoreOn: today, band: p.sband, bandSince: p.bandSince, connectionParts: row.connection_parts });
          if (p.moved && p.saved.band !== p.sband) {   // the database did not have this move yet: log it once
            var h = { user_id: o.userId, person_id: p.id, from_band: p.moved.from, to_band: p.moved.to, reason: p.moved.reason, changed_on: today, score: p.score };
            return o.sb.from("person_band_history").insert(h).select().single().then(function (x) { if (!x.error && x.data) S.history.unshift(x.data); });
          }
        });
      })).then(function () { chunk(i + 8); }, function (e) { console.warn("people score save", e && e.message); });
    };
    chunk(0);
  }

  /* ---------- render ---------- */
  function refresh(external) {
    S.M = C.build(rawNow()); S.mmemo = null;
    if (S.st.sel && !person(S.st.sel)) S.st.sel = null;
    fullSync();
    var M = S.M, act = M.P.filter(function (p) { return !p.archived; }).length, n = function (f) { return M.on.filter(f).length || ""; };
    $("#sample").hidden = !S.sample;
    $("#h1").textContent = act + (act === 1 ? " person" : " people");
    var close = M.on.filter(function (p) { return p.band <= 2; }).length;
    $("#sub").textContent = close + " in your inner and close bands · " + M.groups.length + (M.groups.length === 1 ? " group" : " groups");
    $('[data-f="thread"] .n').textContent = n(function (p) { return p.threads.length; });
    $('[data-f="drift"] .n').textContent = n(function (p) { return p.drift; });
    $('[data-f="tense"] .n').textContent = n(function (p) { return p.tense; });
    $('[data-f="archived"] .n').textContent = M.P.filter(function (p) { return p.archived; }).length || "";
    var g = $("#fGroup"); g.innerHTML = '<option value="">Group</option>' + M.allGroups.map(function (x) { return '<option value="' + esc(x) + '">' + esc(x) + "</option>"; }).join(""); g.value = S.st.group; if (g.value !== S.st.group) S.st.group = "";
    [].forEach.call(S.root.querySelectorAll(".views button"), function (b) { b.setAttribute("aria-pressed", b.getAttribute("data-view") === S.view); });
    S.pp.setAttribute("data-view", S.view); pulse(); body(true);
    var a = S.root.activeElement, typing = external && a && /TEXTAREA|INPUT|SELECT/.test(a.tagName) && a.closest(".panel");
    if (!typing) panel();
    persist();
  }
  function body(full) {
    var table = S.view === "table";
    if (!table && S.st.flt.archived) { S.st.flt.archived = false; var ab = $('[data-f="archived"]'); if (ab) ab.setAttribute("aria-pressed", "false"); }
    $("#chart").hidden = table; $("#tbl").hidden = !table;
    var sa = $("#showAll"); sa.hidden = !(S.st.narrow && S.view === "sky"); sa.setAttribute("aria-pressed", S.st.all); sa.textContent = S.st.all ? "Inner and close only" : "Show all";
    if (table) { $("#tbl").innerHTML = TB.html(S.M, S.st); return; }
    var svg = $("#sky"), tree = S.view === "tree";
    if (full || svg._tree !== tree) {
      var foc = S.root.activeElement && S.root.activeElement.closest && S.root.activeElement.closest(".nd"), fid = foc && foc.getAttribute("data-id");
      svg._tree = tree; svg.setAttribute("aria-label", tree ? "Family tree and the people around you" : "Constellation of people around you. Arrow keys move between people, Enter opens one.");
      svg.setAttribute("role", tree ? "group" : "application");
      (tree ? T : K).draw(svg, S.M, S.st); setBox(Z.box[S.view]);
      if (tree && !Z.box.tree && !S.treeInit && !S.pp.style.visibility) { S.treeInit = true; var fb = familyBox(svg); if (fb) setBox(fb); }
      if (!tree) { var keep = (fid && svg.querySelector('.nd[data-id="' + fid + '"]')) || (S.st.sel && svg.querySelector('.nd[data-id="' + S.st.sel + '"]')) || firstNode(); if (keep) keep.setAttribute("tabindex", "0"); if (fid && keep) keep.focus(); }
    } else K.paint(svg, S.M, S.st);
  }

  /* search in the tree: centre the first match */
  function centreOnHit() {
    var svg = $("#sky"), hit = svg.querySelector(".nd.hit") || svg.querySelector(".nd.tr:not(.miss)"); if (!hit || !svg._tree || !S.st.q) return;
    var m = /translate\(([-\d.]+),([-\d.]+)\)/.exec(hit.getAttribute("transform") || ""); if (!m) return;
    var cur = (svg.getAttribute("viewBox") || "").split(/\s+/).map(Number), w = cur[2] || 900, h = cur[3] || 600;
    setBox([+m[1] - w / 2, +m[2] - h / 2, w, h]);
  }
  /* ---------- zoom and pan: the SVG viewBox is the camera; Fit shows everything, nothing cut off ---------- */
  function home(svg) {
    if (!svg._tree) { var VB = svg._VB || 540; return [-VB, -VB, 2 * VB, 2 * VB]; }
    var vb = svg._vb || [-500, -300, 1000, 700], r = svg.getBoundingClientRect(), asp = r.width && r.height ? r.height / r.width : .7, pad = 24;
    var bw = vb[2] + 2 * pad, bh = vb[3] + 2 * pad, w = Math.max(bw, bh / asp), hh = w * asp;
    return [vb[0] - pad - (w - bw) / 2, vb[1] - pad - (hh - bh) / 2, w, hh];
  }
  /* the tree's first view: everything when that stays readable, else the family block across the full width (Fit shows everything) */
  function familyBox(svg) {
    var h = home(svg), r = svg.getBoundingClientRect(), f = svg._focus; if (!r.width || !f || r.width / h[2] >= .72) return null;
    var asp = r.height / r.width, pad = 30, w = Math.max(f[2] + 2 * pad, (f[3] + 2 * pad) / asp, r.width / 1.1), hh = w * asp;
    return [f[0] + f[2] / 2 - w / 2, f[1] - pad, w, hh];
  }
  function span(svg, h) { return [h[2] / 10, h[2] * 1.6]; }
  function setBox(b) {
    var svg = $("#sky"), h = home(svg);
    if (b && Math.abs(b[2] - h[2]) < 1 && Math.abs(b[0] - h[0]) < 1 && Math.abs(b[1] - h[1]) < 1) b = null;
    Z.box[S.view] = b; var v = b || h;
    svg.setAttribute("viewBox", v.map(function (n) { return n.toFixed(1); }).join(" "));
    svg.classList.toggle("zoomed", h[2] / v[2] >= 1.6); svg.classList.toggle("zin", !!b);
    var pxw = svg.getBoundingClientRect().width || v[2]; svg.style.setProperty("--tz", svg._tree ? Math.max(1, Math.min(1.35, Math.pow(v[2] / pxw, .5))).toFixed(3) : "1");
    var z = $("#zHome"); if (z) z.disabled = !b;
  }
  function zoomAt(x, y, f) {
    var svg = $("#sky"), h = home(svg), cur = Z.box[S.view] || h, m = svg.getScreenCTM(), lim = span(svg, h); if (!m || !m.a) return;
    f = Math.max(cur[2] / lim[1], Math.min(cur[2] / lim[0], f));
    var px = (x - m.e) / m.a, py = (y - m.f) / m.d;
    setBox([px - (px - cur[0]) / f, py - (py - cur[1]) / f, cur[2] / f, cur[3] / f]);
  }
  function panBy(dx, dy) { var svg = $("#sky"), cur = Z.box[S.view] || home(svg), m = svg.getScreenCTM(); if (m && m.a) setBox([cur[0] - dx / m.a, cur[1] - dy / m.d, cur[2], cur[3]]); }
  function zoomBtn(f) { var r = $("#sky").getBoundingClientRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, f); }
  function zoomWire(svg) {
    svg.addEventListener("wheel", function (e) {
      if (S.st.narrow && !e.ctrlKey && !Z.box[S.view] && !svg._tree) return;          // a phone: let the page scroll until you zoom in
      e.preventDefault(); zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * (e.deltaMode ? .05 : .0016) * (e.ctrlKey ? 4 : 1)));
    }, { passive: false });
    svg.addEventListener("pointerdown", function (e) { if (e.button) return; if (!Z.n) Z.moved = false; Z.ptrs[e.pointerId] = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY }; Z.n = Object.keys(Z.ptrs).length; });
    svg.addEventListener("pointermove", function (e) {
      var p = Z.ptrs[e.pointerId]; if (!p) return;
      var ids = Object.keys(Z.ptrs), dx = e.clientX - p.x, dy = e.clientY - p.y;
      if (ids.length === 1) {
        if (!Z.moved && Math.hypot(e.clientX - p.x0, e.clientY - p.y0) < 6) return;
        if (!Z.moved) { Z.moved = true; svg.classList.add("grab"); try { svg.setPointerCapture(e.pointerId); } catch (x) { /* fine */ } dx = e.clientX - p.x0; dy = e.clientY - p.y0; }
        panBy(dx, dy);
      } else if (ids.length === 2) {
        var o = Z.ptrs[ids[0] === String(e.pointerId) ? ids[1] : ids[0]], d0 = Math.hypot(p.x - o.x, p.y - o.y), d1 = Math.hypot(e.clientX - o.x, e.clientY - o.y);
        Z.moved = true; panBy(dx / 2, dy / 2); if (d0 > 8 && d1 > 8) zoomAt((e.clientX + o.x) / 2, (e.clientY + o.y) / 2, d1 / d0);
      }
      p.x = e.clientX; p.y = e.clientY;
    });
    var up = function (e) { delete Z.ptrs[e.pointerId]; Z.n = Object.keys(Z.ptrs).length; if (!Z.n) svg.classList.remove("grab"); };
    svg.addEventListener("pointerup", up); svg.addEventListener("pointercancel", up);
    svg.addEventListener("dblclick", function (e) { if (!e.target.closest(".nd")) zoomAt(e.clientX, e.clientY, 1.8); });
  }
  function names() { return '<datalist id="pnames">' + S.M.P.filter(function (p) { return !p.archived; }).map(function (p) { return '<option value="' + esc(p.name) + '">'; }).join("") + "</datalist>"; }
  function bdayForm() { return '<details class="pform-d"><summary>Or type it here</summary><form class="pform" data-pform="bday">' + names() + '<input name="who" list="pnames" placeholder="Name" aria-label="Whose birthday" required><div class="row"><input name="day" type="number" min="1" max="31" placeholder="Day" aria-label="Day" required><select name="month" aria-label="Month" required><option value="">Month</option>' + ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"].map(function (m, i) { return '<option value="' + (i + 1) + '">' + m + "</option>"; }).join("") + '</select><button class="pp-btn sm">Save</button></div><p class="msg" role="status"></p></form></details>'; }
  function noteForm() { return '<details class="pform-d"><summary>Write how things are with someone</summary><form class="pform" data-pform="note"><input name="who" list="pnames" placeholder="Name" aria-label="Who" required><input name="text" placeholder="How things are, in a line" aria-label="Situation note" required><div class="row"><button class="pp-btn sm">Save note</button></div><p class="msg" role="status"></p></form></details>'; }
  /* the right panel without a person: Needs attention, Coming up, Recently updated. Empty sections get one short line. */
  function pulse() {
    var D = C.pulse(S.M), it = function (p, inner) { return '<button class="item" data-id="' + p.id + '">' + av(p) + "<span>" + inner + "</span></button>"; };
    var more = function (n) { return n > 0 ? '<p class="more">and ' + n + " more</p>" : ""; };
    var anyBday = S.M.P.some(function (p) { return !p.archived && p.bm && p.bd; });
    $("#pulse").innerHTML =
      (D.who.length ? '<section class="whos"><h2 class="pp-rule">Who\u2019s this? <small>' + D.who.length + "</small></h2>" + D.who.slice(0, 6).map(function (w) {
          return '<div class="who-q"><p><b>\u201c' + esc(w.said) + '\u201d</b> <span class="soft">· ' + C.fmtDay(w.date) + "</span></p><p class=\"why\">" + esc(w.summary) + ' <span class="tone t-' + esc(w.tone) + '">' + esc(w.tone) + "</span></p><div class=\"acts\">" +
            w.candidates.map(function (c) { return '<button class="pp-btn sm" data-whopick="' + esc(w.id) + ":" + esc(c.id) + '">' + esc(c.name) + "</button>"; }).join("") + '<button class="pp-link" data-whono="' + esc(w.id) + '">None of them</button></div></div>';
        }).join("") + '<p class="tell">A name that fits more than one person, or nobody, waits here. It is never guessed.</p></section>' : "") +
      '<section><h2 class="pp-rule">Needs attention <small>' + (D.need.length || "") + "</small></h2>" + (D.need.length ? D.need.slice(0, 10).map(function (n) {
        if (n.kind === "suggest") return '<div class="item sugg">' + av(n.p) + '<span><button class="pp-link nmb" data-id="' + n.p.id + '"><b>' + esc(n.p.name) + '</b></button><span class="tag">' + esc(n.tag) + '</span><span class="why">' + esc(n.why) + '</span><span class="acts"><button class="pp-btn br primary sm" data-sapply="' + n.p.id + '">Apply</button><button class="pp-btn br sm" data-sdismiss="' + n.p.id + '">Dismiss</button></span></span></div>';
        return it(n.p, "<b>" + esc(n.p.name) + "</b>" + (n.tag ? '<span class="tag">' + esc(n.tag) + "</span>" : "") + '<span class="why">' + esc(n.why) + "</span>"); }).join("") + more(D.need.length - 10) : '<p class="empty">Nothing needs you right now.</p>') + "</section>" +
      '<section><h2 class="pp-rule">Coming up <small>30 days</small></h2>' + (D.soon.length ? D.soon.map(function (n) { return it(n.p, "<b>" + esc(n.p.name) + '</b><span class="why">' + esc(n.why) + "</span>"); }).join("") : '<p class="empty">No birthdays or events in the next 30 days.</p>') +
        '<p class="tell">' + (anyBday ? "" : "No birthdays saved yet. ") + 'Tell Claude a birthday (“Sam’s birthday is 4 May”) and it shows up here.</p>' + bdayForm() + "</section>" +
      '<section><h2 class="pp-rule">Recently updated</h2>' + (D.rec.length ? D.rec.map(function (n) {
        if (n.kind === "band") { var h = n.h, w = h.reason === "pin" ? "Pinned to " + BANDS[h.to_band] : h.to_band < h.from_band ? "Moved in to " + BANDS[h.to_band] : "Drifted out to " + BANDS[h.to_band]; return it(n.p, "<b>" + esc(n.p.name) + '</b><span class="why">' + esc(w) + '</span><span class="by">' + C.fmtDay(n.date) + "</span>"); }
        return it(n.p, "<b>" + esc(n.p.name) + "</b><q>" + esc(n.s.t.length > 92 ? n.s.t.slice(0, 90) + "…" : n.s.t) + '</q><span class="by">' + (n.s.by === "claude" ? "via Claude" : "you") + " · " + C.fmtDay(n.s.date) + "</span>");
      }).join("") : '<p class="empty">No new notes or band changes this month.</p>') + noteForm() + "</section>";
    $("#pill").innerHTML = (D.need.length ? "<i></i><b>" + D.need.length + (D.need.length === 1 ? " needs" : " need") + " attention</b>" : "<b>All calm</b>") + " · " + D.soon.length + ' coming up<span>' + (S.pp.classList.contains("pulse-open") ? "Close ▴" : "Open ▾") + "</span>";
  }
  function chip(key, label, extra) { return '<button class="pp-chip" data-open="' + key + '" aria-expanded="' + (S.open === key) + '">' + (extra || "") + esc(label) + "</button>"; }
  function opts(key, title, items, cur) { return S.open !== key ? "" : '<div class="opts"><div class="pp-label">' + title + "</div>" + items.map(function (i) { return '<button class="pp-chip" data-set="' + key + ":" + i[0] + '" aria-pressed="' + (String(cur) === String(i[0])) + '">' + (i[2] || "") + esc(i[1]) + "</button>"; }).join("") + "</div>"; }
  function bar(label, v, note) { return '<li><span>' + esc(label) + '</span><span class="cbar" role="img" aria-label="' + esc(label) + " " + v + ' of 100"><i style="width:' + v + '%"></i></span><span class="cv">' + v + "</span><small>" + esc(note) + "</small></li>"; }
  /* Data pass: the owner's closeness number decides the band; the computed score is shown below it, folded */
  /* V2.1: the score in use, big: the owner's own number ("95 · set by you") wins over the calculated one, which stays
     visible underneath with its three parts. [ Clear ] hands the person back to the calculated score. */
  function closeHtml(p) {
    var calcd = p.close == null && p.closeFrom === "calculated";
    var from = p.closeFrom === "from_circle" ? "from your old circle" : p.closeFrom === "owner" ? "set by you" : p.closeFrom === "claude" ? "set via Claude" : calcd ? "calculated" : "";
    var big = p.close != null ? p.close : calcd ? p.score : null;
    return '<div class="closeb"><div class="pp-label">Score</div><p class="cl-now">' + (big == null ? '<b>—</b><span>not placed yet</span>' : "<b>" + big + "</b><span>· " + esc(from || "set") + "</span>") + "</p>" +
      '<form class="cl-row" data-closeform="1"><input class="field num" id="closeIn" type="number" min="0" max="100" step="1" inputmode="numeric" value="' + (p.close == null ? "" : p.close) + '" aria-label="Your score for ' + esc(p.name) + ', 0 to 100" placeholder="—"><span class="cl-of">/ 100</span><button type="button" class="pp-btn br sm" id="closeSave">Save</button>' +
      (p.close != null ? '<button type="button" class="pp-btn br sm" id="closeClear">Clear</button>' : "") +
      '<span class="cl-band">' + (p.unplaced ? "not placed yet" : esc(BANDS[p.band]) + " band") + (p.pinned ? " · pinned by you" : "") + "</span></form>" +
      (p.suggest ? '<p class="cl-sugg">' + (p.suggest.dir === "lower" ? "Lower from " : "Raise from ") + p.suggest.from + " to " + p.suggest.to + "? " + esc(p.suggest.why.charAt(0).toUpperCase() + p.suggest.why.slice(1)) + '. <button class="pp-btn br primary sm" data-sapply="' + p.id + '">Apply</button><button class="pp-btn br sm" data-sdismiss="' + p.id + '">Dismiss</button></p>' : "") +
      '<p class="hint">Inner 85+, Close 65–84, Good 40–64, Wider 15–39, Outer under 15. Your number wins over the calculated one' + (p.pinned ? ", and the pin wins over both" : "") + '; or tell Claude \u201c' + esc(p.first) + ' is 80\u201d. Clear lets the calculated score decide.</p>' +
      '<div class="cl-calc"><div class="pp-label">Calculated ' + p.score + " / 100</div>" + connHtml(p) + "</div></div>";
  }
  function momentsHtml(p) {
    if (!p.moments.length) return "";
    var TW = { positive: "positive", neutral: "neutral", strained: "strained", conflict: "conflict" };
    return '<div class="row moments"><div class="pp-label">Moments</div><ul class="mlist">' + p.moments.slice(0, 8).map(function (m) {
      return '<li><span class="tone t-' + esc(m.tone) + '"><i aria-hidden="true"></i>' + TW[m.tone] + "</span><span>" + esc(m.t) + '<small>' + C.fmtDay(m.date) + (m.contact ? " · in touch" : "") + (m.src === "day_summary" ? " · from a day summary" : m.src === "voice" ? " · by voice" : "") + "</small></span></li>";
    }).join("") + "</ul>" + (p.moments.length > 8 ? '<p class="soft">and ' + (p.moments.length - 8) + " earlier</p>" : "") + "</div>";
  }
  /* V2.9.2 Mentions: moments, day-summary cards that name them and notes (never journal entries), newest first,
     one shared rule (PPPeopleScore.mentions, the connector's get_person_context uses the same). Built for the open
     person only and kept until the data changes. */
  function mentionsFor(p) {
    if (!S.mmemo) S.mmemo = {};
    if (S.mmemo[p.id]) return S.mmemo[p.id];
    var raw = S.raw || {}, ppl = (raw.people || []).map(function (r) { return { id: r.id, name: r.name, aliases: r.aliases || [], archived_at: r.archivedAt || r.archived_at || null }; });
    if (!S.mmemo._idx) S.mmemo._idx = SC.nameIndex(ppl);
    return (S.mmemo[p.id] = SC.mentions(p, { moments: raw.moments || [], summaries: raw.summaries || [], notes: raw.notes || [], idx: S.mmemo._idx }));
  }
  function mentionsHtml(p) {
    var all = mentionsFor(p), full = S.st.full === p.id, n = full || S.st.mAll === p.id ? 200 : 8;
    var TW = { positive: "positive", neutral: "neutral", strained: "strained", conflict: "conflict" };
    var h = '<div class="row mentions"><div class="pp-label">Mentions' + (all.length ? " <small>" + all.length + "</small>" : "") + "</div>";
    if (!all.length) return h + '<p class="empty">Nothing yet. When a day summary or a note names ' + esc(p.first) + ", it shows here.</p></div>";
    h += '<ul class="mlist">' + all.slice(0, n).map(function (m) {
      var src = m.kind === "note" ? "a note" : m.source === "voice" ? "by voice" : m.kind === "summary" || m.source === "day_summary" ? "day summary" : "moment";
      return '<li><span class="mdate">' + C.fmtDay(m.date) + (m.date.slice(0, 4) !== String(S.raw.today).slice(0, 4) ? " " + m.date.slice(0, 4) : "") + "</span><span>" + esc(m.line) +
        "<small>" + (m.tone && TW[m.tone] ? '<span class="tone t-' + esc(m.tone) + '"><i aria-hidden="true"></i>' + TW[m.tone] + "</span> · " : "") + src + (m.contact ? " · in touch" : "") +
        (m.kind !== "note" ? ' · <button class="pp-link" data-day="' + esc(m.date) + '">Day page</button>' : "") + "</small></span></li>";
    }).join("") + "</ul>";
    if (all.length > n) h += '<button class="pp-link" data-mall="' + esc(p.id) + '">Show all ' + all.length + "</button>";
    return h + "</div>";
  }
  /* V2.9.2: a person as a full page (#people/<id>); back returns to the map with the card still open */
  function fullHash() { var m = /^#\/?people\/([^\/?&]+)/.exec(location.hash || ""); return m ? decodeURIComponent(m[1]) : null; }
  function fullSync() {
    var want = fullHash(), id = want && person(want) ? want : null;
    if (id !== S.st.full) { S.st.full = id; if (id) { S.st.sel = id; S.open = null; } }
    if (S.st.full) S.pp.setAttribute("data-full", ""); else S.pp.removeAttribute("data-full");
  }
  function fullOpen(id) {
    if (!person(id)) return;
    history.pushState({ ppPeopleFull: 1 }, "", location.pathname + location.search + "#people/" + encodeURIComponent(id));
    fullSync(); panel(); try { S.pp.scrollIntoView({ block: "start" }); } catch (e) { /* fine */ }
    var b = $("#fullBack"); if (b) b.focus();
  }
  function fullClose() {
    if (history.state && history.state.ppPeopleFull) { history.back(); return; }   // the popstate below shows the map again
    history.replaceState(null, "", location.pathname + location.search + "#people");
    afterHash();
  }
  function afterHash() { if (!S.root || !S.M) return; var was = S.st.full; fullSync(); panel(); if (was && !S.st.full) { body(true); refocus(was); } }
  /* V2.4: the change history (planner changes kept apart from moments), collapsed */
  function changesHtml(p) {
    var ch = p.changes || []; if (!ch.length) return "";
    return '<details class="row changes"><summary class="pp-label">Change history (' + ch.length + ')</summary><ul class="mlist">' + ch.map(function (c) { return "<li><span>" + esc(c.t) + "<small>" + C.fmtDay(c.date) + " · a change in the planner</small></span></li>"; }).join("") + "</ul></details>";
  }
  function connHtml(p) {
    var sc = p.sc, tieNote = "their circle and " + (/not set/.test(sc.tieType) ? "a steady tie (not set yet; set it below)" : "a " + sc.tieType + " tie");
    var toneNote = sc.mentions90 ? sc.toneWord + " · " + sc.pos + " positive, " + sc.neu + " neutral, " + sc.neg + " strained in 90 days" : "no recent mentions, so neutral";
    var conNote = sc.daysSince == null ? "no contact or mention on record" : "last " + C.ago(sc.daysSince);
    return '<div class="conn"><div class="pp-label">Connection</div><div class="ch"><b>' + esc(BANDS[p.band]) + "</b>" + (p.pinned ? '<span class="pinned">pinned by you</span>' : "") + (p.arrow ? '<span class="arwt">' + (p.arrow === "in" ? "↑ moved in" : "↓ drifted out") + "</span>" : "") + '<span class="cs">' + p.score + "<small>/100</small></span></div>" +
      '<ul class="cparts">' + bar("Tie", sc.parts.tie, tieNote) + bar("Tone", sc.parts.tone, toneNote) + bar("Contact", sc.parts.contact, conNote) + "</ul>" +
      '<p class="explain">' + esc(p.explain) + "</p>" +
      "</div>";
  }
  function panel() {
    var p = person(S.st.sel), rail = $("#rail"); rail.classList.toggle("person", !!p); if (!p) { $("#panel").innerHTML = ""; return; }
    var first = p.name.split(" ")[0], s = p.sits[0], by = function (x) { return (x.by === "claude" ? "via Claude" : "written by you") + " · " + C.fmtDay(x.date); },
      full = S.st.full === p.id,
      h = (full ? '<button class="pp-btn br sm back" id="fullBack">\u2190 Back to the map</button>' : '<div class="cardtop"><button class="pp-btn br sm back" id="back">' + (S.st.narrow ? "Close" : "Back to signals") + '</button><a class="pp-link fullopen" id="fullOpen" href="#people/' + esc(p.id) + '">Open as full page</a></div>') + '<div class="who">' + av(p, "big") + "<div><h3>" + esc(p.name) + "</h3>" + (p.job ? '<p class="job">' + esc(p.job) + "</p>" : "") + "<p>" + esc([p.rel, p.gLabel, p.loc].filter(Boolean).join(" · ")) + "</p>" +
        '<div class="acts"><button class="pp-link" id="photoAdd">' + (p.photoPath || p.photo ? "Change photo" : "Add photo") + "</button>" + (p.photoPath || p.photo ? '<button class="pp-link" id="photoDel">Remove photo</button>' : "") + "</div></div></div>";
    if (p.yearMet) h += '<p class="how">In your life since ' + esc(p.yearMet) + "</p>";
    if (p.archived) h += '<p class="state">Archived. Hidden from the map and the rest of the planner; nothing was deleted.</p>';
    else if (p.inMemory) h += '<p class="state">In memory. Kept here quietly, off the map.</p>';
    else if (p.quality === "cut_off") h += '<p class="state">Cut off. Kept off the map; change the tie below if that shifts.</p>';
    if (!p.off) h += closeHtml(p);
    h += '<div class="sit"><div class="pp-label">Current situation</div>';
    if (S.open === "sit") h += '<textarea id="sitText" aria-label="How things are with ' + esc(first) + '" placeholder="How are things with ' + esc(first) + ' right now?"></textarea><div class="acts"><button class="pp-btn br primary sm" id="sitSave">Save note</button><button class="pp-btn br sm" data-open="">Cancel</button></div>';
    else h += (s ? "<p>" + esc(s.t) + '</p><span class="by">' + by(s) + '<button class="pp-link" data-hide="' + s.id + '">Hide</button></span>' : '<p class="empty">Nothing written yet. Write a line here, or tell Claude how things are with ' + esc(first) + ".</p>") + '<div class="acts"><button class="pp-btn br sm" data-open="sit">' + (s ? "Write an update" : "Write a note") + "</button></div>";
    if (p.sits.length > 1) h += '<details class="hist"><summary>Earlier notes (' + (p.sits.length - 1) + ")</summary><ul>" + p.sits.slice(1).map(function (x) { return "<li>" + esc(x.t) + '<span class="by">' + by(x) + '<button class="pp-link" data-hide="' + x.id + '">Hide</button></span></li>'; }).join("") + "</ul></details>";
    h += mentionsHtml(p) + changesHtml(p);
    h += profileHtml(p, first);
    h += '</div><div class="chips">' + chip("quality", "Tie · " + QL[p.quality]) + chip("energy", p.energy === "neutral" ? "Energy" : (p.energy === "nourishing" ? "← " : "→ ") + EN[p.energy]) + chip("rhythm", p.rhythm ? "Rhythm · " + C.rhythmText(p.rhythm) : "No rhythm") + (p.rel === "Family" || p.rel === "Partner" || p.kinRole ? chip("kin", p.kinRole ? C.KIN[p.kinRole] + (p.kinSide ? " · " + C.SIDE[p.kinSide].toLowerCase() : "") : "Family role") : "") + "</div>" +
      opts("quality", "What kind of tie", Object.keys(QL).map(function (q) { return [q, QL[q]]; }), p.qualitySet ? p.quality : "") +
      opts("energy", "What it does to your energy", [["nourishing", "← Gives energy"], ["neutral", "Even"], ["draining", "→ Takes energy"]], p.energy) +
      opts("rhythm", "How often you'd like to be in touch. It sets how fast contact fades in the score.", C.RHYTHMS, p.rhythm || 0) +
      opts("kin", "Who " + esc(first) + " is to you. This places them in the Tree view.", Object.keys(C.KIN).map(function (k) { return [k, C.KIN[k]]; }).concat([["", "Not set"]]), p.kinRole) +
      (S.open === "kin" && C.KIN_SIDED[p.kinRole] ? '<div class="opts"><div class="pp-label">On which side</div>' + Object.keys(C.SIDE).map(function (k) { return '<button class="pp-chip" data-set="side:' + k + '" aria-pressed="' + (p.kinSide === k) + '">' + C.SIDE[k] + "</button>"; }).join("") + "</div>" : "");
    h += '<div class="row"><div class="pp-label">Last contact</div><p>' + (p.last != null ? C.KIND[p.kind] + " " + C.ago(p.last) + (p.overdue ? ' <span class="soft">· a little longer than your rhythm</span>' : "") : '<span class="soft">Not noted yet.</span>') + '</p><div class="acts"><span class="soft">Today I</span><button class="pp-btn sm" data-log="call">talked</button><button class="pp-btn sm" data-log="met">met</button><button class="pp-btn sm" data-log="message">messaged</button></div></div>';
    h += '<div class="row"><div class="pp-label">Open between you</div>' + (p.threads.length ? p.threads.map(function (t) { return '<div class="thread"><i></i><span>' + esc(t.t) + "<small>" + (t.date ? C.fmtDay(t.date) + " · " : "") + 'planner action</small></span><button class="pp-btn sm" data-act="' + t.id + '">Open</button></div>'; }).join("") : '<p class="empty">Nothing open.</p>') + "</div>";
    // V2.7: trips together and experiences shared, newest first (the links live in the database, both ways)
    var tg = (S.together || {})[p.id] || [], trips = tg.filter(function (x) { return x.kind === "trip"; }), shared = tg.filter(function (x) { return x.kind !== "trip"; });
    var tline = function (x) { var a = C.fmtDay(x.from), b = x.to && x.to !== x.from ? " – " + C.fmtDay(x.to) : ""; return "<p>" + esc(String(x.title).replace(/,\s*\d.*$/, "")) + ' <span class="soft">· ' + a + b + (x.role && x.role !== "with" ? " · " + esc(x.role) : "") + "</span></p>"; };
    h += '<div class="row"><div class="pp-label">Trips together' + (trips.length ? " <small>" + trips.length + "</small>" : "") + "</div>" + (trips.length ? trips.slice(0, 12).map(tline).join("") : '<p class="empty">No trips together yet. Tell Claude: “I was in Rome with ' + esc(first) + '”.</p>') + "</div>";
    // V2.9.1 Family Saturdays: when their home is a saved place, the Saturday evenings spent there this year (a dot each)
    h += satRow(p);
    if (shared.length) h += '<div class="row"><div class="pp-label">Experiences shared <small>' + shared.length + "</small></div>" + shared.slice(0, 10).map(tline).join("") + "</div>";
    var up = p.up.filter(function (u) { return !u.bday; });
    if (up.length) h += '<div class="row"><div class="pp-label">Upcoming</div>' + up.map(function (u) { return "<p>" + esc(u.t) + ' <span class="soft">· ' + C.fmtDay(u.date) + "</span></p>"; }).join("") + "</div>";
    h += '<div class="row"><div class="pp-label">Birthday<button class="pp-link" data-open="bday">' + (p.bdayText ? "Change" : "Add") + "</button></div>" + (S.open === "bday" ? '<div class="acts"><select class="field" id="bM" aria-label="Month">' + C.MON.map(function (m, i) { return '<option value="' + (i + 1) + '"' + (p.bm === i + 1 ? " selected" : "") + ">" + m + "</option>"; }).join("") + '</select><input class="field" id="bD" type="number" min="1" max="31" style="width:72px" aria-label="Day" value="' + (p.bd || "") + '"><button class="pp-btn br primary sm" id="bSave">Save</button>' + (p.bdayText ? '<button class="pp-btn br sm" id="bClear">Remove</button>' : "") + "</div>" : "<p>" + (p.bdayText ? esc(p.bdayText) + (p.bday != null && p.bday <= 30 ? ' <span class="soft">· ' + C.inDays(p.bday) + "</span>" : "") : '<span class="soft">Not noted. Tell Claude, or add it here.</span>') + "</p>") + "</div>";
    h += '<div class="row"><div class="pp-label">Their people<button class="pp-link" data-open="link">Link someone</button></div>' + (p.links.length ? '<div class="kin">' + p.links.map(function (l) { var k = person(l.id); return k ? '<span class="k"><button data-id="' + k.id + '">' + av(k) + esc(k.name) + '</button><button class="x" data-unlink="' + l.linkId + '" aria-label="Remove the link to ' + esc(k.name) + '">×</button></span>' : ""; }).join("") + "</div>" : '<p class="empty">No one linked yet.</p>') +
      (S.open === "link" ? '<div class="acts"><input class="field" id="linkName" list="linkNames" placeholder="Type a name" aria-label="Person to link"><datalist id="linkNames">' + S.M.P.filter(function (x) { return x.id !== p.id && !x.archived; }).map(function (x) { return '<option value="' + esc(x.name) + '">'; }).join("") + '</datalist><button class="pp-btn br primary sm" id="linkAdd">Link</button></div>' : "") + "</div>";
    if (p.notes) h += '<div class="row"><div class="pp-label">Notes</div><p class="notes">' + esc(p.notes) + "</p></div>";
    h += '<div class="foot"><button class="pp-btn br sm" id="edit">Edit details</button>' + (p.archived ? '<button class="pp-btn br sm" id="restore">Restore</button>' : '<button class="pp-btn br sm" id="archive">Archive</button>') + "</div>";
    $("#panel").innerHTML = h;
    var f = S.open === "sit" ? $("#sitText") : S.open === "link" ? $("#linkName") : S.open === "about" ? $("#pJob") : S.open === "op" ? $("#opText") : S.open === "res" ? $("#resText") : null; if (f) f.focus();
  }
  function select(id) {
    if (S.st.full) {   // on a full page: another person opens as their own page; closing goes back to the map
      if (!id) return fullClose();
      if (id !== S.st.full) { history.replaceState(history.state, "", location.pathname + location.search + "#people/" + encodeURIComponent(id)); S.st.full = null; fullSync(); S.st.mAll = null; panel(); try { S.pp.scrollIntoView({ block: "start" }); } catch (e) { /* fine */ } return; }
    }
    S.st.sel = id || null; S.open = null; panel(); if (id) { $("#rail").scrollTop = 0; } body();
    if (id && S.st.narrow) { var b = $("#back"); if (b) b.focus(); }
  }

  /* ---------- writes ---------- */
  function fail(e) { console.warn(e); say("That could not be saved. Check your connection and try again."); }
  function patch(id, fields) {
    if (S.sample) { Object.assign(rawPerson(id), fields); refresh(); famDraw(); return; }
    Promise.resolve(S.opts.savePerson(id, fields)).then(function () { refresh(); famDraw(); }, fail);
  }
  function pin(id, b) { var p = person(id); if (!p) return; patch(id, { bandPin: b || null, bandPinnedAt: b ? new Date().toISOString() : null }); say(b ? p.first + " is pinned to " + BANDS[b] + "." : p.first + " follows the score again."); }

  /* ---------- photo: pick, crop to a circle, resize to 256 px, upload to the private bucket ---------- */
  function cropOpen(file) {
    if (!/^image\//.test(file.type)) return say("That is not a picture.");
    var url = URL.createObjectURL(file), img = new Image();
    img.onload = function () {
      S.crop = { img: img, url: url, id: S.st.sel, z: 1, x: 0, y: 0 };
      var box = $("#crop"); box.hidden = false;
      box.innerHTML = '<div class="famsheet cropsheet" role="dialog" aria-modal="true" aria-label="Crop the photo"><div class="pp-label">Photo</div><h2>Fit the face in the circle</h2>' +
        '<canvas id="cropC" width="280" height="280" tabindex="0" aria-label="Photo preview. Arrow keys move it, plus and minus zoom."></canvas>' +
        '<label class="zl"><span class="pp-label">Zoom</span><input type="range" id="cropZ" min="1" max="4" step="0.01" value="1"></label>' +
        '<div class="acts"><button class="pp-btn br primary sm" id="cropSave">Save photo</button><button class="pp-btn br sm" id="cropCancel">Cancel</button></div><p class="hint">Saved as a small round picture (256 px) in your private storage.</p></div>';
      var c = $("#cropC"), drag = null;
      c.addEventListener("pointerdown", function (e) { drag = { x: e.clientX, y: e.clientY }; try { c.setPointerCapture(e.pointerId); } catch (x) { /* fine */ } });
      c.addEventListener("pointermove", function (e) { if (!drag) return; S.crop.x += e.clientX - drag.x; S.crop.y += e.clientY - drag.y; drag = { x: e.clientX, y: e.clientY }; cropDraw(); });
      c.addEventListener("pointerup", function () { drag = null; });
      c.addEventListener("wheel", function (e) { e.preventDefault(); S.crop.z = Math.max(1, Math.min(4, S.crop.z * Math.exp(-e.deltaY * .002))); $("#cropZ").value = S.crop.z; cropDraw(); }, { passive: false });
      $("#cropZ").addEventListener("input", function () { S.crop.z = +this.value; cropDraw(); });
      cropDraw(); c.focus();
    };
    img.onerror = function () { URL.revokeObjectURL(url); say("That picture could not be read."); };
    img.src = url;
  }
  function cropGeom(size) {   // where the picture sits in a square of this size
    var cr = S.crop, img = cr.img, base = size / Math.min(img.width, img.height), sc = base * cr.z, w = img.width * sc, h = img.height * sc, k = size / 280;
    var x = (size - w) / 2 + cr.x * k, y = (size - h) / 2 + cr.y * k;
    x = Math.min(0, Math.max(size - w, x)); y = Math.min(0, Math.max(size - h, y));
    cr.x = (x - (size - w) / 2) / k; cr.y = (y - (size - h) / 2) / k;
    return [x, y, w, h];
  }
  function cropDraw() {
    var c = $("#cropC"); if (!c || !S.crop) return; var g = c.getContext("2d"), q = cropGeom(280);
    g.clearRect(0, 0, 280, 280); g.drawImage(S.crop.img, q[0], q[1], q[2], q[3]);
    g.save(); g.fillStyle = "rgba(0,0,0,.55)"; g.beginPath(); g.rect(0, 0, 280, 280); g.arc(140, 140, 136, 0, Math.PI * 2, true); g.fill(); g.restore();
    g.strokeStyle = "rgba(255,255,255,.9)"; g.lineWidth = 1.5; g.beginPath(); g.arc(140, 140, 136, 0, Math.PI * 2); g.stroke();
  }
  function cropKey(e) {
    if (e.key === "Escape") { cropClose(); return true; }
    if (!e.target || e.target.id !== "cropC") return false;
    var m = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] }[e.key];
    if (m) { e.preventDefault(); S.crop.x += m[0]; S.crop.y += m[1]; cropDraw(); return true; }
    if (e.key === "+" || e.key === "=" || e.key === "-") { e.preventDefault(); S.crop.z = Math.max(1, Math.min(4, S.crop.z * (e.key === "-" ? 1 / 1.1 : 1.1))); $("#cropZ").value = S.crop.z; cropDraw(); return true; }
    return false;
  }
  function cropClose() { if (S.crop) URL.revokeObjectURL(S.crop.url); S.crop = null; var box = $("#crop"); box.hidden = true; box.innerHTML = ""; var b = $("#photoAdd"); if (b) b.focus(); }
  function cropSave() {
    var cr = S.crop, id = cr && cr.id; if (!cr) return;
    var out = document.createElement("canvas"); out.width = out.height = 256; var g = out.getContext("2d"), q = cropGeom(256);
    g.beginPath(); g.arc(128, 128, 128, 0, Math.PI * 2); g.clip(); g.drawImage(cr.img, q[0], q[1], q[2], q[3]);
    out.toBlob(function (blob) {
      if (!blob) return say("The photo could not be prepared.");
      var type = blob.type || "image/png", ext = type === "image/webp" ? "webp" : "png";
      cropClose();
      if (S.sample) { S.photos[id] = URL.createObjectURL(blob); return refresh(); }
      var path = S.opts.userId + "/" + id + "-" + Date.now() + "." + ext;    // a new file each time: earlier photos are kept, never deleted
      S.opts.sb.storage.from("people-photos").upload(path, blob, { contentType: type, upsert: false }).then(function (r) {
        if (r.error) return fail(r.error);
        S.photos[id] = URL.createObjectURL(blob); S.photoFor[id] = path;
        patch(id, { photoPath: path }); say("Photo saved.");
      }, fail);
    }, "image/webp", 0.88);
  }

  /* ---------- family roles: set who is who for every relative in one list ---------- */
  function famPeople() { return S.M.P.filter(function (p) { return !p.archived && (p.rel === "Family" || (p.kinRole && p.kinRole !== "partner" && p.kinRole !== "ex")); }); }
  function famDraw() {
    var box = $("#fam"); if (!box || !S.famOpen) return;
    var P = famPeople(), unset = function (p) { return !p.kinRole || (C.KIN_SIDED[p.kinRole] && !p.kinSide) ? 1 : 0; }, keep = box.querySelector(".famlist"), top = keep ? keep.scrollTop : 0, act = S.root.activeElement, fid = act && act.id;
    P.sort(function (a, b) { return unset(b) - unset(a) || (a.name < b.name ? -1 : 1); });
    var elders = P.filter(function (p) { return p.kinRole === "aunt" || p.kinRole === "uncle"; }), todo = P.filter(unset).length;
    var opt = function (v, label, cur) { return '<option value="' + esc(v) + '"' + (v === (cur || "") ? " selected" : "") + ">" + esc(label) + "</option>"; };
    var roles = [["", "Not set"]].concat(Object.keys(C.KIN).filter(function (k) { return k !== "partner" && k !== "ex"; }).map(function (k) { return [k, C.KIN[k]]; }));
    box.innerHTML = '<div class="famsheet" role="dialog" aria-modal="true" aria-label="Family roles"><button class="pp-btn sm icon famx" id="famClose" aria-label="Close">✕</button><div class="pp-label">Family tree</div><h2>Who is who</h2><p class="soft">' + (P.length ? (todo ? todo + " of " + P.length + " still need a place. Pick how each person is related to you; aunts, uncles, grandparents and cousins also need a side. A cousin can be put under their parent." : "Everyone has a place in the tree.") : "Nobody is marked as family yet. Set a person’s relationship to Family first.") + '</p><div class="famlist">' +
      P.map(function (p, i) {
        var sided = !!C.KIN_SIDED[p.kinRole], par = p.kinRole === "cousin" ? elders.filter(function (a) { return p.links.some(function (l) { return l.id === a.id; }); })[0] : null, choices = elders.filter(function (a) { return !p.kinSide || !a.kinSide || a.kinSide === p.kinSide; });
        return '<div class="famrow' + (unset(p) ? " todo" : "") + '"><span class="famname">' + esc(p.name) + '</span><select class="sel" id="famR' + i + '" data-fam="role" data-id="' + p.id + '" aria-label="How ' + esc(p.name) + ' is related to you">' + roles.map(function (r) { return opt(r[0], r[1], p.kinRole); }).join("") + "</select>" +
          (sided ? '<select class="sel" id="famS' + i + '" data-fam="side" data-id="' + p.id + '" aria-label="Which side ' + esc(p.name) + ' is on">' + opt("", "Which side?", p.kinSide) + Object.keys(C.SIDE).map(function (k) { return opt(k, C.SIDE[k], p.kinSide); }).join("") + "</select>" : "") +
          (p.kinRole === "cousin" && choices.length ? '<select class="sel" id="famP' + i + '" data-fam="parent" data-id="' + p.id + '" aria-label="Whose child ' + esc(p.name) + ' is">' + opt("", "Child of…", par ? par.id : "") + choices.map(function (a) { return opt(a.id, "Child of " + a.first, par ? par.id : ""); }).join("") + "</select>" : "") + "</div>";
      }).join("") + "</div></div>";
    var l2 = box.querySelector(".famlist"); if (l2) l2.scrollTop = top;
    if (fid) { var f = S.root.getElementById(fid); if (f) f.focus(); }
  }
  // put a cousin under an aunt or uncle (a link between the two), or take them out again
  function famParent(p, parentId) {
    var elders = famPeople().filter(function (a) { return a.kinRole === "aunt" || a.kinRole === "uncle"; }), old = p.links.filter(function (l) { return l.id !== parentId && elders.some(function (a) { return a.id === l.id; }); });
    old.forEach(function (l) { hideRow("person_links", S.sample ? S.raw.links : S.links, l.linkId, "family link"); });
    if (!parentId || p.links.some(function (l) { return l.id === parentId; })) { famDraw(); return; }
    var a = p.id < parentId ? p.id : parentId, b = a === p.id ? parentId : p.id;
    if (S.sample) { S.raw.links.push({ id: "l" + Date.now(), person_a: a, person_b: b, quality: "ok" }); refresh(); famDraw(); return; }
    S.opts.sb.from("person_links").upsert({ user_id: S.opts.userId, person_a: a, person_b: b, quality: "ok", archived_at: null }, { onConflict: "person_a,person_b" }).select().single()
      .then(function (r) { if (r.error) return fail(r.error); S.links.push(r.data); refresh(); famDraw(); }, fail);
  }
  /* About, your view and research. Your view is private: it is never sent to Claude through the connector.
     Research keeps its sources. Both are dated notes that can be hidden, never deleted. */
  function profileHtml(p, first) {
    var ready = S.sample || S.profReady !== false, by = function (x) { return (x.by === "claude" ? "via Claude" : "by you") + " · " + C.fmtDay(x.date); };
    var h = '</div><div class="prof"><div class="pp-label">About ' + esc(first) + '<button class="pp-link" data-open="about">' + (p.job || p.about ? "Edit" : "Add") + "</button></div>";
    if (S.open === "about") h += '<label class="pf"><span>Job</span><input class="field" id="pJob" maxlength="160" value="' + esc(p.job) + '" placeholder="What they work as"' + (ready ? "" : " disabled") + '></label><label class="pf"><span>What they do</span><textarea id="pAbout" maxlength="4000" placeholder="Their work, projects, what they spend their time on"' + (ready ? "" : " disabled") + ">" + esc(p.about) + '</textarea></label><div class="acts"><button class="pp-btn br primary sm" id="aboutSave"' + (ready ? "" : " disabled") + '>Save</button><button class="pp-btn br sm" data-open="">Cancel</button></div>';
    else h += p.job || p.about ? (p.job ? '<p class="pjob">' + esc(p.job) + "</p>" : "") + (p.about ? '<p class="pabout">' + esc(p.about) + "</p>" : "") : '<p class="empty">No job or details yet.</p>';
    var notes = function (kind, list, title, empty, note) {
      var k = kind === "research" ? "res" : "op", o = '<div class="pnotes ' + k + '"><div class="pp-label">' + title + (ready ? '<button class="pp-link" data-open="' + k + '">Add</button>' : "") + "</div>" + (note ? '<p class="pnote">' + note + "</p>" : "");
      if (S.open === k) o += '<textarea id="' + k + 'Text" maxlength="20000" aria-label="' + esc(title) + '" placeholder="' + (kind === "research" ? "What you found, in your own words" : "What you think of " + esc(first) + ", for you only") + '"></textarea>' + (kind === "research" ? '<input class="field" id="resUrl" type="url" placeholder="Source link (https://…)" aria-label="Source link">' : "") + '<div class="acts"><button class="pp-btn br primary sm" id="' + k + 'Save">Save</button><button class="pp-btn br sm" data-open="">Cancel</button></div>';
      o += list.length ? "<ul>" + list.map(function (x) { return "<li><p>" + esc(x.t) + "</p>" + (x.src.length ? '<p class="src">' + x.src.map(function (s) { var u = String(s.url); return '<a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + esc(s.title || u.replace(/^https?:\/\/(www\.)?/, "").split("/")[0]) + "</a>"; }).join(" · ") + "</p>" : "") + '<span class="by">' + by(x) + '<button class="pp-link" data-phide="' + x.id + '">Hide</button></span></li>'; }).join("") + "</ul>" : '<p class="empty">' + empty + "</p>";
      return o + "</div>";
    };
    if (!ready) return h + '<p class="pnote">Your view and research need a one-time database update before they can be saved.</p>';
    h += notes("opinion", p.opinions, "Your view", "Nothing written yet.", "Private: only you see this. Claude does not read it.");
    h += notes("research", p.research, "Research", "Nothing found yet. Add what you looked up, or ask Claude to research " + esc(first) + " online and save it here.", "From the web, kept apart from your view, with sources.");
    return h;
  }
  function addProfile(id, kind, text, url) {
    var row = { person_id: id, kind: kind, text: text, sources: url ? [{ url: url }] : [], author: "me", noted_on: S.raw.today };
    if (S.sample) { row.id = "n" + Date.now(); row.created_at = new Date().toISOString(); S.raw.profile.push(row); return refresh(); }
    S.opts.sb.from("person_profile_notes").insert(Object.assign({ user_id: S.opts.userId }, row)).select().single()
      .then(function (r) { if (r.error) return fail(r.error); S.profile.push(r.data); refresh(); }, fail);
  }
  function addSit(id, text) {
    if (S.sample) { S.raw.sits.push({ id: "t" + Date.now(), person_id: id, text: text, noted_on: S.raw.today, author: "me", created_at: new Date().toISOString() }); return refresh(); }
    S.opts.sb.from("person_situations").insert({ user_id: S.opts.userId, person_id: id, text: text, noted_on: S.raw.today, author: "me" }).select().single()
      .then(function (r) { if (r.error) return fail(r.error); S.sits.push(r.data); refresh(); }, fail);
  }
  /* ---------- closeness and moments (Data pass) ---------- */
  function setClose(id, n, src) {
    var p = person(id); if (!p) return;
    patch(id, { closeness: n, closenessSource: n == null ? "calculated" : src || "owner", closenessSetAt: new Date().toISOString(), circle: n == null ? p.circle : (n >= 85 ? 1 : n >= 65 ? 2 : n >= 40 ? 3 : n >= 15 ? 4 : 5) });
    say(p.first + (n == null ? ": your score is cleared; the calculated score (" + p.score + ") decides now." : " is " + n + ", set by you."));
  }
  function saveClose(id) {
    var el = $("#closeIn"), v = el ? el.value.trim() : ""; if (v === "") return setClose(id, null);
    var n = Math.round(+v); if (!(n >= 0 && n <= 100)) { say("Closeness is a number from 0 to 100."); if (el) el.focus(); return; }
    setClose(id, n, "owner");
  }
  function applySuggest(id) { var p = person(id); if (p && p.suggest) setClose(id, p.suggest.to, "owner"); }
  function dismissSuggest(id) { var p = person(id); if (!p || !p.suggest) return; patch(id, { closenessDismissed: { dir: p.suggest.dir, from: p.suggest.from, on: S.raw.today } }); say("Dismissed. It won't be suggested again for 30 days."); }
  function resolveMoment(mid, pid) {
    var arr = S.sample ? S.raw.moments : S.moments, m = arr.filter(function (x) { return x.id === mid; })[0]; if (!m) return;
    var was = { person_id: m.person_id, status: m.status }, fields = pid ? { person_id: pid, status: "matched", updated_at: new Date().toISOString() } : { status: "dismissed", updated_at: new Date().toISOString() };
    Object.assign(m, fields); refresh();
    var who = pid && person(pid); say(pid ? "Kept as a moment with " + (who ? who.first : "them") + "." : "Set aside.");
    if (pid && m.is_contact) { var p = person(pid); if (p && (!p.lastDate || p.lastDate <= String(m.date).slice(0, 10))) patch(pid, { lastContactAt: String(m.date).slice(0, 10), lastContactKind: "other" }); }
    if (S.sample) return;
    S.opts.sb.from("person_moments").update(fields).eq("id", mid).then(function (r) {
      if (r.error) { Object.assign(m, was); refresh(); return fail(r.error); }
      if (S.opts.undo) S.opts.undo("sort out a name", function () { return S.opts.sb.from("person_moments").update(was).eq("id", mid).then(function (u) { if (!u.error) { Object.assign(m, was); refresh(); } }); });
    }, fail);
  }
  function hideRow(table, arr, id, label) {
    var i = arr.map(function (x) { return x.id; }).indexOf(id); if (i < 0) return; var row = arr[i];
    arr.splice(i, 1); refresh();
    if (S.sample) return;
    S.opts.sb.from(table).update({ archived_at: new Date().toISOString() }).eq("id", id).then(function (r) {
      if (r.error) { arr.push(row); refresh(); return fail(r.error); }
      if (S.opts.undo) S.opts.undo(label, function () { return S.opts.sb.from(table).update({ archived_at: null }).eq("id", id).then(function (u) { if (!u.error) { arr.push(row); refresh(); } }); });
    }, fail);
  }
  function addLink() {
    var p = person(S.st.sel), el = $("#linkName"), name = el ? el.value.trim().toLowerCase() : ""; if (!p || !name) return;
    var o = S.M.P.filter(function (x) { return x.id !== p.id && x.name.toLowerCase() === name; })[0] || S.M.P.filter(function (x) { return x.id !== p.id && !x.archived && x.name.toLowerCase().indexOf(name) === 0; })[0];
    if (!o) return say("Nobody by that name. Pick one from the list.");
    if (p.links.some(function (l) { return l.id === o.id; })) { S.open = null; return panel(); }
    var a = p.id < o.id ? p.id : o.id, b = a === p.id ? o.id : p.id; S.open = null;
    if (S.sample) { S.raw.links.push({ id: "l" + Date.now(), person_a: a, person_b: b, quality: "ok" }); return refresh(); }
    S.opts.sb.from("person_links").upsert({ user_id: S.opts.userId, person_a: a, person_b: b, quality: "ok", archived_at: null }, { onConflict: "person_a,person_b" }).select().single()
      .then(function (r) { if (r.error) return fail(r.error); S.links.push(r.data); refresh(); }, fail);
  }

  function onClick(e) {
    var t = e.target, b = t.closest("button"); if (Z.moved && t.closest("#sky")) { Z.moved = false; return; }
    var fo0 = t.closest("#fullOpen"); if (fo0) { e.preventDefault(); return fullOpen(S.st.sel); }
    if (b && b.id === "famBtn") { S.famOpen = true; $("#fam").hidden = false; famDraw(); var fc = $("#famClose"); if (fc) fc.focus(); return; }
    if ((b && b.id === "famClose") || t.id === "fam") { S.famOpen = false; $("#fam").hidden = true; var fb = $("#famBtn"); if (fb) fb.focus(); return; }
    if (t.closest("#fam")) return;
    if (b && b.id === "cropSave") return cropSave();
    if ((b && b.id === "cropCancel") || t.id === "crop") return cropClose();
    if (t.closest("#crop")) return;
    if (!b && !t.closest(".nd") && !t.closest("[data-exes],[data-fold],[data-side]") && t.closest("#sky")) return select(null);
    var fo = t.closest("[data-fold]"), sd = t.closest("[data-side]");
    if (fo || sd) { if (fo) { S.st.fold = S.st.fold || {}; var k = fo.getAttribute("data-fold"); S.st.fold[k] = !S.st.fold[k]; } else S.st.side = sd.getAttribute("data-side"); var sv2 = $("#sky"); T.draw(sv2, S.M, S.st); var back = sv2.querySelector(fo ? '[data-fold="' + fo.getAttribute("data-fold") + '"]' : '[data-side="' + S.st.side + '"]'); if (back) back.focus(); return; }
    if (t.closest("[data-exes]")) { S.st.exOpen = !S.st.exOpen; var sv = $("#sky"); T.draw(sv, S.M, S.st); var again = sv.querySelector("[data-exes]"); if (again) again.focus(); return; }
    var nd = t.closest(".nd"); if (nd) return select(nd.getAttribute("data-id"));
    var tr = t.closest("tr[data-id]"); if (tr && !b) return select(tr.getAttribute("data-id"));
    if (!b) return;
    var id = S.st.sel, p = person(id), d = function (k) { return b.getAttribute(k); };
    if (d("data-view")) { var v = d("data-view"); S.view = v; refresh(); if (S.opts.onView) S.opts.onView(v); return; }
    if (d("data-sort")) { var sk = d("data-sort"); S.st.sort = { k: sk, dir: S.st.sort.k === sk ? -S.st.sort.dir : 1 }; body(); var again2 = $('[data-sort="' + sk + '"]'); if (again2) again2.focus(); return; }
    if (d("data-f")) { var fk = d("data-f"); S.st.flt[fk] = !S.st.flt[fk]; b.setAttribute("aria-pressed", !!S.st.flt[fk]); return body(fk === "archived"); }
    if (b.id === "new") return S.sample && !S.opts.userId ? say("Sign in to add people.") : S.opts.onNew && S.opts.onNew();
    if (b.id === "zIn") return zoomBtn(1.5); if (b.id === "zOut") return zoomBtn(1 / 1.5); if (b.id === "zHome") return setBox(null);
    if (b.id === "conn") { S.st.showConn = !S.st.showConn; b.setAttribute("aria-pressed", S.st.showConn); b.textContent = S.st.showConn ? "Hide connections" : "Show connections"; return body(); }
    if (b.id === "showAll") { S.st.all = !S.st.all; Z.box.sky = null; return body(true); }
    if (b.id === "pill") { var on = S.pp.classList.toggle("pulse-open"); b.setAttribute("aria-expanded", on); return pulse(); }
    if (b.id === "back") { var was = S.st.sel; select(null); return refocus(was); }
    if (b.id === "fullBack") return fullClose();
    if (d("data-day")) { var dd = d("data-day"); if (window.openDay) return window.openDay(dd, { section: "people" }); location.hash = "#day/" + dd; return; }
    if (d("data-mall")) { S.st.mAll = d("data-mall"); return panel(); }
    if (d("data-sapply")) return applySuggest(d("data-sapply"));
    if (d("data-sdismiss")) return dismissSuggest(d("data-sdismiss"));
    if (d("data-whopick")) { var wp = d("data-whopick").split(":"); return resolveMoment(wp[0], wp[1]); }
    if (d("data-whono")) return resolveMoment(d("data-whono"), null);
    if (d("data-id")) return select(d("data-id"));
    if (!p) return;
    if (b.id === "photoAdd") return S.sample && !S.opts.userId ? ($("#photoIn").click()) : $("#photoIn").click();
    if (b.id === "photoDel") { delete S.photos[id]; return patch(id, { photoPath: null }); }
    if (d("data-pin") != null) return pin(id, +d("data-pin"));
    if (b.hasAttribute("data-open")) { S.open = S.open === d("data-open") ? null : d("data-open") || null; return panel(); }
    if (d("data-set")) { var kv = d("data-set").split(":"), f = {}; S.open = null;
      if (kv[0] === "quality") f.quality = kv[1]; else if (kv[0] === "energy") f.energy = kv[1];
      else if (kv[0] === "kin") { f.kinRole = kv[1] || null; if (!C.KIN_SIDED[kv[1]]) f.kinSide = null; else if (!p.kinSide) S.open = "kin"; }
      else if (kv[0] === "side") f.kinSide = kv[1] || null;
      else f.rhythmDays = +kv[1] || null;
      return patch(id, f); }
    if (d("data-log")) return patch(id, { lastContactAt: S.raw.today, lastContactKind: d("data-log") });
    if (d("data-act")) return S.sample ? null : S.opts.onOpenAction && S.opts.onOpenAction(d("data-act"));
    if (d("data-hide")) return hideRow("person_situations", S.sample ? S.raw.sits : S.sits, d("data-hide"), "hide a note about " + p.name);
    if (d("data-unlink")) return hideRow("person_links", S.sample ? S.raw.links : S.links, d("data-unlink"), "remove a link from " + p.name);
    if (d("data-phide")) return hideRow("person_profile_notes", S.sample ? S.raw.profile : S.profile, d("data-phide"), "hide a note about " + p.name);
    if (b.id === "closeSave") return saveClose(id);
    if (b.id === "closeClear") return setClose(id, null, "calculated");
    if (b.id === "aboutSave") { S.open = null; return patch(id, { job: $("#pJob").value.trim() || null, about: $("#pAbout").value.trim() || null }); }
    if (b.id === "opSave") { var ot = $("#opText").value.trim(); if (!ot) return; S.open = null; return addProfile(id, "opinion", ot); }
    if (b.id === "resSave") { var rt = $("#resText").value.trim(), ru = $("#resUrl").value.trim(); if (!rt) return; if (ru && !/^https?:\/\/\S+$/i.test(ru)) return say("The source link should start with https://"); S.open = null; return addProfile(id, "research", rt, ru); }
    if (b.id === "sitSave") { var tx = $("#sitText").value.trim(); if (!tx) return; S.open = null; return addSit(id, tx); }
    if (b.id === "linkAdd") return addLink();
    if (b.id === "bSave") { var m = +$("#bM").value, day = +$("#bD").value; if (!(day >= 1 && day <= 31)) return say("Pick a day between 1 and 31."); S.open = null; return patch(id, { birthdayMonth: m, birthdayDay: day }); }
    if (b.id === "bClear") { S.open = null; return patch(id, { birthdayMonth: null, birthdayDay: null }); }
    if (b.id === "edit") return S.sample ? say("This is a sample person.") : S.opts.onEdit && S.opts.onEdit(id);
    if (b.id === "archive") { if (S.sample) return patch(id, { archivedAt: new Date().toISOString() }); select(null); return S.opts.onArchive && S.opts.onArchive(id); }
    if (b.id === "restore") { if (S.sample) return patch(id, { archivedAt: null }); return S.opts.onRestore && S.opts.onRestore(id); }
  }

  /* ---------- mount ---------- */
  function mount(host, opts) {
    S.opts = opts || {};
    var v = opts.view; S.view = v === "tree" || v === "table" ? v : "sky";     // Clusters and List were retired: every other view opens the constellation
    if (!S.root || S.host !== host) {
      S.host = host; S.root = host.shadowRoot || host.attachShadow({ mode: "open" }); S.root.innerHTML = "";
      var ui = opts.uiBase || BASE.replace(/people\/$/, "shared/ui/"), q = "?v=" + (opts.uiVer || VER);
      if (!document.getElementById("ppuiFonts")) { var fl = document.createElement("link"); fl.id = "ppuiFonts"; fl.rel = "stylesheet"; fl.href = ui + "fonts.css" + q; document.head.appendChild(fl); }
      var css = [ui + "tokens.css" + q, ui + "components.css" + q, BASE + "people.css?v=" + VER], left = css.length;
      S.pp = document.createElement("div"); S.pp.className = "pp ppui"; S.pp.style.visibility = "hidden";
      var show = function () { if (S.pp.style.visibility) { S.pp.style.visibility = ""; if (S.M) body(true); } };
      css.forEach(function (href) { var l = document.createElement("link"); l.rel = "stylesheet"; l.href = href; l.onload = l.onerror = function () { if (--left <= 0) show(); }; S.root.appendChild(l); });
      setTimeout(show, 2500);
      S.root.appendChild(S.pp);
      theme(); shell();
      new MutationObserver(theme).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
      if (window.ResizeObserver) {
        var rt; new ResizeObserver(function () {
          clearTimeout(rt); rt = setTimeout(function () {
            var w = S.pp.getBoundingClientRect().width; if (!w) return;
            var nw = w <= 820; if (nw !== S.st.narrow) { S.st.narrow = nw; if (nw) S.pp.setAttribute("data-narrow", ""); else S.pp.removeAttribute("data-narrow"); Z.box.sky = null; panel(); }
            if (S.M) body(true);
          }, 100);
        }).observe(S.pp);
      }
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { if (S.M) body(true); });
      window.addEventListener("popstate", afterHash); window.addEventListener("hashchange", afterHash);
    }
    refresh(true); load(); photos();
  }
  window.PPPeople = { mount: mount, select: function (id) { if (S.root) select(id); }, reload: function () { S.loadedFor = null; if (S.root) load(); },
    _state: function () { return S; } };
})();
