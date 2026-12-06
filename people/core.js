/* People page, part 1: the data model and the constellation geometry. No DOM in here.
   The planner hands over its people plus the actions, events, notes and situation notes that mention them;
   build() turns that into what the page draws. Where someone sits comes from the connection score in
   supabase/functions/_shared/people.js (PPPeopleScore), the same code the connector uses.
   Signed out, or with nobody yet, sample() supplies invented people so the page can be seen. Every sample name is made up. */
(function () {
  "use strict";
  var SC = window.PPPeopleScore;
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var BANDS = ["", "Inner", "Close", "Good", "Wider", "Outer"], RINGS = BANDS;   // Data pass: five bands, decided by closeness
  var QL = { strong: "Strong", ok: "Steady", weak: "Faint", strained: "Strained", conflict: "In conflict", cut_off: "Cut off" };
  var EN = { nourishing: "Gives energy", neutral: "Even", draining: "Takes energy" };
  var KIND = { call: "Talked", met: "Met", message: "Messaged", other: "In touch" };
  var RHYTHMS = [[0, "No rhythm"], [7, "Weekly"], [14, "Every 2 weeks"], [30, "Monthly"], [60, "Every 2 months"], [90, "Every 3 months"], [180, "Twice a year"], [365, "Yearly"]];
  /* group colours: calm tokens (people.css --grp-1 … --grp-7, --grp-o for Other), one per sector, biggest group first */
  var NGRP = 7;

  function dayNum(s) { if (!s) return null; var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s)); return m ? Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5) : null; }
  function fmtDay(s) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || "")); return m ? (+m[3]) + " " + MON[+m[2] - 1] : ""; }
  function ago(n) { return n <= 0 ? "today" : n === 1 ? "yesterday" : n < 14 ? n + " days ago" : n < 60 ? Math.round(n / 7) + " weeks ago" : n < 365 ? Math.round(n / 30) + " months ago" : "over a year ago"; }
  function inDays(n) { return n === 0 ? "today" : n === 1 ? "tomorrow" : "in " + n + " days"; }
  function rhythmText(n) { for (var i = 0; i < RHYTHMS.length; i++) if (RHYTHMS[i][0] === n) return RHYTHMS[i][1].toLowerCase(); return "every " + n + " days"; }
  /* a name can carry what you call someone in brackets, "[Nick] Full Name": that is the short label */
  function bare(name) { return String(name || "").replace(/^\s*[\[(][^\])]*[\])]\s*/, "").trim() || String(name || "?").replace(/[\[\]()]/g, "").trim() || "?"; }
  function shortName(name) { var m = /^\s*[\[(]([^\])]+)[\])]/.exec(String(name || "")); return m ? m[1].trim() : bare(name).split(/\s+/)[0]; }
  function initials(name) { return bare(name).split(/\s+/).map(function (w) { return w.charAt(0); }).join("").slice(0, 2).toUpperCase(); }
  /* family roles for the Tree view; "side" only matters for the roles marked true */
  var KIN = { father: "Father", mother: "Mother", brother: "Brother", sister: "Sister", grandfather: "Grandfather", grandmother: "Grandmother", uncle: "Uncle", aunt: "Aunt", cousin: "Cousin",
    partner: "Partner", ex: "Ex-partner", son: "Son", daughter: "Daughter", nephew: "Nephew", niece: "Niece", inlaw: "In-law", relative: "Relative" };
  var KIN_SIDED = { grandfather: 1, grandmother: 1, uncle: 1, aunt: 1, cousin: 1 }, SIDE = { paternal: "Father's side", maternal: "Mother's side" };
  function isoAdd(today, n) { var d = new Date(dayNum(today) * 864e5 + n * 864e5); return d.toISOString().slice(0, 10); }

  /* raw: { people, actions, events, notes, notesRaw, sits, links, history, photos, today } -> model */
  function build(raw) {
    var today = raw.today, t0 = dayNum(today), P = [], byId = {};
    var rows = (raw.people || []).filter(function (r) { return !r.archivedAt; });
    var R = SC.all(rows, raw.notesRaw || [], raw.sits || [], today);
    var hist = {}; (raw.history || []).forEach(function (h) { if (!h.archived_at) (hist[h.person_id] = hist[h.person_id] || []).push(h); });
    (raw.people || []).forEach(function (r) {
      var last = r.lastContactAt ? Math.max(0, t0 - dayNum(r.lastContactAt)) : null, bday = null;
      if (r.birthdayMonth && r.birthdayDay) {
        var y = +today.slice(0, 4), n = Math.round(Date.UTC(y, r.birthdayMonth - 1, r.birthdayDay) / 864e5);
        if (n < t0) n = Math.round(Date.UTC(y + 1, r.birthdayMonth - 1, r.birthdayDay) / 864e5);
        bday = n - t0;
      }
      var sc = R[r.id] || SC.compute(r, [], today);
      var st = SC.settle({ band: r.band || null, band_since: r.bandSince || null, band_pin: r.bandPin || null }, sc.score, today);
      var hh = (hist[r.id] || []).slice();
      if (st.moved && st.moved.from) hh.push({ from_band: st.moved.from, to_band: st.moved.to, changed_on: today, reason: st.moved.reason });
      var p = {
        id: r.id, name: r.name || "Unnamed", ini: initials(r.name), circle: r.circle >= 1 && r.circle <= 5 ? r.circle : 4,
        quality: QL[r.quality] ? r.quality : "ok", qualitySet: !!QL[r.quality], energy: EN[r.energy] ? r.energy : "neutral", group: (r.group || "").trim(),
        rel: r.relationship || "", loc: r.location || "", yearMet: r.yearMet || null, homePlaceId: r.homePlaceId || null, notes: r.notes || "", contact: r.contact || "",
        last: last, lastDate: r.lastContactAt || null, kind: KIND[r.lastContactKind] ? r.lastContactKind : "other", rhythm: r.rhythmDays || null,
        bday: bday, bdayText: r.birthdayMonth && r.birthdayDay ? r.birthdayDay + " " + MON[r.birthdayMonth - 1] : "", bm: r.birthdayMonth || null, bd: r.birthdayDay || null,
        archived: !!r.archivedAt, inMemory: !!r.inMemory, sits: [], threads: [], up: [], mentions: [], links: [],
        first: shortName(r.name), kinRole: KIN[r.kinRole] ? r.kinRole : "", kinSide: SIDE[r.kinSide] ? r.kinSide : "",
        job: r.job || "", about: r.about || "", opinions: [], research: [],
        /* the live constellation */
        /* Data pass: closeness (the owner's 0–100) decides the band, the place in it and the brightness; the computed
           score keeps its own band (sband) only as history and as an input to the suggestions */
        close: r.closeness != null ? +r.closeness : null, closeFrom: r.closenessSource || null, unplaced: r.closeness == null && r.closenessSource !== "calculated" && !r.bandPin, dismissed: r.closenessDismissed || null, aliases: r.aliases || [],
        /* V2.1: the owner's score wins over the calculated one; a band pin wins over both (SC.effective) */
        band: SC.effective({ closeness: r.closeness, closeness_source: r.closenessSource, band_pin: r.bandPin }, sc).band || 4, sband: st.band || 4, moments: [], strain: null,
        score: sc.score, parts: sc.parts, sc: sc, bandSince: st.since, pinned: !!r.bandPin, pin: r.bandPin || null,
        moved: st.moved, saved: { band: r.band || null, bandSince: r.bandSince || null, score: r.connectionScore, scoreOn: r.scoreOn || null },
        hist: hh, arrow: SC.arrow(hh, today), photoPath: r.photoPath || null, photo: (raw.photos || {})[r.id] || null,
        daysSince: sc.daysSince, lastMention: sc.lastMention, toneWord: sc.toneWord
      };
      p.explain = SC.explain({ band_pin: p.pin, band: p.band }, sc);
      p.off = p.archived || p.inMemory || p.quality === "cut_off";       // not on the map
      p.alpha = p.close != null ? +(0.36 + 0.64 * p.close / 100).toFixed(2) : 0.4;   // brightness follows closeness; the band is the other cue
      P.push(p); byId[p.id] = p;
    });
    /* person moments (Data pass): history with tones; the last 30 days decide a strain mark on the tie line */
    var unmatched = [];
    (raw.moments || []).forEach(function (m) {
      if (m.archived_at) return;
      if (m.status === "unmatched") { unmatched.push({ id: m.id, date: m.date, said: m.name_said || "?", summary: m.summary, tone: m.tone, candidates: (m.candidates || []).map(function (id) { return byId[id]; }).filter(Boolean) }); return; }
      var p = m.status === "matched" && byId[m.person_id]; if (!p) return;
      // V2.4: planner changes (renamed, pinned, a score override, merged) are the change history, never moments
      if ((m.kind || "moment") === "change") { (p.changes || (p.changes = [])).push({ id: m.id, date: String(m.date).slice(0, 10), t: m.summary }); return; }
      p.moments.push({ id: m.id, date: String(m.date).slice(0, 10), t: m.summary, tone: m.tone || "neutral", contact: !!m.is_contact, src: m.source });
    });
    unmatched.sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    P.forEach(function (p) {
      p.moments.sort(function (a, b) { return a.date < b.date ? 1 : -1; });
      var rec = p.moments.filter(function (m) { var d = t0 - dayNum(m.date); return d >= 0 && d <= 30; });
      p.strain = rec.some(function (m) { return m.tone === "conflict"; }) ? "conflict" : rec.some(function (m) { return m.tone === "strained"; }) ? "strained" : null;
      var rp = (raw.people || []).filter(function (x) { return x.id === p.id; })[0] || {};
      p.suggest = SC.suggestCloseness({ closeness: p.close, rhythm_days: p.rhythm, last_contact_at: p.lastDate, closeness_dismissed: rp.closenessDismissed || null }, p.moments.map(function (m) { return { date: m.date, tone: m.tone, is_contact: m.contact }; }), today);
    });
    (raw.sits || []).forEach(function (s) { var p = byId[s.person_id]; if (p && !s.archived_at) p.sits.push({ id: s.id, t: s.text, date: s.noted_on, by: s.author === "claude" ? "claude" : "me", at: s.created_at || "" }); });
    P.forEach(function (p) { p.sits.sort(function (a, b) { return a.date === b.date ? (a.at < b.at ? 1 : -1) : (a.date < b.date ? 1 : -1); }); });
    /* profile notes: your view and research are kept in separate lists */
    (raw.profile || []).forEach(function (n) { var p = byId[n.person_id]; if (!p || n.archived_at) return; (n.kind === "research" ? p.research : p.opinions).push({ id: n.id, t: n.text, date: n.noted_on, by: n.author === "claude" ? "claude" : "me", at: n.created_at || "", src: Array.isArray(n.sources) ? n.sources.filter(function (s) { return s && /^https?:\/\//i.test(String(s.url || "")); }) : [] }); });
    P.forEach(function (p) { var o = function (a, b) { return a.date === b.date ? (a.at < b.at ? 1 : -1) : (a.date < b.date ? 1 : -1); }; p.opinions.sort(o); p.research.sort(o); });
    (raw.links || []).forEach(function (l) {
      var a = byId[l.person_a], b = byId[l.person_b]; if (!a || !b || l.archived_at) return;
      a.links.push({ id: b.id, linkId: l.id, quality: l.quality, kind: l.kind || null, parent: l.from_person || null }); b.links.push({ id: a.id, linkId: l.id, quality: l.quality, kind: l.kind || null, parent: l.from_person || null });
    });
    (raw.actions || []).forEach(function (a) { (a.people || []).forEach(function (id) { var p = byId[id]; if (p) p.threads.push({ id: a.id, t: a.title, date: a.date || null }); }); });
    (raw.events || []).forEach(function (e) {
      var n = dayNum(e.date); if (n == null || n < t0 || n > t0 + 30) return;
      (e.people || []).forEach(function (id) { var p = byId[id]; if (p) p.up.push({ t: e.title, date: e.date, n: n - t0 }); });
    });
    (raw.notes || []).forEach(function (j) { (j.people || []).forEach(function (id) { var p = byId[id]; if (p) p.mentions.push({ date: j.date, t: j.title || j.text || "" }); }); });
    P.forEach(function (p) {
      p.threads.sort(function (a, b) { return (a.date || "9") < (b.date || "9") ? -1 : 1; });
      p.mentions.sort(function (a, b) { return a.date < b.date ? 1 : -1; });
      if (p.bday != null && p.bday <= 30) p.up.push({ t: "Birthday", date: isoAdd(today, p.bday), n: p.bday, bday: true });
      p.up.sort(function (a, b) { return a.n - b.n; });
      p.overdue = !!(p.rhythm && p.last != null && p.last > p.rhythm);
      p.drift = p.arrow === "out" || p.overdue;
      p.tense = p.quality === "strained" || p.quality === "conflict" || p.toneWord === "strained" || !!p.strain;
      p.quiet = !p.off && ((p.band === 1 && (p.daysSince == null || p.daysSince > SC.QUIET[1])) || (p.band === 2 && p.daysSince != null && p.daysSince > SC.QUIET[2]));
    });
    /* sectors: every group with two or more people on the map gets its own slice (the seven biggest), the rest share "Other" */
    var cnt = {}, on = P.filter(function (p) { return !p.off; });
    on.forEach(function (p) { if (p.group) cnt[p.group] = (cnt[p.group] || 0) + 1; });
    var top = Object.keys(cnt).filter(function (g) { return cnt[g] >= 2; }).sort(function (a, b) { return cnt[b] - cnt[a] || (a < b ? -1 : 1); }).slice(0, NGRP);
    var groups = top.map(function (g, i) { return { id: g, label: g, color: "var(--grp-" + (i + 1) + ")", n: cnt[g] }; });
    P.forEach(function (p) { p.g = top.indexOf(p.group) >= 0 ? p.group : "~other"; });
    if (on.some(function (p) { return p.g === "~other"; }) || !groups.length) groups.push({ id: "~other", label: groups.length ? "Other" : "Everyone", color: "var(--grp-o)", n: on.filter(function (p) { return p.g === "~other"; }).length });
    var allGroups = Object.keys(P.reduce(function (o, p) { if (p.group) o[p.group] = 1; return o; }, {})).sort();
    var colors = {}; groups.forEach(function (g) { colors[g.id] = g.color; });
    P.forEach(function (p) { p.color = colors[p.g] || "var(--grp-o)"; p.gLabel = p.g === "~other" ? (p.group || "No group") : p.group; });
    return { today: today, P: P, byId: byId, groups: groups, allGroups: allGroups, on: on, colors: colors, unmatched: unmatched };
  }

  /* the right panel: real signals, gentle words, no scores */
  function pulse(M) {
    var need = [], today = M.today;
    M.on.forEach(function (p) {
      var recentMention = p.lastMention && SC.days(p.lastMention, today) <= 30;
      if (p.suggest) need.push({ p: p, w: -1, kind: "suggest", s: p.suggest, why: (p.suggest.dir === "lower" ? "Lower from " : "Raise from ") + p.suggest.from + "? " + p.suggest.why.charAt(0).toUpperCase() + p.suggest.why.slice(1) + ".", tag: p.suggest.from + " → " + p.suggest.to });
      else if (p.threads.length) need.push({ p: p, w: 0, why: p.threads[0].t, tag: p.threads[0].date ? fmtDay(p.threads[0].date) : "open thread" });
      else if (p.strain) need.push({ p: p, w: 1, why: p.strain === "conflict" ? "A conflict in the last 30 days." : "Something strained in the last 30 days.", tag: p.strain });
      else if (p.tense && recentMention) need.push({ p: p, w: 1, why: "Things sound strained, and they came up recently.", tag: "strained" });
      else if (p.arrow === "out") need.push({ p: p, w: 2, why: "Drifted out to " + BANDS[p.band] + " in the last month.", tag: "drifted" });
      else if (p.quiet) need.push({ p: p, w: 3, why: p.daysSince == null ? "Not mentioned or in touch on record yet." : "Not mentioned or in touch for " + ago(p.daysSince).replace(" ago", "") + ".", tag: BANDS[p.band].toLowerCase() });
      else if (p.overdue) need.push({ p: p, w: 4, why: "Last in touch " + ago(p.last) + ". You like " + rhythmText(p.rhythm) + ".", tag: "" });
    });
    need.sort(function (a, b) { return a.w - b.w || a.p.band - b.p.band || (a.p.name < b.p.name ? -1 : 1); });
    var soon = [];
    M.on.forEach(function (p) { p.up.forEach(function (u) { soon.push({ p: p, n: u.n, bday: !!u.bday, why: u.t + " · " + (u.n < 2 ? inDays(u.n) : fmtDay(u.date)) }); }); });
    soon.sort(function (a, b) { return a.n - b.n; });
    var rec = [];
    M.P.forEach(function (p) {
      if (p.archived) return;
      if (p.sits.length && SC.days(p.sits[0].date, today) <= 60) rec.push({ p: p, date: p.sits[0].date, at: p.sits[0].at, kind: "sit", s: p.sits[0] });
      p.hist.forEach(function (h) { if (h.from_band && h.reason !== "first" && SC.days(String(h.changed_on).slice(0, 10), today) <= 30) rec.push({ p: p, date: String(h.changed_on).slice(0, 10), at: "", kind: "band", h: h }); });
    });
    rec.sort(function (a, b) { return a.date === b.date ? (a.at < b.at ? 1 : -1) : (a.date < b.date ? 1 : -1); });
    return { need: need, soon: soon.slice(0, 10), rec: rec.slice(0, 6), who: M.unmatched || [] };
  }

  /* ---------- geometry (viewBox units; K = units per CSS pixel) ----------
     Five fixed bands around You. Rings are the lines between bands; inside a band the distance comes from the
     closeness number alone (radiusFor, V2.9.2). Groups are sectors, sized by how many people they hold. */
  var BAND = { 1: [82, 136], 2: [154, 228], 3: [246, 318], 4: [336, 402], 5: [420, 470] }, RLINE = [0, 145, 237, 327, 411, 480], SECR = 492;
  /* V2.9.2: where inside its band a person sits, from closeness alone: the band's outer edge at its lowest closeness,
     the inner edge at its highest. A closeness outside the band (a pin) goes to the nearest edge; none = the middle. */
  function radiusFor(close, band) {
    var b = BAND[band], B = SC && SC.CLOSE ? SC.CLOSE[band] : null; if (!b) return null;
    if (close == null || !B) return (b[0] + b[1]) / 2;
    var hi = band === 1 ? B.max : B.max + 1, f = (close - B.min) / (hi - B.min);
    f = Math.max(0, Math.min(1, f));
    return b[1] - (b[1] - b[0]) * f;
  }
  function dotR(K) { return Math.max(9, 9.5 * K); }
  function layout(M, K, bands) {
    bands = bands || 5;
    var on = M.on.filter(function (p) { return p.band <= bands; }), r = dotR(K);
    var secs = M.groups.map(function (g) { var m = on.filter(function (p) { return p.g === g.id; }); return { g: g, m: m, w: Math.pow(Math.max(m.length, 4), .8) }; }).filter(function (s) { return s.m.length; });
    var gap = secs.length > 1 ? 2.6 : 0, top = secs.length > 1 ? 16 : 0, tot = 360 - top - gap * (secs.length - 1), sum = secs.reduce(function (a, s) { return a + s.w; }, 0), a = -90 + top / 2;
    M.P.forEach(function (p) { p.x = null; });
    secs.forEach(function (s) {
      s.a0 = a; s.a1 = a + tot * s.w / sum; a = s.a1 + gap;
      for (var c = 1; c <= bands; c++) {
        var m = s.m.filter(function (p) { return p.band === c; }); if (!m.length) continue;
        m.sort(function (x, y) { return (y.close == null ? -1 : y.close) - (x.close == null ? -1 : x.close) || y.score - x.score || (x.name < y.name ? -1 : 1); });   // closeness: higher sits further in
        /* the band's name sits at the top, in the gap between the first and last sector: dots next to that gap keep clear of it */
        var b = BAND[c], pad = Math.min(2.4, (s.a1 - s.a0) * .12), clear = ((BANDS[c].length * .66 * 12 * K) / 2 + r + 9 * K) / ((b[0] + b[1]) / 2) * 180 / Math.PI - top / 2,
          padA = s === secs[0] ? Math.max(pad, Math.min(clear, (s.a1 - s.a0) * .7)) : pad, padB = s === secs[secs.length - 1] ? Math.max(pad, Math.min(clear, (s.a1 - s.a0) * .7)) : pad,
          placed = [], minD = r * 2.3, step = r * 1.2;
        /* V2.9.2: the radius comes from the closeness number itself, on one scale for every group (radiusFor);
           the slot along the arc spreads the sector's people, and a dot only moves in or out (a nudge) when it would
           otherwise overlap one already placed. Equal closeness = equal distance from You, whatever the group. */
        m.forEach(function (p, i) {
          var t = (i + .5) / m.length, ang = (s.a0 + padA + (s.a1 - s.a0 - padA - padB) * Math.min(.98, Math.max(.02, t))) * Math.PI / 180,
            base = radiusFor(p.close, c), rr = base, best = null;
          for (var k = 0; k < 9; k++) {
            var off = k === 0 ? 0 : (k % 2 ? 1 : -1) * Math.ceil(k / 2) * step, cand = Math.max(b[0], Math.min(b[1], base + off));
            var x = Math.cos(ang) * cand, y = Math.sin(ang) * cand, hit = 0;
            placed.forEach(function (q) { var d = Math.hypot(q.x - x, q.y - y); if (d < minD) hit += minD - d; });
            if (best == null || hit < best.hit) best = { rr: cand, hit: hit };
            if (!hit) break;
          }
          rr = best.rr;
          p.x = Math.cos(ang) * rr; p.y = Math.sin(ang) * rr; p.r = r; p.ang = ang; p.rBase = base;
          placed.push({ x: p.x, y: p.y });
        });
      }
    });
    return secs;
  }
  function arc(r, a0, a1, rev) { var p = function (a) { a = a * Math.PI / 180; return (Math.cos(a) * r).toFixed(1) + "," + (Math.sin(a) * r).toFixed(1); }; return rev ? "M" + p(a1) + "A" + r + "," + r + " 0 " + (a1 - a0 > 180 ? 1 : 0) + " 0 " + p(a0) : "M" + p(a0) + "A" + r + "," + r + " 0 " + (a1 - a0 > 180 ? 1 : 0) + " 1 " + p(a1); }

  /* ---------- SAMPLE: invented people, shown only when signed out or when nobody has been added ---------- */
  function sample(today) {
    var seed = 90217, rnd = function () { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }, pick = function (a) { return a[Math.floor(rnd() * a.length)]; };
    var people = [], sits = [], links = [], actions = [], events = [], notes = [], profile = [], d = function (n) { return isoAdd(today, -n); };
    function add(o) { o.id = "s" + people.length; if (o.circle) { o.band = Math.min(o.circle, 4); o.closeness = SC.FROM_CIRCLE[o.circle]; o.closenessSource = "from_circle"; } people.push(o); return o; }
    function sit(p, n, by, t) { sits.push({ id: "t" + sits.length, person_id: p.id, text: t, noted_on: d(n), author: by, created_at: d(n) }); }
    function link(a, b, q) { if (a === b) return; var x = a.id < b.id ? a : b, y = x === a ? b : a; if (links.some(function (l) { return l.person_a === x.id && l.person_b === y.id; })) return; links.push({ id: "l" + links.length, person_a: x.id, person_b: y.id, quality: q || "ok" }); }
    var lena = add({ name: "Lena Hartwig", group: "Partner", relationship: "Partner", kinRole: "partner", circle: 1, quality: "strong", energy: "nourishing", location: "Leipzig", yearMet: 2023, lastContactAt: d(0), lastContactKind: "met" });
    sit(lena, 1, "claude", "A heavy month for both of us. She has her thesis defence on the 20th and I've been cooking so she can write."); sit(lena, 16, "me", "Talked about spending Christmas with her parents this year.");
    var jonas = add({ name: "Jonas Albrecht", group: "Hometown", relationship: "Friend", circle: 1, quality: "strong", energy: "nourishing", location: "Hamburg", yearMet: 2003, lastContactAt: d(37), lastContactKind: "call", rhythmDays: 14 });
    jonas.job = "Product designer"; jonas.about = "Designs booking software for a Hamburg travel start-up; started there in October.";
    profile.push({ id: "pr1", person_id: jonas.id, kind: "research", text: "Sample research: speaks at a small design meetup twice a year; the company's site lists him as design lead.", sources: [{ url: "https://example.com/team", title: "Company team page (sample)" }], author: "claude", noted_on: d(4) });
    profile.push({ id: "po1", person_id: jonas.id, kind: "opinion", text: "Sample view: the friend I can call about anything; we only need a little time to be back where we were.", sources: [], author: "me", noted_on: d(20) });
    sit(jonas, 6, "claude", "Nothing wrong, just a busy stretch on both sides. He started the new job in October and we keep missing each other's calls.");
    var mira = add({ name: "Mira Solberg", group: "Family", relationship: "Family", kinRole: "sister", circle: 1, quality: "strong", energy: "nourishing", location: "Oslo", lastContactAt: d(3), lastContactKind: "call", rhythmDays: 14, birthdayMonth: +isoAdd(today, 6).slice(5, 7), birthdayDay: +isoAdd(today, 6).slice(8, 10) });
    sit(mira, 3, "me", "She's settling into the new flat. Wants us all there in spring.");
    var omar = add({ name: "Omar Vidal", group: "Hometown", relationship: "Friend", circle: 1, quality: "strained", location: "Leipzig", lastContactAt: d(12), lastContactKind: "message" });
    sit(omar, 2, "claude", "The rift after the summer trip is settling. We've exchanged a few easy messages. A quiet coffee feels right before anything bigger."); sit(omar, 41, "me", "Still sore about how the trip ended. Giving it some room.");
    var nadia = add({ name: "Nadia Keller", group: "Family", relationship: "Family", kinRole: "aunt", kinSide: "maternal", circle: 2, quality: "strained", location: "Munich", lastContactAt: d(48), lastContactKind: "message" });
    sit(nadia, 1, "claude", "There's still tension from the spring, but I'd like her at Christmas anyway. A warm, short invitation.");
    var tomas = add({ name: "Tomas Brandt", group: "Family", relationship: "Family", kinRole: "father", circle: 2, quality: "ok", location: "Prague", lastContactAt: d(5), lastContactKind: "call" });
    sit(tomas, 5, "claude", "I'm handling his residence paperwork. It still needs his signature and a certified copy of his passport.");
    var ada = add({ name: "Ada Lindqvist", group: "Work", relationship: "Mentor", circle: 2, quality: "strong", energy: "nourishing", location: "Berlin", lastContactAt: d(20), lastContactKind: "met", rhythmDays: 60 });
    add({ name: "Viktor Rann", group: "Work", relationship: "Colleague", circle: 4, quality: "conflict", energy: "draining", location: "Leipzig", lastContactAt: d(30), lastContactKind: "met" });
    add({ name: "Elias Roth", group: "", relationship: "Other", circle: 5, quality: "cut_off" });
    actions.push({ id: "a1", title: "Call Jonas, no agenda", date: isoAdd(today, 2), people: [jonas.id] }, { id: "a2", title: "Coffee with Omar, just the two of us", date: isoAdd(today, 5), people: [omar.id] }, { id: "a3", title: "Invite Nadia for Christmas", date: isoAdd(today, 22), people: [nadia.id] }, { id: "a4", title: "Post the signed residence form", date: isoAdd(today, 4), people: [tomas.id] });
    events.push({ id: "e1", title: "Thesis defence", date: isoAdd(today, 11), people: [lena.id] }, { id: "e2", title: "Lunch with Ada", date: isoAdd(today, 16), people: [ada.id] });
    notes.push({ id: "n1", date: d(1), text: "Long walk with Lena, talked about January", people: [lena.id] }, { id: "n2", date: d(2), text: "Omar sent a photo from the old flat", people: [omar.id] },
      { id: "n3", date: d(9), title: "Gift ideas for Lena (invented)", text: "A cookbook", note_type: "idea", people: [lena.id] });
    /* V2.9.2: invented day summaries, so Mentions shows cards that name someone without a stored moment */
    var summaries = [{ id: "ds1", date: d(6), cards: [{ title: "Planning the spring visit (invented)", summary: "Talked with Mira about the new flat.", kind: "practical", people: [{ name: "Mira Solberg", tone: "positive", line: "Planned the spring visit (invented)" }] }] },
      { id: "ds2", date: d(40), cards: [{ title: "A slow Sunday (invented)", summary: "Coffee with Lena Hartwig in the afternoon.", kind: "personal" }] }];
    var FN = ["Anna", "Ben", "Clara", "David", "Emil", "Freya", "Goran", "Hana", "Ivo", "Julia", "Karim", "Lotte", "Marek", "Nora", "Oskar", "Petra", "Rosa", "Sami", "Tilda", "Vera", "Willem", "Yara", "Zeno", "Alma", "Bruno", "Celia", "Dario", "Edda", "Finn", "Greta"],
      LN = ["Aalto", "Berger", "Castell", "Dahl", "Ekman", "Falk", "Gruber", "Holm", "Ivers", "Jansen", "Koller", "Lund", "Moreau", "Nyberg", "Olsen", "Pohl", "Quist", "Rieger", "Sander", "Thorn"], used = {};
    add({ name: "Ines Marlow", group: "", relationship: "Partner", circle: 5, quality: "ok" }); add({ name: "Rahel Stone", group: "", relationship: "Partner", circle: 5, quality: "ok" });
    [["Family", 9], ["Hometown", 12], ["University", 9], ["Work", 12], ["Climbing", 5], ["", 6]].forEach(function (gc) {
      var first = people.length, KR = [["mother"], ["brother"], ["grandmother", "maternal"], ["grandfather", "paternal"], ["uncle", "paternal"], ["cousin", "paternal"], ["cousin", "paternal"], ["cousin", "maternal"], []];
      for (var i = 0; i < gc[1]; i++) {
        var nm; do { nm = pick(FN) + " " + pick(LN); } while (used[nm]); used[nm] = 1;
        var r = rnd(), c = r < .08 ? 2 : r < .48 ? 3 : r < .88 ? 4 : 5, q = rnd();
        add({ name: nm, group: gc[0], kinRole: gc[0] === "Family" ? KR[i][0] || "" : "", kinSide: gc[0] === "Family" ? KR[i][1] || "" : "", relationship: gc[0] === "Family" ? "Family" : gc[0] === "Work" ? "Colleague" : "Friend", circle: c, quality: c <= 3 ? (q < .2 ? "strong" : q < .88 ? "ok" : "weak") : (q < .7 ? "ok" : "weak"), location: pick(["Leipzig", "Berlin", "Vienna", "Oslo", "Hamburg"]), lastContactAt: d(Math.round(c * c * 9 * (.3 + rnd() * 1.6))), lastContactKind: pick(["call", "met", "message"]) });
      }
      for (i = first; i < people.length; i++) if (rnd() < .7) link(people[i], people[first + Math.floor(rnd() * (people.length - first))]);
    });
    [lena, mira, omar, ada].forEach(function (x) { link(jonas, x, "strong"); }); link(lena, mira); link(nadia, tomas); link(nadia, mira, "strained");
    var history = [{ id: "h1", person_id: jonas.id, from_band: 1, to_band: 2, reason: "score", changed_on: d(9) }, { id: "h2", person_id: ada.id, from_band: 3, to_band: 2, reason: "score", changed_on: d(4) }];
    jonas.band = 2; jonas.bandSince = d(9); ada.band = 2; ada.bandSince = d(4); omar.bandPin = 1;
    jonas.closeness = 95; jonas.closenessSource = "owner";
    var moments = [{ id: "m1", person_id: nadia.id, status: "matched", date: d(3), summary: "An argument about plans (invented)", tone: "conflict", is_contact: true },
      { id: "m2", person_id: lena.id, status: "matched", date: d(2), summary: "A long walk together (invented)", tone: "positive", is_contact: true },
      { id: "m3", person_id: tomas.id, status: "matched", date: d(12), summary: "A tense message (invented)", tone: "strained" },
      { id: "m4", person_id: null, status: "unmatched", name_said: "Mira", date: d(1), summary: "Mentioned in a conversation (invented)", tone: "neutral", candidates: [mira.id, lena.id] }];
    return { summaries: summaries, history: history, people: people, sits: sits, links: links, actions: actions, events: events, notes: notes, profile: profile, moments: moments, today: today };
  }


  window.PPPeopleCore = { RINGS: RINGS, BANDS: BANDS, QL: QL, EN: EN, KIND: KIND, RHYTHMS: RHYTHMS, MON: MON, RLINE: RLINE, BAND: BAND, SECR: SECR, build: build, pulse: pulse, layout: layout, radiusFor: radiusFor, arc: arc, dotR: dotR,
    sample: sample, KIN: KIN, KIN_SIDED: KIN_SIDED, SIDE: SIDE, fmtDay: fmtDay, ago: ago, inDays: inDays, rhythmText: rhythmText, dayNum: dayNum, isoAdd: isoAdd, initials: initials };
})();
