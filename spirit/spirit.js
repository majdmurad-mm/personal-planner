/* The Spirit page (Planner V2): how the owner feels day to day (mood) and how full life feels (life force).
   Mounted by the planner into a shadow root on the shared look (shared/ui/tokens.css + components.css, class "ppui").
   Spirit's own colour is a neutral (white in dark mode, dark grey in light mode) used for frames, focus and glow; the
   data colours are the emotion tokens in spirit.css, always paired with a small symbol.
   All numbers come from PPSpirit (supabase/functions/_shared/spirit.js), the same code as the connector.
   Writes: day_moods (the owner's corrections), journal_suggestions (accept = the owner's click adds the journal entry;
   nothing else here writes to the journal), experiences, spirit_settings. Archive, never delete. */
(function () {
  "use strict";
  var SP = window.PPSpirit, P = window.PPSpiritPage = {};
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var EMO = SP.EMOTIONS;
  /* thin-line symbols, 16×16, so an emotion is never told by colour alone */
  var SYM = {
    happy: '<circle cx="8" cy="8" r="3"/><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4"/>',
    calm: '<path d="M2 6.5c2-2 4-2 6 0s4 2 6 0M2 10.5c2-2 4-2 6 0s4 2 6 0"/>',
    sad: '<path d="M8 2.5c2.6 3.4 4 5.6 4 7.4a4 4 0 0 1-8 0c0-1.8 1.4-4 4-7.4z"/>',
    angry: '<path d="M2 11l3-6 3 6 3-6 3 6"/>',
    anxious: '<path d="M8 8m-1.5 0a1.5 1.5 0 1 0 3 0a3 3 0 1 0-6 0a4.5 4.5 0 1 0 9 0"/>',
    tired: '<path d="M10.5 2.5a5.5 5.5 0 1 0 3 9.5a4.5 4.5 0 0 1-3-9.5z"/>',
    overwhelmed: '<path d="M2 4.5h12M2 8h12M2 11.5h12"/>'
  };
  var TYPE_ICON = {
    travel: '<path d="M2 9.5l12-5-3.5 9-2.5-3.5L2 9.5z M8 10l2.5-3"/>',
    concert: '<path d="M2 8h1.5M4.5 5v6M7 3v10M9.5 5.5v5M12 7v2M14 8h0"/>',
    event: '<rect x="2.5" y="3.5" width="11" height="10" rx="1"/><path d="M2.5 6.5h11M5.5 2v3M10.5 2v3"/>',
    nice: '<path d="M8 2l1.8 3.8 4.2.5-3.1 2.9.8 4.1L8 11.3 4.3 13.3l.8-4.1L2 6.3l4.2-.5L8 2z"/>',
    inspiration: '<path d="M8 1.5v3M8 11.5v3M1.5 8h3M11.5 8h3M3.6 3.6l2 2M10.4 10.4l2 2M3.6 12.4l2-2M10.4 5.6l2-2"/>'
  };
  var svg = function (body, cls) { return '<svg class="' + (cls || "ic") + '" viewBox="0 0 16 16" aria-hidden="true">' + body + "</svg>"; };
  var OPA = { "-2": 0.42, "-1": 0.58, "0": 0.74, "1": 0.88, "2": 1 };
  var MON = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  var fmt = function (d, o) { return new Date(d + "T12:00:00").toLocaleDateString("en-GB", o || { weekday: "short", day: "numeric", month: "short" }); };
  var arrow = function (t) { return t === "up" ? '<span class="tr" title="rising">↗<span class="pp-sr">rising</span></span>' : t === "down" ? '<span class="tr" title="falling">↘<span class="pp-sr">falling</span></span>' : t === "steady" ? '<span class="tr" title="steady">→<span class="pp-sr">steady</span></span>' : ""; };
  var store = { get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) { /* fine */ } } };

  P.mount = function (host, o) {
    o = o || {};
    var root = host.shadowRoot || host.attachShadow({ mode: "open" }), ui = o.uiBase || "shared/ui/", q = o.ver ? "?v=" + o.ver : "";
    if (!document.getElementById("ppuiFonts")) { var fl = document.createElement("link"); fl.id = "ppuiFonts"; fl.rel = "stylesheet"; fl.href = ui + "fonts.css" + q; document.head.appendChild(fl); }
    root.innerHTML = '<link rel="stylesheet" href="' + ui + 'tokens.css' + q + '"><link rel="stylesheet" href="' + ui + 'components.css' + q + '"><link rel="stylesheet" href="' + esc(o.css || "spirit/spirit.css") + '">' +
      '<div class="sp ppui" data-theme="' + (o.theme || "light") + '"><p class="none" style="padding:40px 24px">Reading your days…</p></div>';
    var el = root.querySelector(".sp"), $ = function (s) { return el.querySelector(s); };
    var want0 = store.get("pp_spirit_view"); if (want0) store.set("pp_spirit_view", "");   // the address (#spirit/music) leaves it here; used once
    /* V2.9.2: Spirit opens on one screen (Mood and Life force on the left, five area cards on the right); an area opens
       as its own page with a way back. The planner's #spirit/music address still opens Music directly. */
    var S = { raw: null, view: want0 || "home", hide: store.get("pp_spirit_hide") === "1", layer: "none", year: +String(o.today).slice(0, 4), expType: "", expYear: "", edit: null, sheet: null, shown: 30, focusDay: null, focusExp: null, photos: {}, mx: null, sample: !!o.data };
    var today = o.today;
    var say = function (m) { if (o.toast) o.toast(m); };

    /* ---------- data ---------- */
    function rows(qq) { return qq.then(function (r) { return r.error ? [] : (r.data || []); }, function () { return []; }); }
    function load() {
      if (o.data) { S.raw = o.data; return Promise.resolve(); }
      var sb = o.sb, from = SP.add(today, -400);
      return Promise.all([
        rows(sb.from("day_moods").select("*").is("archived_at", null).gte("date", from)),
        rows(sb.from("health_checkins").select("*").gte("date", from)),
        rows(sb.from("day_summaries").select("*").is("archived_at", null).gte("date", from)),
        rows(sb.from("journal").select("id,date,title,text,sentiment,note_type,time_of_day,archived_at").is("archived_at", null).gte("date", from)),
        rows(sb.from("journal_suggestions").select("*").eq("status", "pending").is("archived_at", null)),
        rows(sb.from("experiences").select("*").is("archived_at", null)),
        rows(sb.from("spirit_settings").select("*").limit(1)),
        rows(sb.from("health_daily").select("date,sleep_score,stress_avg").is("archived_at", null).gte("date", from)),
        rows(sb.from("people").select("id,name,photo_path,band,band_pin").is("archived_at", null)),
        // V2.7: the Spirit curve (the same as the Life timeline's Spirit row and get_spirit_stat) needs the high and low moments
        rows(sb.from("milestones").select("id,title,date,year,month,until,ongoing,direction,strength,shape,peak,archived_at").is("archived_at", null).not("direction", "is", null)),
        rows(sb.from("life_chapters").select("id,title,start_date,end_date,direction,strength,shape,peak,archived_at").is("archived_at", null).not("direction", "is", null))
      ]).then(function (r) { S.raw = { moods: r[0], checkins: r[1], summaries: r[2], journal: r[3], suggestions: r[4], experiences: r[5], settings: r[6][0] || null, health: r[7], people: r[8], milestones: r[9], chapters: r[10] }; photos(); });
    }
    function photos() {
      if (S.sample || !o.sb || !o.sb.storage) return;
      var want = [];
      (S.raw.experiences || []).forEach(function (e) { if (e.photos && e.photos[0] && !S.photos[e.photos[0]]) want.push(e.photos[0]); });
      if (!want.length) return;
      o.sb.storage.from("spirit-photos").createSignedUrls(want, 3600).then(function (r) { (r.data || []).forEach(function (x, i) { if (x && x.signedUrl) S.photos[want[i]] = x.signedUrl; }); render(); }, function () { /* fine */ });
    }
    function model() {
      var R = S.raw, set = SP.settings(R.settings), moods = SP.moods(R), by = SP.index(R);
      var lf = SP.lifeForce(R.experiences, today, set);
      var curve = SP.curve ? SP.curve({ moods: moods, moments: SP.moments(R.milestones, R.chapters), from: SP.add(today, -182), to: today, today: today }) : [];
      return { set: set, moods: moods, by: by, week: SP.week(moods, today), lf: lf, trend: SP.lifeTrend(R.experiences, today, set), series: SP.lifeSeries(R.experiences, today, 183, set), curve: curve };
    }

    /* ---------- pieces ---------- */
    function dot(m, extra) {
      if (!m) return '<span class="emo none' + (extra || "") + '" aria-hidden="true"></span>';
      var e = m.emotion || "none", amp = m.amplitude == null ? 0 : m.amplitude;
      return '<span class="emo e-' + e + (m.guessed ? " g" : "") + (amp < 0 ? " low" : "") + (extra || "") + '" style="--o:' + OPA[String(amp)] + '" aria-hidden="true">' + (m.emotion ? svg(SYM[m.emotion], "sym") : "") + "</span>";
    }
    function moodText(m) {
      if (!m) return "no mood";
      return [m.amplitude != null ? SP.AMP_LONG[String(m.amplitude)] : null, m.emotion, m.emotion2 ? "and " + m.emotion2 : null].filter(Boolean).join(", ") + (m.checkin != null ? " (check-in " + m.checkin + "/5)" : "") + (m.guessed ? ", guessed" + (m.basisText ? " " + m.basisText : "") : "");
    }
    function ctxLine() {
      var hs = (S.raw.health || []).filter(function (h) { return h.date > SP.add(today, -7) && h.date <= today; });
      var avg = function (k) { var v = hs.map(function (h) { return h[k]; }).filter(function (x) { return x != null; }); return v.length ? Math.round(v.reduce(function (a, b) { return a + +b; }, 0) / v.length) : null; };
      var s = avg("sleep_score"), st = avg("stress_avg");
      return s == null && st == null ? "" : '<p class="ctx"><span class="pp-label">Context</span> ' + [s != null ? "sleep " + s : null, st != null ? "stress " + st : null].filter(Boolean).join(" · ") + ' <span class="soft">· from the watch, not part of mood</span></p>';
    }
    /* Data pass: the mood card is a two-week line graph. One point per day with a mood: coloured by its emotion, sized by
       how strong it was (|amplitude|), hollow and dashed when guessed. Days without one are gaps in the line, never zero.
       Each point is a real button (hover or focus shows the day, mood, emotion and the note's first line; Enter opens it). */
    function moodGraph(M) {
      var N = 14, pts = [], W = 560, H = 120, PADY = 14, yOf = function (a) { return PADY + (2 - a) / 4 * (H - 2 * PADY); };
      for (var i = N - 1; i >= 0; i--) { var d = SP.add(today, -i), m = M.moods[d] || null; pts.push({ date: d, m: m, x: (N - 1 - i + 0.5) / N * W, has: !!(m && m.amplitude != null) }); }
      var path = "", seg = false;
      pts.forEach(function (p) { if (!p.has) { seg = false; return; } path += (seg ? "L" : "M") + p.x.toFixed(1) + "," + yOf(p.m.amplitude).toFixed(1); seg = true; });
      var note = function (d) { var b = M.by[d] || {}, t = (b.mood && b.mood.note) || (b.checkin && b.checkin.note) || ""; t = String(t).split(/\n/)[0].trim(); return t.length > 90 ? t.slice(0, 88) + "…" : t; };
      var grid = [2, 0, -2].map(function (a) { return '<line x1="0" x2="' + W + '" y1="' + yOf(a) + '" y2="' + yOf(a) + '" class="' + (a === 0 ? "mid" : "edge") + '"/>'; }).join("");
      var svgH = '<svg class="mg-svg" viewBox="0 0 ' + W + " " + H + '" preserveAspectRatio="none" aria-hidden="true">' + grid + (path ? '<path class="mg-line" d="' + path + '"/>' : "") + "</svg>";
      var btns = pts.map(function (p) {
        var lab = fmt(p.date, { weekday: "long", day: "numeric", month: "long" }) + ": " + moodText(p.m), nt = p.has ? note(p.date) : "";
        if (!p.has) return '<span class="mg-gap" style="left:' + (p.x / W * 100).toFixed(2) + '%" aria-hidden="true"></span>';
        var amp = p.m.amplitude, sz = 10 + 5 * Math.abs(amp);
        return '<button type="button" class="dd mp e-' + esc(p.m.emotion || "none") + (p.m.guessed ? " g" : "") + '" data-day="' + p.date + '" data-tip="' + esc(lab + (nt ? " — " + nt : "")) + '" aria-label="' + esc(lab + (nt ? ". Note: " + nt : "")) + '" style="left:' + (p.x / W * 100).toFixed(2) + "%;top:" + (yOf(amp) / H * 100).toFixed(2) + "%;--s:" + sz + 'px"></button>';
      }).join("");
      var axis = pts.map(function (p, i) { return i % 2 === (N - 1) % 2 || i === N - 1 ? '<span style="left:' + (p.x / W * 100).toFixed(2) + '%">' + (i === N - 1 ? "today" : fmt(p.date, { day: "numeric", month: "short" })) + "</span>" : ""; }).join("");
      return '<div class="mg" role="group" aria-label="Mood, the last two weeks"><div class="mg-y" aria-hidden="true"><span>very good</span><span>even</span><span>very low</span></div><div class="mg-plot">' + svgH + btns + '<div class="mg-tip" role="tooltip" hidden></div></div><div class="mg-x" aria-hidden="true">' + axis + "</div></div>";
    }
    function heroMood(M) {
      var w = M.week;
      var dots = w.days.map(function (x) {
        return '<button type="button" class="dd" data-day="' + x.date + '" aria-label="' + esc(fmt(x.date, { weekday: "long", day: "numeric", month: "long" }) + ": " + moodText(x.mood)) + '">' + dot(x.mood) + '<span class="wd">' + fmt(x.date, { weekday: "narrow" }) + "</span></button>";
      }).join("");
      return '<section class="card hero" aria-labelledby="hm"><h2 class="pp-rule" id="hm">Mood <small>two weeks</small></h2>' +
        (w.known ? '<p class="big">' + (w.word ? '<span class="w">' + esc(w.word) + "</span>" : "") + (w.emotion ? ' · <span class="w2">' + svg(SYM[w.emotion], "sym in") + esc(w.words || w.emotion) + "</span>" : "") + " " + arrow(w.trend) + "</p>" : '<p class="big soft">No mood this week yet</p>') +
        moodGraph(M) + ctxLine() + curveLine(M) + "</section>";   // Data pass: a two-week line graph instead of the week of dots
    }
    /* V2.7: the Spirit curve, six months: the same line as the Spirit row on the Life timeline (PPSpirit.curve). Where the
       daily mood is logged it sets the line; before that the high and low moments shape it. No numbers, just where it is.
       V2.9.1: a low stretch (dated or ongoing) is a soft shaded band behind the line instead of holding the line down;
       the word under it never contradicts the logged days (PPSpirit.curveWord with PPSpirit.recentMood). */
    function curveLine(M) {
      var cv = M.curve || []; if (!cv.length || !cv.some(function (x) { return x.value !== 0; })) return "";
      var W = 600, H = 70, pad = 6, n = cv.length, x = function (i) { return pad + (W - 2 * pad) * i / (n - 1); }, y = function (v) { return H / 2 - v * (H / 2 - 8); };
      var pts = cv.map(function (c, i) { return x(i).toFixed(1) + "," + y(c.value).toFixed(1); }).join(" ");
      var mi = -1; cv.forEach(function (c, i) { if (mi < 0 && c.w > 0) mi = i; });
      var now = cv[n - 1], word = SP.curveWord(now.value, SP.recentMood ? SP.recentMood(M.moods, today) : null);
      var bands = SP.lowBands ? SP.lowBands(SP.moments(S.raw.milestones, S.raw.chapters), cv[0].date, now.date).map(function (b) {
        var a = x(SP.days(cv[0].date, b.start)), z = x(SP.days(cv[0].date, b.end));
        return '<rect class="lowband" x="' + a.toFixed(1) + '" y="2" width="' + Math.max(2, z - a).toFixed(1) + '" height="' + (H - 4) + '" rx="3"/>';
      }).join("") : "";
      return '<div class="cvw"><p class="pp-label">Spirit curve <small>six months</small></p><svg class="cvl" viewBox="0 0 ' + W + " " + H + '" preserveAspectRatio="none" role="img" aria-label="' + esc("Spirit curve over the last six months; today it is " + word + ". " + SP.CURVE_LEGEND + (bands ? " The shaded part marks a hard stretch." : "")) + '">' + bands +
        '<line class="base" x1="' + pad + '" x2="' + (W - pad) + '" y1="' + H / 2 + '" y2="' + H / 2 + '"/>' + (mi > 0 ? '<line class="from" x1="' + x(mi).toFixed(1) + '" x2="' + x(mi).toFixed(1) + '" y1="4" y2="' + (H - 4) + '"/>' : "") +
        '<polyline class="ln" points="' + pts + '"/></svg><p class="soft cvs">Today ' + esc(word) + ". " + esc(SP.CURVE_LEGEND) + "</p></div>";
    }
    function heroLife(M) {
      var lf = M.lf, v = lf ? lf.value : null, seg = "";
      for (var i = 0; i < 10; i++) seg += '<i class="' + (v != null && i < Math.round(v / 10) ? "on" : "") + '"></i>';
      return '<section class="card hero" aria-labelledby="hl"><h2 class="pp-rule" id="hl">Life force</h2>' +
        '<div class="bat" role="img" aria-label="' + (v == null ? "No life force yet" : "Life force " + v + " of 100") + '"><span class="cells">' + seg + '</span><span class="cap"></span><b>' + (v == null ? "—" : v) + '</b><span class="soft">/ 100</span> ' + arrow(M.trend) + "</div>" +
        '<p class="explain tx">' + esc(SP.explain(lf)) + "</p>" + lifeLine(M) +
        '<div class="acts"><button type="button" class="pp-btn br sm" data-act="add-exp">Log an experience</button><button type="button" class="pp-btn br sm quiet" data-act="tune">Tune</button></div></section>';
    }
    /* V2.9.2: one experience on a time axis. With an end date it is a stretch from start to end (a bar in the experience
       colour, at least 6 units wide so a short one stays visible) with its dot at the start; without one, a dot. The dot's
       size follows how big it was (small, medium, big). Hover or focus shows the dates and who was there. */
    function expDates(e) { var en = SP.ended(e); return en && en !== String(e.date).slice(0, 10) ? fmt(String(e.date).slice(0, 10), { day: "numeric", month: "short" }) + " – " + fmt(en, { day: "numeric", month: "short", year: "numeric" }) : fmt(String(e.date).slice(0, 10), { weekday: "short", day: "numeric", month: "short", year: "numeric" }); }
    function expWho(e) { var nm = {}; (S.raw.people || []).forEach(function (p) { nm[p.id] = p.name; }); var w = (e.people || []).map(function (id) { return nm[id]; }).filter(Boolean); return w.length ? "with " + w.join(", ") : ""; }
    function expMark(e, x0, x1, cy) {
      var r = e.size === "big" ? 7 : e.size === "small" ? 3.5 : 5, span = SP.ended(e) && SP.ended(e) !== String(e.date).slice(0, 10), tip = [e.title, SP.TYPE_NAME[e.type], expDates(e), expWho(e)].filter(Boolean).join(" · ");
      var w = Math.max(6, x1 - x0), bar = span ? '<rect class="span" x="' + (-r * 0.6).toFixed(1) + '" y="' + (-r * 0.7).toFixed(1) + '" width="' + (w + r * 0.6).toFixed(1) + '" height="' + (r * 1.4).toFixed(1) + '" rx="' + (r * 0.7).toFixed(1) + '"/>' : "";
      return '<g class="pin t-' + esc(e.type) + (span ? " stretch" : "") + '" tabindex="0" role="button" data-exp="' + esc(e.id) + '" data-tip="' + esc(tip) + '" aria-label="' + esc(tip) + '" transform="translate(' + x0.toFixed(1) + "," + cy + ')"><title>' + esc(tip) + "</title>" +
        '<rect class="hit" x="' + (-r - 5) + '" y="' + (-r - 5) + '" width="' + ((span ? w : 0) + 2 * r + 10).toFixed(1) + '" height="' + (2 * r + 10) + '"/>' + bar + '<circle r="' + r + '"/></g>';
    }
    /* the Experiences page: this year (or the chosen year) on one line, the same marks as on the Life force line */
    function expStrip() {
      var yy = S.expYear || today.slice(0, 4), a = yy + "-01-01", z = yy + "-12-31", W = 900, H = 40, pad = 10, nd = SP.days(a, z);
      var xs = function (d) { return pad + (W - 2 * pad) * Math.max(0, Math.min(nd, SP.days(a, d))) / nd; };
      var list = (S.raw.experiences || []).filter(function (e) { return SP.happened(e, today) && SP.ended(e) >= a && String(e.date).slice(0, 10) <= z && (!S.expType || e.type === S.expType); });
      var ms = MON.map(function (m, i) { var d = yy + "-" + (i < 9 ? "0" : "") + (i + 1) + "-01"; return '<span style="left:' + (xs(d) / W * 100).toFixed(2) + '%">' + m.slice(0, 3) + "</span>"; }).join("");
      return '<div class="lwrap xstrip"><div class="months" aria-hidden="true">' + ms + '</div><svg class="lline" viewBox="0 0 ' + W + " " + H + '" role="group" aria-label="' + esc("Experiences in " + yy + ": a dot for a day, a bar for one that lasted") + '"><line class="base" x1="' + pad + '" x2="' + (W - pad) + '" y1="' + H / 2 + '" y2="' + H / 2 + '"/>' +
        list.map(function (e) { var en = SP.ended(e) > today ? today : SP.ended(e); return expMark(e, xs(String(e.date).slice(0, 10)), xs(en), H / 2); }).join("") + "</svg></div>";
    }
    function lifeLine(M) {
      var W = 600, H = 84, pad = 6, ser = M.series, n = ser.length, x = function (i) { return pad + (W - 2 * pad) * i / (n - 1); }, y = function (v) { return H - 14 - (H - 26) * v / 100; };
      var pts = ser.map(function (s, i) { return s.value == null ? null : x(i).toFixed(1) + "," + y(s.value).toFixed(1); }).filter(Boolean).join(" ");
      var start = ser[0].date, idx = function (d) { return SP.days(start, d); };
      var pins = (S.raw.experiences || []).filter(function (e) { return SP.happened(e, today) && SP.ended(e) >= start; }).map(function (e) {
        return expMark(e, x(Math.max(0, idx(e.date))), x(Math.min(n - 1, idx(SP.ended(e) > today ? today : SP.ended(e)))), H - 7);
      }).join("");
      var months = ""; for (var i = 0; i < n; i++) if (ser[i].date.slice(8) === "01") months += '<span style="left:' + (x(i) / W * 100).toFixed(2) + '%">' + MON[+ser[i].date.slice(5, 7) - 1].slice(0, 3) + "</span>";
      return '<div class="lwrap"><div class="months" aria-hidden="true">' + months + '</div><svg class="lline" viewBox="0 0 ' + W + " " + H + '" role="group" aria-label="Life force over the last six months, with experiences as pins">' +
        '<line class="base" x1="' + pad + '" x2="' + (W - pad) + '" y1="' + (H - 14) + '" y2="' + (H - 14) + '"/>' + (pts ? '<polyline class="ln" points="' + pts + '"/>' : "") + pins + "</svg></div>";
    }
    var VIEWS = [["year", "Mood year"], ["days", "Days"], ["exp", "Experiences"], ["lifts", "What lifts you"], ["music", "Music"]];
    function hideBtn() { return '<button type="button" class="pp-btn br sm quiet hidebtn" data-act="hide" aria-pressed="' + S.hide + '">' + (S.hide ? "Show text" : "Hide text") + "</button>"; }
    function agoText(n) { return n <= 0 ? "today" : n === 1 ? "yesterday" : n < 14 ? n + " days ago" : n < 60 ? Math.round(n / 7) + " weeks ago" : n < 365 ? Math.round(n / 30) + " months ago" : "over a year ago"; }
    /* the five area cards: a glance each, no scores (a word for mood, counts, names), each opens its page */
    function areaCards(M) {
      var R = S.raw, mon = today.slice(0, 7), y = today.slice(0, 4);
      // Mood year: this month's average as a word, and a small line of the last twelve months (gaps where nothing was logged)
      var mAvg = function (ym) { var v = Object.keys(M.moods).filter(function (d) { return d.slice(0, 7) === ym && d <= today; }).map(function (d) { return M.moods[d].amplitude; }).filter(function (a) { return a != null; }); return v.length ? v.reduce(function (a, b) { return a + b; }, 0) / v.length : null; };
      var now = mAvg(mon), months = [];
      for (var i = 11; i >= 0; i--) { var dt = new Date(Date.UTC(+y, +today.slice(5, 7) - 1 - i, 1)); months.push(mAvg(dt.toISOString().slice(0, 7))); }
      var W = 220, H = 40, path = "", seg = false;
      months.forEach(function (v, i2) { if (v == null) { seg = false; return; } path += (seg ? "L" : "M") + (6 + (W - 12) * i2 / 11).toFixed(1) + "," + (H / 2 - v / 2 * (H / 2 - 5)).toFixed(1); seg = true; });
      var spark = '<svg class="spark" viewBox="0 0 ' + W + " " + H + '" preserveAspectRatio="none" aria-hidden="true"><line x1="0" x2="' + W + '" y1="' + H / 2 + '" y2="' + H / 2 + '"/>' + (path ? '<path d="' + path + '"/>' : "") + "</svg>";
      // Days: days this month with a summary, and the latest one
      var withSum = (R.summaries || []).filter(function (s2) { return !s2.archived_at && String(s2.date).slice(0, 10) <= today && (((s2.cards || []).length) || ((s2.summary || []).length)); });
      var dm = {}; withSum.forEach(function (s2) { if (String(s2.date).slice(0, 7) === mon) dm[String(s2.date).slice(0, 10)] = 1; });
      var last = withSum.slice().sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); })[0];
      var lastTitle = last ? (((last.cards || []).filter(function (c) { return c.kind === "personal"; })[0] || (last.cards || [])[0] || {}).title || (last.summary || [])[0] || "") : "";
      // Experiences: how many this year, and the latest with how long ago
      var hap = (R.experiences || []).filter(function (e) { return SP.happened(e, today); });
      var yr = hap.filter(function (e) { return String(e.date).slice(0, 4) === y; }).length;
      var lx = hap.slice().sort(function (a, b) { return SP.ended(b).localeCompare(SP.ended(a)); })[0];
      // What lifts you: the top one or two, by name only
      var close = (R.people || []).filter(function (p) { return (p.band_pin || p.band) && (p.band_pin || p.band) <= 2; }).map(function (p) { return p.id; });
      var names = {}; (R.people || []).forEach(function (p) { names[p.id] = p.name; });
      var L = SP.lifts(M.moods, R.experiences, close, names);
      var top = L.types.map(function (x) { return { d: x.diff, t: SP.TYPE_NAME[x.key] }; }).concat(L.people.map(function (x) { return { d: x.diff, t: "time with " + x.name }; })).filter(function (x) { return x.d > 0; }).sort(function (a, b) { return b.d - a.d; }).slice(0, 2);
      var mu = S.music;
      var card = function (v, label, big, small, extra) {
        return '<button type="button" class="card area" data-view="' + v + '"><span class="pp-label">' + label + '</span><span class="av">' + big + "</span>" + (small ? '<span class="as">' + small + "</span>" : "") + (extra || "") + '<span class="ago" aria-hidden="true">Open →</span></button>';
      };
      return '<nav class="areas" aria-label="Spirit areas">' +
        card("year", "Mood year", now == null ? '<span class="soft">No mood yet this month</span>' : esc(SP.word(now)) + ' <small>this month</small>', "", spark) +
        card("days", "Days", Object.keys(dm).length + ' <small>' + (Object.keys(dm).length === 1 ? "day" : "days") + " with a summary in " + MON[+today.slice(5, 7) - 1] + "</small>", last ? '<span class="tx">' + esc(fmt(String(last.date).slice(0, 10))) + (lastTitle ? " · " + esc(lastTitle) : "") + "</span>" : "No summaries yet") +
        card("exp", "Experiences", yr + " <small>this year</small>", lx ? '<span class="tx">' + esc(lx.title || SP.TYPE_NAME[lx.type] || "") + "</span> · " + agoText(SP.days(SP.ended(lx), today)) : "None logged yet") +
        card("lifts", "What lifts you", top.length ? '<span class="tx">' + top.map(function (x) { return esc(x.t.charAt(0).toUpperCase() + x.t.slice(1)); }).join(", ") + "</span>" : '<span class="soft">Not enough yet</span>', top.length ? "a pattern, not a cause" : "needs five examples of a kind") +
        card("music", "Music", mu && mu.artist ? '<span class="tx">' + esc(mu.artist) + "</span>" : '<span class="soft">' + (mu && mu.loading ? "Reading…" : "No plays this week") + "</span>", mu && mu.hours != null ? mu.hours + " h listened this week" : "") +
        "</nav>";
    }
    /* this week's (since Monday) top artist and hours, from music_plays; made-up plays in sample mode */
    function loadMusic() {
      if (S.music && !S.music.stale) return;
      var mon = SP.add(today, -((new Date(today + "T12:00:00Z").getUTCDay() + 6) % 7));
      var sum = function (plays) {
        var by = {}, tot = 0;
        (plays || []).forEach(function (p) { if (p.archived_at || String(p.played_at).slice(0, 10) < mon) return; var ms = +(p.ms_played || p.duration_ms || 0); tot += ms; (p.artist_names || []).slice(0, 1).forEach(function (a) { by[a] = (by[a] || 0) + ms; }); });
        var a = Object.keys(by).sort(function (x, z) { return by[z] - by[x]; })[0] || null;
        S.music = { artist: a, hours: tot ? Math.round(tot / 360000) / 10 : null }; if (S.view === "home") render();
      };
      if (S.sample) return sum((o.data && o.data.music_plays) || []);
      if (!o.sb) { S.music = {}; return; }
      S.music = { loading: true };
      o.sb.from("music_plays").select("played_at,artist_names,ms_played,duration_ms,archived_at").is("archived_at", null).gte("played_at", mon + "T00:00:00").order("played_at", { ascending: false }).limit(3000)
        .then(function (r) { sum(r.error ? [] : r.data); }, function () { S.music = {}; if (S.view === "home") render(); });
    }
    function tabs() {
      return '<div class="pp-tabs views" role="tablist" aria-label="Spirit views">' + [["year", "Mood year"], ["days", "Days"], ["exp", "Experiences"], ["lifts", "What lifts you"], ["music", "Music"]].map(function (t) {
        return '<button type="button" class="pp-tab" role="tab" aria-selected="' + (S.view === t[0]) + '" data-view="' + t[0] + '">' + t[1] + "</button>";
      }).join("") + '<button type="button" class="pp-btn br sm quiet hidebtn" data-act="hide" aria-pressed="' + S.hide + '">' + (S.hide ? "Show text" : "Hide text") + "</button></div>";
    }
    function legend() {
      return '<div class="legend">' + EMO.map(function (e) { return '<span><span class="emo e-' + e + '" style="--o:1">' + svg(SYM[e], "sym") + "</span>" + e + "</span>"; }).join("") +
        '<span><span class="emo e-calm g" style="--o:.8"></span>guessed</span><span><span class="emo none"></span>no data</span></div>';
    }

    /* ---------- views ---------- */
    function viewYear(M) {
      return '<div class="yhead"><div class="yr"><button type="button" class="pp-btn icon sm" data-yr="-1" aria-label="Previous year">‹</button><b>' + S.year + '</b><button type="button" class="pp-btn icon sm" data-yr="1" aria-label="Next year"' + (S.year >= +today.slice(0, 4) ? " disabled" : "") + '>›</button></div>' +
        '<div class="pp-tabs" role="group" aria-label="Band under each month"><span class="pp-label">Under each month</span>' + [["none", "Nothing"], ["life", "Life force"], ["sleep", "Sleep"]].map(function (l) { return '<button type="button" class="pp-chip" data-layer="' + l[0] + '" aria-pressed="' + (S.layer === l[0]) + '">' + l[1] + "</button>"; }).join("") + "</div></div>" +
        '<div class="mx" id="mx"></div>' + legend();
    }
    function mountYear(M) {
      var box = $("#mx"); if (!box || !window.PPMatrix) return;
      var days = {}, y = S.year;
      for (var d = y + "-01-01"; d <= y + "-12-31"; d = SP.add(d, 1)) days[d] = { future: d > today, scores: {} };
      var life = {}, sleep = {};
      if (S.layer === "life") SP.lifeSeries(S.raw.experiences, y + "-12-31" > today ? today : y + "-12-31", 366, M.set).forEach(function (s) { life[s.date] = s.value; });
      if (S.layer === "sleep") (S.raw.health || []).forEach(function (h) { if (h.sleep_score != null) sleep[h.date] = +h.sleep_score; });
      S.mx = window.PPMatrix.mount(box, { year: y, today: today, layer: "custom",
        cell: function (day, info) {
          var lab = fmt(day, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
          if (day > today) return { cls: "plain", label: lab + ": ahead" };
          var m = M.moods[day];
          if (!m) return { cls: "none", label: lab + ": no mood" };
          return { cls: "emo-d e-" + (m.emotion || "none") + (m.guessed ? " g" : "") + (m.amplitude != null && m.amplitude < 0 ? " low" : ""), style: "--o:" + OPA[String(m.amplitude == null ? 0 : m.amplitude)], label: lab + ": " + moodText(m) };
        },
        afterMonth: function (yy, mm) {
          if (S.layer === "none") return "";
          var src = S.layer === "life" ? life : sleep, h = '<div class="mx-row sp-band" aria-hidden="true"><span class="mx-mlab"></span>', dim = new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate();
          for (var dd = 1; dd <= 31; dd++) { var key = yy + "-" + (mm < 9 ? "0" : "") + (mm + 1) + "-" + (dd < 10 ? "0" : "") + dd, v = dd <= dim ? src[key] : null; h += '<i' + (v != null ? ' style="--v:' + (v / 100).toFixed(2) + '"' : ' class="nv"') + "></i>"; }
          return h + "</div>";
        },
        onDay: function (day) { if (day > today) return; S.view = "days"; S.focusDay = day; render(); }
      });
      S.mx.set({ data: { days: days } });
    }
    function dayList(M) {
      var set = {}, R = S.raw, add = function (d) { if (d && d <= today) set[String(d).slice(0, 10)] = 1; };
      (R.summaries || []).forEach(function (s) { add(s.date); }); (R.journal || []).forEach(function (j) { add(j.date); }); (R.suggestions || []).forEach(function (s) { add(s.date); });
      Object.keys(M.moods).forEach(add);
      return Object.keys(set).sort().reverse();
    }
    function viewDays(M) {
      var list = dayList(M); if (S.focusDay && list.indexOf(S.focusDay) < 0) { list.push(S.focusDay); list.sort().reverse(); }
      var fi = S.focusDay ? list.indexOf(S.focusDay) : -1; if (fi >= S.shown) S.shown = fi + 5;
      if (!list.length) return '<p class="none">No days yet. Day summaries, journal entries and moods show here as they come in.</p>';
      return '<div class="feed">' + list.slice(0, S.shown).map(function (d) { return dayCard(M, d); }).join("") + "</div>" +
        (list.length > S.shown ? '<button type="button" class="pp-btn br sm more" data-act="older">Show older days</button>' : "");
    }
    function dayCard(M, d) {
      var o2 = M.by[d] || { cards: [], practical: [], notes: [] }, m = M.moods[d], R = S.raw;
      var notes = (R.journal || []).filter(function (j) { return String(j.date).slice(0, 10) === d; });
      var sugg = (R.suggestions || []).filter(function (s) { return String(s.date).slice(0, 10) === d; });
      var h = '<article class="card day' + (S.focusDay === d ? " focus" : "") + '" id="d-' + d + '" aria-label="' + esc(fmt(d, { weekday: "long", day: "numeric", month: "long" })) + '">' +
        '<header><h3>' + esc(fmt(d, { weekday: "long", day: "numeric", month: "long" })) + '</h3><button type="button" class="moodbtn" data-edit="' + d + '" aria-expanded="' + (S.edit === d) + '" aria-label="Mood: ' + esc(moodText(m)) + '. Change">' + dot(m) + '<span>' + esc(m ? [m.word, m.emotion].filter(Boolean).join(" · ") : "add mood") + (m && m.guessed ? ' <span class="soft">guessed</span>' : "") + "</span></button></header>";
      if (S.edit === d) h += moodEditor(d, m);
      if (o2.cards.length) h += '<div class="cards personal">' + o2.cards.map(function (c) { return '<div class="tc"><b class="tx">' + esc(c.title) + '</b><p class="tx">' + esc(c.summary) + "</p></div>"; }).join("") + "</div>";
      else h += '<p class="soft quiet">No personal notes from this day.</p>';
      if (o2.practical.length) h += '<details class="prac"><summary>Practical (' + o2.practical.length + ")</summary>" + o2.practical.map(function (c) {
        return '<div class="tc pr">' + (c.pillar ? '<button type="button" class="pp-link go" data-pillar="' + esc(c.pillar) + '">' + esc(c.pillar) + "</button>" : "") + '<b class="tx">' + esc(c.title) + '</b><p class="tx">' + esc(c.summary) + "</p></div>";
      }).join("") + "</details>";
      if (notes.length) h += '<details class="jn"><summary>Journal (' + notes.length + ")</summary>" + notes.map(function (j) { return '<details class="je"><summary class="tx">' + esc(j.title || String(j.text || "").split(/\n/)[0].slice(0, 80) || "Untitled") + '</summary><p class="tx">' + esc(j.text || "") + "</p></details>"; }).join("") + "</details>";
      sugg.forEach(function (s) {
        h += '<div class="sugg"><div class="pp-label">Suggested for your journal</div>' + (s.title ? '<b class="tx">' + esc(s.title) + "</b>" : "") + '<p class="tx">' + esc(s.text) + '</p><div class="acts"><button type="button" class="pp-btn br sm primary" data-acc="' + s.id + '">Add to journal</button><button type="button" class="pp-btn br sm" data-dis="' + s.id + '">Dismiss</button></div></div>';
      });
      return h + "</article>";
    }
    function moodEditor(d, m) {
      var amp = m && m.ampStatus === "confirmed" && m.amplitude != null ? m.amplitude : null, emo = m && m.emoStatus === "confirmed" ? m.emotion : null;
      return '<div class="med" role="group" aria-label="Set the mood for this day"><div class="pp-label">How it felt</div><div class="row">' + [-2, -1, 0, 1, 2].map(function (a) { return '<button type="button" class="pp-chip" data-amp="' + a + '" data-day="' + d + '" aria-pressed="' + (amp === a) + '">' + SP.AMP_LONG[String(a)] + "</button>"; }).join("") + "</div>" +
        '<div class="pp-label">Emotion</div><div class="row">' + EMO.map(function (e) { return '<button type="button" class="pp-chip" data-emo="' + e + '" data-day="' + d + '" aria-pressed="' + (emo === e) + '"><span class="emo e-' + e + '" style="--o:1">' + svg(SYM[e], "sym") + "</span>" + e + "</button>"; }).join("") + "</div>" +
        '<div class="acts"><button type="button" class="pp-btn br sm" data-edit="">Done</button>' + (m && m.source === "you" ? '<button type="button" class="pp-link" data-clear="' + d + '">Forget my setting</button>' : "") + '<span class="soft">Your word wins over guesses. You can also tell Claude: “that day was tired, not sad”.</span></div></div>';
    }
    function viewExp(M) {
      var all = (S.raw.experiences || []).slice().sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
      var up = all.filter(function (e) { return e.status === "planned" || e.date > today; }).sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
      var past = all.filter(function (e) { return up.indexOf(e) < 0 && (!S.expType || e.type === S.expType) && (!S.expYear || String(e.date).slice(0, 4) === S.expYear); });
      var years = Array.from(new Set(all.map(function (e) { return String(e.date).slice(0, 4); }))).sort().reverse();
      var h = '<div class="xfil"><div class="pp-tabs" role="group" aria-label="Type">' + [["", "All"]].concat(SP.TYPES.map(function (t) { return [t, SP.TYPE_NAME[t]]; })).map(function (t) { return '<button type="button" class="pp-chip" data-xt="' + t[0] + '" aria-pressed="' + (S.expType === t[0]) + '">' + (t[0] ? svg(TYPE_ICON[t[0]], "ic sm") : "") + t[1] + "</button>"; }).join("") + "</div>" +
        '<select class="sel" data-xy aria-label="Year"><option value="">All years</option>' + years.map(function (y) { return '<option' + (S.expYear === y ? " selected" : "") + ">" + y + "</option>"; }).join("") + '</select><button type="button" class="pp-btn br sm primary" data-act="add-exp">Log an experience</button></div>';
      h += expStrip();
      if (up.length) h += '<h3 class="pp-rule">Upcoming</h3><div class="xgrid">' + up.map(expCard).join("") + "</div>";
      h += '<h3 class="pp-rule">Experiences</h3>' + (past.length ? '<div class="xgrid">' + past.map(expCard).join("") + "</div>" : '<p class="none">Nothing logged' + (S.expType || S.expYear ? " for this filter" : " yet") + ". Tell Claude “went to a concert tonight” or use Log an experience.</p>");
      return h;
    }
    function personDot(id) { var p = (S.raw.people || []).filter(function (x) { return x.id === id; })[0]; if (!p) return ""; var ini = String(p.name || "?").split(/\s+/).map(function (w) { return w[0]; }).join("").slice(0, 2).toUpperCase(); return '<span class="pd tx" title="' + esc(p.name) + '">' + esc(ini) + "</span>"; }
    function expCard(e) {
      var planned = e.status === "planned" || e.date > today, ph = e.photos && e.photos[0] && S.photos[e.photos[0]];
      return '<article class="card xc t-' + e.type + (S.focusExp === e.id ? " focus" : "") + '" id="x-' + e.id + '">' + (ph ? '<img class="xph" src="' + esc(ph) + '" alt="">' : "") +
        '<header>' + svg(TYPE_ICON[e.type], "ic") + '<span class="pp-label">' + esc(SP.TYPE_NAME[e.type]) + (planned ? " · planned" : "") + '</span><span class="size s-' + esc(e.size) + '" title="' + esc(e.size) + '" aria-label="size ' + esc(e.size) + '"><i></i><i></i><i></i></span></header>' +
        '<h4 class="tx">' + esc(e.title) + '</h4><p class="soft">' + esc(fmt(e.date, { day: "numeric", month: "short", year: "numeric" }) + (e.end_date ? " – " + fmt(e.end_date, { day: "numeric", month: "short", year: "numeric" }) : "")) + (e.place ? ' · <span class="tx">' + esc(e.place) + "</span>" : "") + "</p>" +
        ((e.people || []).length ? '<p class="ppl">' + e.people.map(personDot).join("") + "</p>" : "") + (e.note ? '<p class="tx note">' + esc(e.note) + "</p>" : "") +
        '<div class="acts"><button type="button" class="pp-btn br sm" data-xe="' + e.id + '">Edit</button><button type="button" class="pp-link" data-xa="' + e.id + '">Archive</button></div></article>';
    }
    function viewLifts(M) {
      var close = (S.raw.people || []).filter(function (p) { return (p.band_pin || p.band) && (p.band_pin || p.band) <= 2; }).map(function (p) { return p.id; });
      var names = {}; (S.raw.people || []).forEach(function (p) { names[p.id] = p.name; });
      var L = SP.lifts(M.moods, S.raw.experiences, close, names);
      var h = '<p class="honest"><b>A pattern, not a cause.</b> Your average mood in the three days after each kind of experience, and after time with someone close, next to your usual mood. Anything with fewer than five examples is left out.</p>';
      if (L.base == null) return h + '<p class="none">Not enough mood data yet.</p>';
      var bar = function (x, label) { var w = Math.min(50, Math.abs(x.diff) * 25); return '<li><span class="lab tx">' + label + '</span><span class="lb" role="img" aria-label="' + esc(label + ": " + (x.diff >= 0 ? "+" : "") + x.diff + " against usual, " + x.n + " times") + '"><i class="' + (x.diff >= 0 ? "pos" : "neg") + '" style="width:' + w + "%;" + (x.diff >= 0 ? "left:50%" : "right:50%") + '"></i></span><span class="lv">' + (x.diff >= 0 ? "+" : "") + x.diff.toFixed(2) + ' <span class="soft">· ' + x.n + "×</span></span></li>"; };
      h += '<h3 class="pp-rule">After each kind of experience</h3>' + (L.types.length ? '<ul class="lifts">' + L.types.map(function (x) { return bar(x, SP.TYPE_NAME[x.key]); }).join("") + "</ul>" : '<p class="none">No kind of experience has five examples with mood around it yet.</p>');
      h += '<h3 class="pp-rule">Time with people close to you</h3>' + (L.people.length ? '<ul class="lifts">' + L.people.map(function (x) { return bar(x, "time with " + x.name); }).join("") + "</ul>" : '<p class="none">Nobody close has five shared experiences with mood around them yet.</p>');
      return h + '<p class="soft base">Usual mood: ' + L.base.toFixed(2) + " on the −2 to +2 scale" + (L.hidden ? " · " + L.hidden + " kind" + (L.hidden > 1 ? "s" : "") + " hidden (fewer than five)" : "") + ".</p>";
    }

    /* ---------- sheets: experience, tune ---------- */
    function sheet() {
      if (!S.sheet) return "";
      if (S.sheet.kind === "tune") {
        var b = SP.settings(S.raw.settings).boosts, hl = SP.settings(S.raw.settings).half_life_days;
        var f = function (k, l, max, step) { return '<label class="fld"><span>' + l + '</span><input type="number" min="0" max="' + max + '" step="' + (step || 1) + '" name="' + k + '" value="' + b[k] + '"></label>'; };
        return '<div class="shade" data-shade="1"><form class="sheet card" data-form="tune" role="dialog" aria-modal="true" aria-labelledby="tt"><h2 id="tt">Tune life force</h2><p class="soft">Each experience adds a boost that halves every half-life. The sum is capped at 100.</p>' +
          '<label class="fld"><span>Half-life (days)</span><input type="number" min="3" max="180" name="half_life_days" value="' + hl + '"></label>' +
          '<div class="grid2">' + f("travel_base", "Travel, base", 100) + f("travel_per_day", "Travel, per day away", 20) + f("travel_max", "Travel, at most", 100) + f("concert", "Concert", 60) + f("event", "Event", 60) + f("nice", "Nice thing", 60) + f("inspiration", "Inspiration", 60) + f("small", "Small ×", 3, .1) + f("medium", "Medium ×", 3, .1) + f("big", "Big ×", 3, .1) + "</div>" +
          '<div class="acts"><button class="pp-btn br sm primary">Save</button><button type="button" class="pp-btn br sm" data-act="close">Cancel</button><button type="button" class="pp-link" data-act="defaults">Back to the defaults</button></div></form></div>';
      }
      var e = S.sheet.exp || { date: today, type: "nice", size: "medium" };
      return '<div class="shade" data-shade="1"><form class="sheet card" data-form="exp" role="dialog" aria-modal="true" aria-labelledby="xt"><h2 id="xt">' + (e.id ? "Edit experience" : "Log an experience") + "</h2>" +
        '<label class="fld"><span>What</span><input name="title" required maxlength="160" value="' + esc(e.title || "") + '"></label>' +
        '<div class="grid2"><label class="fld"><span>Type</span><select name="type">' + SP.TYPES.map(function (t) { return '<option value="' + t + '"' + (e.type === t ? " selected" : "") + ">" + SP.TYPE_NAME[t] + "</option>"; }).join("") + '</select></label>' +
        '<label class="fld"><span>Size</span><select name="size">' + ["small", "medium", "big"].map(function (t) { return "<option" + (e.size === t ? " selected" : "") + ">" + t + "</option>"; }).join("") + "</select></label>" +
        '<label class="fld"><span>Date</span><input type="date" name="date" required value="' + esc(String(e.date || today).slice(0, 10)) + '"></label><label class="fld"><span>Until (travel)</span><input type="date" name="end_date" value="' + esc(e.end_date ? String(e.end_date).slice(0, 10) : "") + '"></label></div>' +
        '<label class="fld"><span>Place</span><input name="place" maxlength="160" value="' + esc(e.place || "") + '"></label><label class="fld"><span>Note</span><textarea name="note" maxlength="600">' + esc(e.note || "") + "</textarea></label>" +
        '<label class="fld"><span>Photo (optional, private)</span><input type="file" name="photo" accept="image/*"></label>' +
        '<p class="soft">A future date makes it a plan: it shows under Upcoming and counts once it happens.</p><div class="acts"><button class="pp-btn br sm primary">Save</button><button type="button" class="pp-btn br sm" data-act="close">Cancel</button></div></form></div>';
    }

    /* ---------- render ---------- */
    function render() {
      if (!S.raw) return;
      var M = model(), focusSel = root.activeElement && root.activeElement.dataset ? Object.keys(root.activeElement.dataset).map(function (k) { return "[data-" + k.replace(/[A-Z]/g, function (c) { return "-" + c.toLowerCase(); }) + '="' + root.activeElement.dataset[k] + '"]'; }).join("") : "";
      el.classList.toggle("hide", S.hide);
      el.innerHTML = (S.sample ? '<div class="sample"><b>SAMPLE</b> · these days are made up.</div>' : "") +
        (S.view === "home" ?
          '<header class="top"><div><div class="pp-label">Spirit</div><h1 class="pp-title">' + esc(fmt(today, { weekday: "long", day: "numeric", month: "long" })) + "</h1></div>" + hideBtn() + "</header>" +
          '<pp-scorebar pillar="spirit" class="sp-score"></pp-scorebar>' +   // V2.9.3: the Spirit score on top (shared/scorebar.js); Mood and Life force keep their cards
          '<div class="dash"><div class="heroes">' + heroMood(M) + heroLife(M) + "</div>" + areaCards(M) + "</div>" :
          '<header class="top sub"><button type="button" class="pp-btn br sm" data-act="home">\u2190 Spirit</button><div><div class="pp-label">Spirit</div><h1 class="pp-title">' + esc((VIEWS.filter(function (v) { return v[0] === S.view; })[0] || ["", ""])[1]) + "</h1></div>" + hideBtn() + "</header>" +
          '<main class="view">' + (S.view === "year" ? viewYear(M) : S.view === "days" ? viewDays(M) : S.view === "exp" ? viewExp(M) : S.view === "music" ? '<div class="music-host"><p class="none">Reading your music…</p></div>' : viewLifts(M)) + "</main>") + sheet();
      el.setAttribute("data-v", S.view === "home" ? "home" : "page");
      if (S.view === "home") loadMusic();
      if (S.view === "year") mountYear(M);
      if (S.view === "music") mountMusic(M);
      var moved = false;
      if (S.focusDay && S.view === "days") { moved = true; var fd = root.getElementById("d-" + S.focusDay); if (fd) { fd.scrollIntoView({ block: "center" }); var mb = fd.querySelector(".moodbtn"); if (mb && !S.edit) mb.focus(); } S.focusDay = null; }
      if (S.focusExp && S.view === "exp") { moved = true; var fx = root.getElementById("x-" + S.focusExp); if (fx) { fx.scrollIntoView({ block: "center" }); var eb = fx.querySelector("[data-xe]"); if (eb) eb.focus(); } S.focusExp = null; }
      if (S.sheet) { var first = el.querySelector(".sheet input,.sheet select"); if (first) first.focus(); }
      else if (focusSel && !moved) { try { var back = el.querySelector(focusSel); if (back) back.focus(); } catch (x) { /* fine */ } }
    }

    /* V2.8: Spirit › Music (spirit/music.js, PPMusicView): top artists and tracks, genres over time, when you listen,
       discoveries, on this day, concerts, and a gentle look at the best and hardest days of the Spirit curve. */
    function mountMusic(M) {
      var host = el.querySelector(".music-host"); if (!host) return;
      var go = function () {
        if (!window.PPMusicView) { if (o.loadMusic) o.loadMusic().then(go, function () { host.innerHTML = '<p class="none">The Music page could not load.</p>'; }); return; }
        var full = SP.curve ? SP.curve({ moods: M.moods, moments: SP.moments(S.raw.milestones, S.raw.chapters), from: SP.add(today, -365), to: today, today: today }) : [];
        window.PPMusicView.mount(host, { sb: o.sb, userId: o.userId, today: today, experiences: S.raw.experiences || [], curve: full, toast: say, onMusicAct: o.onMusicAct, sample: S.sample });
      };
      go();
    }

    /* ---------- writes ---------- */
    function fail(e) { console.warn(e); say("That could not be saved. Check your connection and try again."); }
    function setMood(d, f) {
      var R = S.raw, cur = (R.moods || []).filter(function (m) { return String(m.date).slice(0, 10) === d && !m.archived_at; })[0];
      var patch = Object.assign({ status: "confirmed", updated_at: new Date().toISOString() }, f);
      if (S.sample) { if (cur) Object.assign(cur, patch); else R.moods.push(Object.assign({ date: d, source: "me" }, patch)); return render(); }
      var p = cur ? o.sb.from("day_moods").update(patch).eq("id", cur.id).select().single() : o.sb.from("day_moods").insert(Object.assign({ user_id: o.userId, date: d, source: "me" }, patch)).select().single();
      p.then(function (r) { if (r.error) return fail(r.error); if (cur) Object.assign(cur, r.data); else R.moods.push(r.data); render(); }, fail);
    }
    function clearMood(d) {
      var R = S.raw, cur = (R.moods || []).filter(function (m) { return String(m.date).slice(0, 10) === d && !m.archived_at; })[0]; if (!cur) return;
      var now = new Date().toISOString();
      if (S.sample) { cur.archived_at = now; return render(); }
      o.sb.from("day_moods").update({ archived_at: now }).eq("id", cur.id).then(function (r) { if (r.error) return fail(r.error); cur.archived_at = now; R.moods = R.moods.filter(function (m) { return !m.archived_at; }); render();
        if (o.undo) o.undo("forget a mood", function () { return o.sb.from("day_moods").update({ archived_at: null }).eq("id", cur.id).then(function () { cur.archived_at = null; R.moods.push(cur); render(); }); }); }, fail);
    }
    /* the only journal write on this page: the owner's own click on [ Add to journal ] */
    function accept(id) {
      var R = S.raw, s = R.suggestions.filter(function (x) { return x.id === id; })[0]; if (!s) return;
      var drop = function () { R.suggestions = R.suggestions.filter(function (x) { return x.id !== id; }); };
      if (S.sample) { R.journal.push({ id: "j" + Date.now(), date: s.date, title: s.title, text: s.text, note_type: "reflection" }); drop(); say("Added to your journal."); return render(); }
      o.sb.from("journal").insert({ user_id: o.userId, date: s.date, title: s.title || null, text: s.text, note_type: "reflection", source: "claude", categories: [] }).select("id,date,title,text,sentiment,note_type").single().then(function (r) {
        if (r.error) return fail(r.error);
        R.journal.push(r.data); drop(); render(); say("Added to your journal.");
        o.sb.from("journal_suggestions").update({ status: "accepted", decided_at: new Date().toISOString(), journal_id: r.data.id }).eq("id", id).then(function () { /* recorded */ });
        if (o.onJournalAdded) o.onJournalAdded();
      }, fail);
    }
    function dismiss(id) {
      var R = S.raw; R.suggestions = R.suggestions.filter(function (x) { return x.id !== id; }); render();
      if (S.sample) return;
      o.sb.from("journal_suggestions").update({ status: "dismissed", decided_at: new Date().toISOString() }).eq("id", id).then(function (r) { if (r.error) fail(r.error); }, fail);
    }
    function resize(file, max) {
      return new Promise(function (res, rej) {
        var url = URL.createObjectURL(file), img = new Image();
        img.onload = function () { var k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); c.toBlob(function (b) { b ? res(b) : rej(new Error("photo")); }, "image/jpeg", 0.85); };
        img.onerror = function () { URL.revokeObjectURL(url); rej(new Error("That picture could not be read.")); }; img.src = url;
      });
    }
    function saveExp(form) {
      var fd = new FormData(form), R = S.raw, cur = S.sheet.exp, date = String(fd.get("date")), end = String(fd.get("end_date") || "") || null;
      if (end && end < date) return say("The end date is before the start.");
      var row = { title: String(fd.get("title")).trim(), type: String(fd.get("type")), size: String(fd.get("size")), date: date, end_date: end, place: String(fd.get("place") || "").trim() || null, note: String(fd.get("note") || "").trim() || null,
        status: date > today ? "planned" : "done", updated_at: new Date().toISOString() };
      var file = fd.get("photo"); file = file && file.size ? file : null;
      S.sheet = null;
      if (S.sample) { if (cur) Object.assign(cur, row); else R.experiences.push(Object.assign({ id: "x" + Date.now(), people: [], photos: [] }, row)); return render(); }
      var p = cur ? o.sb.from("experiences").update(row).eq("id", cur.id).select().single() : o.sb.from("experiences").insert(Object.assign({ user_id: o.userId, source: "me" }, row)).select().single();
      p.then(function (r) {
        if (r.error) return fail(r.error);
        if (cur) Object.assign(cur, r.data); else R.experiences.push(r.data);
        var e = cur || r.data; render(); say("Saved.");
        if (!file) return;
        resize(file, 1600).then(function (blob) {
          var path = o.userId + "/" + e.id + "-" + Date.now() + ".jpg";
          return o.sb.storage.from("spirit-photos").upload(path, blob, { contentType: "image/jpeg", upsert: false }).then(function (u) {
            if (u.error) throw u.error; var ph = (e.photos || []).concat([path]);
            return o.sb.from("experiences").update({ photos: ph }).eq("id", e.id).then(function (x) { if (x.error) throw x.error; e.photos = ph; S.photos[path] = URL.createObjectURL(blob); render(); });
          });
        }).catch(fail);
      }, fail);
    }
    function archiveExp(id) {
      var R = S.raw, e = R.experiences.filter(function (x) { return x.id === id; })[0]; if (!e) return;
      R.experiences = R.experiences.filter(function (x) { return x.id !== id; }); render();
      if (S.sample) return;
      o.sb.from("experiences").update({ archived_at: new Date().toISOString() }).eq("id", id).then(function (r) {
        if (r.error) { R.experiences.push(e); render(); return fail(r.error); }
        if (o.undo) o.undo("archive " + e.title, function () { return o.sb.from("experiences").update({ archived_at: null }).eq("id", id).then(function () { R.experiences.push(e); render(); }); });
      }, fail);
    }
    function saveTune(form, defaults) {
      var fd = new FormData(form), boosts = {}, R = S.raw;
      if (!defaults) Object.keys(SP.DEFAULTS.boosts).forEach(function (k) { var v = parseFloat(fd.get(k)); if (!isNaN(v)) boosts[k] = v; });
      var row = { half_life_days: defaults ? SP.DEFAULTS.half_life_days : Math.max(3, Math.min(180, parseFloat(fd.get("half_life_days")) || 21)), boosts: boosts, updated_at: new Date().toISOString() };
      S.sheet = null;
      if (S.sample) { R.settings = row; return render(); }
      o.sb.from("spirit_settings").upsert(Object.assign({ user_id: o.userId }, row), { onConflict: "user_id" }).then(function (r) { if (r.error) return fail(r.error); R.settings = row; render(); say("Life force settings saved."); }, fail);
    }

    /* ---------- events ---------- */
    el.addEventListener("click", function (e) {
      var t = e.target, b = t.closest("button,[data-exp]"); if (!b) { if (t.closest("[data-shade]") && !t.closest(".sheet")) { S.sheet = null; render(); } return; }
      var d = function (k) { return b.getAttribute("data-" + k); };
      if (d("view")) { S.view = d("view"); S.edit = null; render(); try { el.scrollIntoView({ block: "start" }); } catch (x) { /* fine */ } var hb = el.querySelector('[data-act="home"]'); if (hb) hb.focus(); return; }
      if (d("act") === "home") { var from = S.view; S.view = "home"; S.edit = null; render(); var back = el.querySelector('.area[data-view="' + from + '"]'); if (back) back.focus(); return; }
      if (d("act") === "hide") { S.hide = !S.hide; store.set("pp_spirit_hide", S.hide ? "1" : "0"); return render(); }
      if (d("act") === "add-exp") { S.sheet = { kind: "exp" }; return render(); }
      if (d("act") === "tune") { S.sheet = { kind: "tune" }; return render(); }
      if (d("act") === "close") { S.sheet = null; return render(); }
      if (d("act") === "defaults") { return saveTune(b.closest("form"), true); }
      if (d("act") === "older") { S.shown += 30; return render(); }
      if (d("day") && b.classList.contains("dd")) { S.view = "days"; S.focusDay = d("day"); return render(); }
      if (b.hasAttribute("data-exp")) { S.view = "exp"; S.focusExp = d("exp"); S.expType = ""; S.expYear = ""; return render(); }
      if (b.hasAttribute("data-edit")) { S.edit = S.edit === d("edit") || !d("edit") ? null : d("edit"); return render(); }
      if (d("amp") != null) return setMood(d("day"), { amplitude: +d("amp") });
      if (d("emo")) return setMood(d("day"), { emotion: d("emo") });
      if (d("clear")) { S.edit = null; return clearMood(d("clear")); }
      if (d("acc")) return accept(d("acc"));
      if (d("dis")) return dismiss(d("dis"));
      if (d("yr")) { S.year = Math.min(+today.slice(0, 4), S.year + +d("yr")); return render(); }
      if (d("layer")) { S.layer = d("layer"); return render(); }
      if (b.hasAttribute("data-xt")) { S.expType = d("xt"); return render(); }
      if (d("xe")) { S.sheet = { kind: "exp", exp: S.raw.experiences.filter(function (x) { return x.id === d("xe"); })[0] }; return render(); }
      if (d("xa")) return archiveExp(d("xa"));
      if (d("pillar") && o.onOpenPillar) return o.onOpenPillar(d("pillar"));
    });
    /* the mood graph's tooltip: hover or focus a point */
    var mgTip = function (b) { var plot = b && b.closest(".mg-plot"), tip = plot && plot.querySelector(".mg-tip"); if (!tip) return; tip.textContent = b.getAttribute("data-tip"); tip.hidden = false; var x = parseFloat(b.style.left), y = parseFloat(b.style.top); tip.style.left = Math.max(0, Math.min(70, x - 15)) + "%"; tip.style.top = (y > 50 ? "auto" : (y + 8) + "%"); tip.style.bottom = (y > 50 ? (100 - y + 8) + "%" : "auto"); };
    var mgHide = function () { [].forEach.call(el.querySelectorAll(".mg-tip"), function (t) { t.hidden = true; }); };
    el.addEventListener("pointerover", function (e) { var b = e.target.closest && e.target.closest(".mp"); if (b) mgTip(b); else if (!(e.target.closest && e.target.closest(".mg-plot"))) mgHide(); });
    el.addEventListener("pointerout", function (e) { if (e.target.closest && e.target.closest(".mp")) mgHide(); });
    el.addEventListener("focusin", function (e) { var b = e.target.closest && e.target.closest(".mp"); if (b) mgTip(b); else mgHide(); });
    el.addEventListener("change", function (e) { if (e.target.hasAttribute("data-xy")) { S.expYear = e.target.value; render(); } });
    el.addEventListener("submit", function (e) { var f = e.target, k = f.getAttribute("data-form"); if (!k) return; e.preventDefault(); if (k === "exp") saveExp(f); else saveTune(f); });
    el.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && S.sheet) { S.sheet = null; render(); var a = el.querySelector('[data-act="add-exp"]'); if (a) a.focus(); return; }
      if (e.key === "Escape" && !S.edit && S.view !== "home" && !(e.target.closest && e.target.closest("input,select,textarea"))) { var fromV = S.view; S.view = "home"; render(); var ab = el.querySelector('.area[data-view="' + fromV + '"]'); if (ab) ab.focus(); return; }
      if (e.key === "Escape" && S.edit) { var back = S.edit; S.edit = null; render(); var mb = el.querySelector('[data-edit="' + back + '"]'); if (mb) mb.focus(); return; }
      var pin = e.target.closest && e.target.closest("[data-exp]"); if (pin && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); S.view = "exp"; S.focusExp = pin.getAttribute("data-exp"); render(); }
      var tab = e.target.closest && e.target.closest("[role=tab]");
      if (tab && (e.key === "ArrowRight" || e.key === "ArrowLeft")) { var all = [].slice.call(el.querySelectorAll("[role=tab]")), i = all.indexOf(tab), n = all[(i + (e.key === "ArrowRight" ? 1 : -1) + all.length) % all.length]; S.view = n.getAttribute("data-view"); store.set("pp_spirit_view", S.view); render(); var f = el.querySelector('[data-view="' + S.view + '"]'); if (f) f.focus(); }
    });

    load().then(render, function (e) { console.warn(e); el.innerHTML = '<p class="none" style="padding:40px 24px">Spirit could not be read. Check your connection and open it again.</p>'; });
    return {
      update: function (p) { if (p.theme) el.dataset.theme = p.theme; if (p.today) today = p.today; if (p.view) S.view = p.view; if (p.reload) load().then(render); else render(); },
      state: function () { return S; }
    };
  };
})();
