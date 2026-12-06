/* Home (V2.9.1): three answers, top to bottom: How am I today (the 3D body, sleep, mood, Body Battery, the Spirit word),
   What needs me (today as a timeline), How is the week going (one row per pillar). Built by PPHomeBrief
   (supabase/functions/_shared/home.js), the same code the connector speaks from. See H.mount below.

   The Character view (V2): six stat tiles, one per pillar, then today's main thing and the next
   few tasks from Things. Now its own small view, opened from the link at the bottom of Home (H.mountCharacter).

   Home knows nothing about any pillar. It gets the list of pillars and, for each, calls the pillar's stat function
   (get_<pillar>_stat, see supabase/functions/_shared/pillars.js for the contract). A pillar without a function,
   or whose function is not built yet, shows "—" and "coming". A value is never invented.

   Also here: PPPillarPage, the plain page used for the pillars that are still to come (Spirit, Skills) and for
   Numbers and Settings: a title, what will come, and lists of what already exists, each row a link. */
(function () {
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var I = function (d) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + "</svg>"; };
  var ICON = {
    heart: I('<path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 7.5 2.8C19.5 15.4 12 20 12 20z"/><path d="M7.5 12h2.2l1.3-2.2 2 4 1.2-1.8h2.3"/>'),
    coins: I('<ellipse cx="10" cy="7.5" rx="5.5" ry="2.5"/><path d="M4.5 7.5v4c0 1.4 2.5 2.5 5.5 2.5s5.5-1.1 5.5-2.5v-4"/><path d="M8.5 16.4c.5 1.2 2.8 2.1 5.5 2.1 3 0 5.5-1.1 5.5-2.5v-4c0-1.2-1.7-2.1-4-2.4"/>'),
    line: I('<path d="M3 12h18"/><circle cx="12" cy="12" r="2.4" fill="currentColor" stroke="none"/><path d="M6 9v6M18 9v6"/>'),
    people: I('<circle cx="9" cy="8.5" r="3"/><path d="M3.5 19c.6-3 2.8-5 5.5-5s4.9 2 5.5 5"/><circle cx="16.5" cy="9.5" r="2.3"/><path d="M15.5 14.2c2.3.1 4.2 1.9 4.8 4.3"/>'),
    spark: I('<path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9z"/><path d="M18.5 16.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z"/>'),
    book: I('<path d="M12 6.5c-1.8-1.3-4.3-1.8-7.5-1.5v13c3.2-.3 5.7.2 7.5 1.5 1.8-1.3 4.3-1.8 7.5-1.5V5c-3.2-.3-5.7.2-7.5 1.5z"/><path d="M12 6.5v13"/>'),
    briefcase: I('<rect x="3.5" y="7.5" width="17" height="12" rx="2.5"/><path d="M9 7.5V6a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1.5M3.5 12.5h17"/>')
  };
  var UP = I('<path d="M12 19V5M6 11l6-6 6 6"/>'), DN = I('<path d="M12 5v14M6 13l6 6 6-6"/>'), FLAT = I('<path d="M5 12h14"/>');
  var dm = function (s) { return s ? new Date(s + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : ""; };
  var tok = function (t) { return "--c:var(--area-" + t + ");--cs:var(--area-" + t + "-soft);--ct:var(--area-" + t + "-text)"; };
  /* V2.9.2: a pillar's colour by its key first (--area-admin, --area-spirit, --area-money from shared/areas.js), the
     stored colour token only when the key has no colour of its own; never a colour written here */
  var ptok = function (key, t) { var k = key === "planner" ? "admin" : key; if (!k) return tok(t || "none"); var f = t && t !== k ? t : "none";
    return "--c:var(--area-" + k + ",var(--area-" + f + "));--cs:var(--area-" + k + "-soft,var(--area-" + f + "-soft));--ct:var(--area-" + k + "-text,var(--area-" + f + "-text))"; };

  /* ---------------- Home ---------------- */
  var H = window.PPHome = {};
  /* hide amounts: one setting on this device, shared with Money ([ hide € ]). Not set yet = hidden here, as before; a click
     on the blurred value shows it for this visit. */
  function hideOn() { try { return localStorage.getItem("pp_hide_amounts") !== "0"; } catch (e) { return true; } }
  /* the shared depth tokens (shared/ui/tokens.css), found next to this page's own stylesheet */
  function uiTokens(o) { var c = (o && o.css) || "home/home.css", q = c.indexOf("?") >= 0 ? c.slice(c.indexOf("?")) : ""; return c.replace(/home\/home\.css.*$/, "shared/ui/tokens.css") + q; }
  /* V2.9.1: the Character grid moved to its own small view (the link at the bottom of Home); Home itself is H.mount below */
  H.mountCharacter = function (host, o) {
    o = o || {};
    var root = host.shadowRoot || host.attachShadow({ mode: "open" }), theme = o.theme || "light";
    var S = { stats: {}, pending: {}, things: null, unblur: false, today: o.today || "" };
    root.innerHTML = (o.areasCss ? '<link rel="stylesheet" href="' + esc(o.areasCss) + '">' : "") + '<link rel="stylesheet" href="' + esc(uiTokens(o)) + '"><link rel="stylesheet" href="' + esc(o.css || "home/home.css") + '"><div class="hm ppui" data-theme="' + theme + '"></div>';
    var hm = root.querySelector(".hm"), pillars = (o.pillars || []).slice().sort(function (a, b) { return (a.position || 0) - (b.position || 0); });
    var call = function (name) { var a = [].slice.call(arguments, 1); return Promise.resolve(o[name] ? o[name].apply(null, a) : null); };

    function trend(s) {
      if (!s || s.value == null) return "";
      if (!s.trend) return '<span class="tr none">no comparison yet</span>';
      var word = s.trend === "up" ? "up" : s.trend === "down" ? "down" : "steady", good = s.trend_good == null ? "" : s.trend_good ? " good" : " bad";
      return '<span class="tr ' + word + good + '" aria-label="Trend: ' + word + '">' + (s.trend === "up" ? UP : s.trend === "down" ? DN : FLAT) + "<span>" + word + "</span></span>";
    }
    function tile(p) {
      var s = S.stats[p.key], loading = !s && S.pending[p.key], coming = s && s.status === "coming", noData = s && s.status === "no_data";
      var value = loading ? "…" : s ? s.display : "—", blur = p.key === "money" && s && s.value != null && !S.unblur && hideOn();
      var label = s && s.label ? s.label : (loading ? "reading…" : "");
      var foot = coming ? '<span class="tag">coming</span>' : noData ? '<span class="tr none">no data yet</span>' : trend(s);
      var asOf = s && s.as_of ? '<time datetime="' + esc(s.as_of) + '">' + (s.as_of === S.today ? "today" : "from " + dm(s.as_of)) + "</time>" : "";
      return '<button class="tile pp-glowc' + (coming ? " coming" : "") + '" data-pillar="' + esc(p.key) + '" style="' + tok(p.colour_token || "none") + '" aria-label="' + esc(p.name + ": " + (coming ? "coming" : (blur ? "hidden, tap to show" : value) + " " + label) + (s && s.as_of ? ", data from " + s.as_of : "")) + '">' +
        '<span class="th"><i class="ic">' + (ICON[p.icon] || ICON.spark) + "</i><b>" + esc(p.name) + "</b></span>" +
        '<span class="v' + (blur ? " blur" : "") + (String(value).length > 11 ? " long" : "") + '"' + (blur ? ' data-blur="1"' : "") + ">" + esc(value) + "</span>" +
        '<span class="lab">' + esc(label) + "</span>" +
        '<span class="tf">' + foot + asOf + "</span>" + (s && s.note && !coming ? '<span class="note">' + esc(s.note) + "</span>" : "") + "</button>";
    }
    function things() {
      var T = S.things; if (!T) return "";
      var row = function (t) { return '<li style="' + tok(t.token || "none") + '"><button data-item="' + esc(t.id) + '"><i class="dot"></i><span><b>' + esc(t.title) + "</b><small>" + esc(t.when || "") + (t.pillar ? " · " + esc(t.pillar) : "") + "</small></span></button></li>"; };
      return '<section class="card today"><div class="sh"><div><p class="eyebrow">Today, from Things</p><h2>' + (T.main ? "The main thing" : "No main thing picked yet") + '</h2></div><button class="btn" data-act="things">Open Things</button></div>' +
        (T.main ? '<button class="main" data-item="' + esc(T.main.id) + '" style="' + tok(T.main.token || "none") + '"><span class="star" aria-hidden="true">★</span><span><b>' + esc(T.main.title) + "</b><small>" + esc(T.main.when || "") + (T.main.pillar ? " · " + esc(T.main.pillar) : "") + "</small></span></button>" : '<p class="none">Pick one in Things; it will show here.</p>') +
        '<p class="lab2">Next</p>' + (T.next && T.next.length ? '<ul class="next">' + T.next.map(row).join("") + "</ul>" : '<p class="none">Nothing else is open for today.</p>') +
        (T.more ? '<p class="quiet">+' + T.more + " more in Things</p>" : "") + "</section>";
    }
    function draw() {
      hm.dataset.theme = theme;
      hm.innerHTML = '<div class="wrap"><header class="top"><div><p class="eyebrow">Home</p><h1>' + esc(o.title || "Character") + '</h1><p class="sub">Six pillars, one stat each. A tile opens its pillar.</p></div></header>' +
        '<section class="tiles" aria-label="The six pillars">' + pillars.map(tile).join("") + "</section>" + things() + "</div>";
    }
    function loadStats() {
      pillars.forEach(function (p) {
        S.pending[p.key] = true;
        call("getStat", p).then(function (s) { S.pending[p.key] = false; S.stats[p.key] = s || (window.PPPillars ? window.PPPillars.coming(p.key, window.PPPillars.comingLabel(p.key)) : { pillar: p.key, value: null, display: "—", label: "", status: "coming" }); },
          function () { S.pending[p.key] = false; S.stats[p.key] = { pillar: p.key, value: null, display: "—", label: "could not be read", trend: null, as_of: null, status: "no_data" }; })
          .then(function () { var el = root.querySelector('[data-pillar="' + p.key + '"]'); if (el) { var had = root.activeElement === el; el.outerHTML = tile(p); if (had) { var n = root.querySelector('[data-pillar="' + p.key + '"]'); if (n) n.focus(); } } });
      });
    }
    root.addEventListener("click", function (e) {
      var b = e.target.closest("[data-blur]"); if (b && !S.unblur) { S.unblur = true; b.classList.remove("blur"); b.removeAttribute("data-blur"); e.preventDefault(); return; }
      var t = e.target.closest("button"); if (!t) return;
      if (t.dataset.pillar) call("onOpenPillar", t.dataset.pillar);
      else if (t.dataset.item) call("onOpenItem", t.dataset.item);
      else if (t.dataset.act === "things") call("onOpenThings");
    });
    S.things = o.things ? o.things() : null; draw(); loadStats();
    return {
      update: function (d) { d = d || {}; if (d.theme) theme = d.theme; if (d.today) S.today = d.today; if (d.pillars) pillars = d.pillars.slice().sort(function (a, b) { return (a.position || 0) - (b.position || 0); }); S.things = o.things ? o.things() : S.things; draw(); if (d.refresh) loadStats(); },
      state: function () { return { stats: S.stats, pillars: pillars.map(function (p) { return p.key; }) }; }
    };
  };

  /* ---------------- Home (V2.9.1): three answers ----------------
     o.load.how()   → PPHomeBrief.howAmI(...)        block 1 (the four lines; the 3D body loads after everything else)
     o.load.needs() → PPHomeBrief.needsMe(...)       block 2 (rebuilt on every update: it reads the page's own data)
     o.load.week()  → PPHomeBrief.week(...)          block 3
     o.load.extras()→ { sync, since, nudge }         the thin sync line on top, one "since yesterday" line, the 21:00 nudge
     o.body3d(el, theme, ready) → mounts the small turning body into el (lazy, after the blocks), calls ready() once it shows; o.onOpenBody() opens Health › Body
     o.onToggle(id, repeats), o.onOpenItem(id), o.onOpenPillar(key), o.onOpenThings()
     o.character: the options for H.mountCharacter (the Character view, opened from the link at the bottom)
     Each block draws as soon as its own data is in; a missing number reads "not in yet", never 0. */
  var NOT_IN = "not in yet";
  H.mount = function (host, o) {
    o = o || {};
    var root = host.shadowRoot || host.attachShadow({ mode: "open" }), theme = o.theme || "light", L = o.load || {};
    var S = { how: null, needs: null, week: null, extras: null, err: {}, view: "home", today: o.today || "", body: "wait", charHandle: null, scrolled: false };
    root.innerHTML = (o.areasCss ? '<link rel="stylesheet" href="' + esc(o.areasCss) + '">' : "") + '<link rel="stylesheet" href="' + esc(uiTokens(o)) + '"><link rel="stylesheet" href="' + esc(o.css || "home/home.css") + '"><div class="hm ppui hb" data-theme="' + theme + '"></div>';
    var hm = root.querySelector(".hm");
    var call = function (name) { var a = [].slice.call(arguments, 1); return Promise.resolve(o[name] ? o[name].apply(null, a) : null); };
    var dateLine = function () { var d = S.today ? new Date(S.today + "T12:00:00") : new Date(); return d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }); };
    var wait = function (t) { return '<p class="wait" role="status">' + esc(t || "Reading…") + "</p>"; };

    /* block 1: how am I today */
    function howHTML() {
      var h = S.how, lines = h ? h.lines : [{ key: "sleep", label: "Sleep" }, { key: "mood", label: "Mood" }, { key: "body_battery", label: "Body Battery" }, { key: "spirit", label: "Spirit" }];
      return '<section class="card how" aria-labelledby="hbHow"><h2 id="hbHow" class="eyebrow">How am I today</h2><div class="howin">' +
        '<div class="model" role="button" tabindex="0" data-act="body" aria-label="The body, recovery view. Opens Health, Body."><span class="mslot" aria-hidden="true"></span>' + (S.body === "on" ? "" : '<span class="msil" aria-hidden="true">' + SIL + "</span>") + '<span class="mcap">Body</span></div>' +
        '<dl class="lines">' + lines.map(function (l) {
          var v = !h ? (S.err.how ? NOT_IN : "…") : l.value, miss = !h ? !!S.err.how : l.missing;
          return '<div class="ln' + (miss ? " miss" : "") + '"><dt>' + esc(l.label) + "</dt><dd><b>" + esc(v) + "</b>" + (l.note ? " <small>" + esc(l.note) + "</small>" : "") + "</dd></div>";
        }).join("") + "</dl></div></section>";
    }
    /* block 2: what needs me */
    var MIN_H = 32;   // px per hour
    function needsHTML() {
      var n = S.needs;
      if (!n) return '<section class="card needs" aria-labelledby="hbNeeds"><h2 id="hbNeeds" class="eyebrow">What needs me</h2>' + (S.err.needs ? '<p class="none">Today could not be read.</p>' : wait()) + "</section>";
      var tl = n.timeline || [], first = tl.length ? tl[0].startMin : 9 * 60, lastEnd = 0;
      tl.forEach(function (x) { lastEnd = Math.max(lastEnd, x.endMin != null ? x.endMin : x.startMin + 30); });
      var from = Math.floor(Math.min(first, n.nowMin != null ? n.nowMin : first, 7 * 60) / 60), to = Math.ceil(Math.max(lastEnd, n.nowMin != null ? n.nowMin + 30 : 0, 21 * 60) / 60);
      to = Math.min(24, Math.max(to, from + 4));
      var y = function (m) { return ((m - from * 60) / 60 * MIN_H).toFixed(1); }, H = (to - from) * MIN_H;
      var hours = ""; for (var hh = from; hh <= to; hh++) hours += '<span class="hr" style="top:' + y(hh * 60) + 'px">' + (hh < 10 ? "0" : "") + hh + ":00</span>";
      // lanes for bars that overlap (the work block keeps its own thin band)
      var lanes = [], bars = tl.filter(function (x) { return !x.point && x.kind !== "work"; });
      bars.forEach(function (b) { var i = 0; while (lanes[i] != null && lanes[i] > b.startMin) i++; lanes[i] = b.endMin; b._lane = i; });
      var nl = Math.max(1, lanes.length), wpc = 100 / nl;
      var item = function (x) {
        var cls = (x.past ? " past" : "") + (x.done ? " done" : ""), st = ptok(x.pillar, x.token || "none");
        if (x.kind === "work") return '<div class="wk' + cls + '" style="' + st + ";top:" + y(x.startMin) + "px;height:" + Math.max(14, y(x.endMin) - y(x.startMin)) + 'px" title="Work ' + esc(x.start + "–" + x.end) + '"><span>Work ' + esc(x.start + "–" + x.end) + "</span></div>";
        if (x.point) return '<div class="pt' + cls + '" style="' + st + ";top:" + y(x.startMin) + 'px">' + tick(x) + '<button type="button" class="it" data-item="' + esc(x.id || "") + '">' + (tick(x) ? "" : '<i class="dot"></i>') + "<time>" + esc(x.start) + "</time> " + esc(x.title) + "</button></div>";
        var top = +y(x.startMin), hgt = Math.max(20, +y(x.endMin) - top);
        return '<button type="button" class="bar' + cls + '" data-item="' + esc(x.id || "") + '" style="' + st + ";top:" + top + "px;height:" + hgt + "px;left:calc(" + (x._lane * wpc) + "% + 2px);width:calc(" + wpc + '% - 4px)"><time>' + esc(x.start + "–" + x.end) + "</time> <b>" + esc(x.title) + "</b></button>";
      };
      var now = n.nowMin != null && n.nowMin >= from * 60 && n.nowMin <= to * 60 ? '<div class="now" style="top:' + y(n.nowMin) + 'px" aria-label="Now, ' + esc(n.now) + '"><span>now ' + esc(n.now) + "</span></div>" : "";
      var past = n.nowMin != null ? '<div class="pastshade" style="height:' + Math.max(0, Math.min(H, +y(n.nowMin))) + 'px"></div>' : "";
      var od = n.overdue && n.overdue.count ? '<div class="od"><b>' + n.overdue.count + " overdue</b>" + n.overdue.top.map(function (t) { return '<button type="button" class="chip" data-item="' + esc(t.id || "") + '">' + esc(t.title) + "</button>"; }).join("") + (n.overdue.count > 3 ? '<button type="button" class="more" data-act="things">all in Things</button>' : "") + "</div>" : "";
      var wt = !n.waiting ? "" : '<p class="waiting"><b>Waiting on you:</b> ' + (n.waiting.items && n.waiting.items.length ? n.waiting.items.map(function (x, i) {
        var t = i === 0 ? x.text.charAt(0).toUpperCase() + x.text.slice(1) : x.text;
        return esc(t) + (x.go ? ' <button type="button" class="golink" data-go="' + esc(x.go) + '">' + esc(x.label || "Open") + "</button>" : "");
      }).join("; ") + "." : esc(n.waiting.line)) + "</p>";
      var main = n.main ? '<p class="mainline"><span aria-hidden="true">★</span> Main thing: <button type="button" data-item="' + esc(n.main.id || "") + '">' + esc(n.main.title) + "</button></p>" : "";
      var ad = n.all_day && n.all_day.length ? '<p class="allday">All day: ' + n.all_day.map(function (x) { return '<button type="button" data-item="' + esc(x.id || "") + '" style="' + ptok(x.pillar, x.token || "none") + '"><i class="dot"></i>' + esc(x.title) + "</button>"; }).join(" ") + "</p>" : "";
      var un = n.untimed && n.untimed.length ? '<div class="untimed"><p class="lab2">No time set</p><ul>' + n.untimed.slice(0, 6).map(function (x) { return '<li style="' + ptok(x.pillar, x.token || "none") + '">' + tick(x) + '<button type="button" class="it" data-item="' + esc(x.id || "") + '"><i class="dot"></i>' + esc(x.title) + "</button></li>"; }).join("") + "</ul>" + (n.untimed.length > 6 ? '<button type="button" class="more" data-act="things">+' + (n.untimed.length - 6) + " more in Things</button>" : "") + "</div>" : "";
      // V2.9.2: the day axis (morning to evening) and the now marker stay on an empty day; the calm line sits on the axis
      var calmY = n.nowMin != null && n.nowMin >= from * 60 && n.nowMin <= to * 60 - 60 ? +y(n.nowMin) + 26 : +y(12 * 60);
      var calmOn = n.empty ? '<p class="calm on" style="top:' + calmY.toFixed(1) + 'px">' + esc(n.empty_line) + "</p>" : "";
      var body =
        '<div class="tlwrap' + (n.empty ? " emptyday" : "") + '" tabindex="0" aria-label="Today, from morning to evening"><div class="tl" style="height:' + H + 'px">' + '<div class="hours" aria-hidden="true">' + hours + '</div><div class="track">' + past + tl.filter(function (x) { return x.kind === "work"; }).map(item).join("") +
        '<div class="lanes">' + bars.map(item).join("") + "</div>" + tl.filter(function (x) { return x.point; }).map(item).join("") + calmOn + now + "</div></div></div>";
      return '<section class="card needs" aria-labelledby="hbNeeds"><h2 id="hbNeeds" class="eyebrow">What needs me</h2>' + main + ad + body + un + od + wt + "</section>";
    }
    function tick(x) {
      if (!x.id || x.kind === "event" || x.kind === "block" || x.kind === "work" || x.kind === "habit") return "";
      return '<button type="button" class="tick' + (x.done ? " on" : "") + '" data-tick="' + esc(x.id) + '"' + (x.repeats ? ' data-rep="1"' : "") + ' aria-pressed="' + !!x.done + '" aria-label="' + (x.done ? "Done: " : "Tick off: ") + esc(x.title) + '"><span aria-hidden="true">' + (x.done ? "✓" : "") + "</span></button>";
    }
    /* block 3: how is the week going */
    function weekHTML() {
      var w = S.week;
      var head = '<section class="card week" aria-labelledby="hbWeek"><h2 id="hbWeek" class="eyebrow">How is the week going</h2>';
      if (!w) return head + (S.err.week ? '<p class="none">The week could not be read.</p>' : wait()) + "</section>";
      /* V2.9.2: the pillar's own stat is the main number (the same value as its page, the Character view and
         get_character); this week against the usual week is the small second line with its bar. Money stays blurred
         while amounts are hidden (one tap shows it for this visit). */
      return head + '<ul class="rows">' + w.map(function (r) {
        var bar = r.status === "ok" && r.bar ? '<span class="trk" aria-hidden="true"><span class="fill" style="width:' + r.bar.value + '%"></span>' + (r.bar.usual != null ? '<span class="usual" style="left:' + r.bar.usual + '%"></span>' : "") + "</span>" : '<span class="trk empty" aria-hidden="true"></span>';
        var has = r.main != null, blur = has && r.pillar === "money" && !S.unblur && hideOn();
        var mainTxt = has ? r.main : r.main_status === "coming" || r.status === "coming" ? "" : "—";
        var main = '<span class="pv' + (has ? "" : " none") + '"><b class="pvn' + (blur ? " blur" : "") + (String(mainTxt).length > 12 ? " long" : "") + '"' + (blur ? ' data-blur="1"' : "") + ">" + esc(mainTxt) + "</b>" +
          (has && r.main_label ? "<small>" + esc(r.main_label) + "</small>" : !has && r.stat && r.stat.label ? "<small>" + esc(r.stat.label) + ", no data yet</small>" : "") + "</span>";
        var second = r.status === "coming" ? (has ? "" : '<span class="tag">coming</span>') : esc(r.second != null ? r.second : r.line.indexOf(r.name + ": ") === 0 ? r.line.slice(r.name.length + 2) : r.line);
        var aria = (r.main_line ? (blur ? r.name + ": hidden, tap to show" : r.main_line) + ". " : "") + (r.second ? "This week: " + r.second + ". " : "") + "Opens " + r.name + ".";
        return '<li><button type="button" class="pr ' + esc(r.status) + (has ? " hasmain" : "") + '" data-pillar="' + esc(r.pillar) + '" style="' + ptok(r.pillar, r.token || "none") + '" aria-label="' + esc(aria) + '"><span class="pn"><i class="dot"></i>' + esc(r.name) + "</span>" + main +
          '<span class="ps2">' + (r.status === "coming" ? "" : bar) + '<span class="ps">' + second + "</span></span></button></li>";
      }).join("") + '</ul><p class="legend"><span class="lgfill" aria-hidden="true"></span> this week so far <span class="lgmark" aria-hidden="true"></span> my usual week (last eight weeks)</section>';
    }
    function topHTML() { var x = S.extras; return x && x.sync ? '<p class="syncline" role="status">' + esc(x.sync.line) + "</p>" : ""; }
    function tailHTML() {
      var x = S.extras || {};
      return (x.since ? '<p class="since">' + esc(x.since.line) + "</p>" : "") + (x.nudge ? '<p class="nudge">' + esc(x.nudge) + "</p>" : "") +
        '<p class="charlink"><button type="button" class="pp-link" data-act="character">The Character view: one stat per pillar</button></p>';
    }
    function draw() {
      hm.dataset.theme = theme;
      if (S.view === "character") return drawCharacter();
      var sc = hm.querySelector(".tlwrap"), st = sc ? sc.scrollTop : null;
      hm.innerHTML = '<div class="wrap bw">' + '<div class="top-sync">' + topHTML() + "</div>" + '<header class="top hbtop"><h1>Today <span class="sub">' + esc(dateLine()) + "</span></h1></header>" +
        '<div class="hb-grid"><div class="b1">' + howHTML() + '</div><div class="b2">' + needsHTML() + '</div><div class="b3">' + weekHTML() + "</div></div>" + '<div class="tail">' + tailHTML() + "</div></div>";
      keepBody();
      var sc2 = hm.querySelector(".tlwrap");
      if (sc2) { if (st != null && S.scrolled) sc2.scrollTop = st; else if (S.needs && S.needs.nowMin != null) { var nowEl = sc2.querySelector(".now"); if (nowEl) { sc2.scrollTop = Math.max(0, nowEl.offsetTop - 70); S.scrolled = true; } } }
    }
    function part(sel, html) { var el = hm.querySelector(sel); if (!el) return draw(); var sc = el.querySelector(".tlwrap"), st = sc ? sc.scrollTop : null; el.innerHTML = html; keepBody(); var sc2 = el.querySelector(".tlwrap"); if (sc2) { if (st != null && S.scrolled) sc2.scrollTop = st; else { var nowEl = sc2.querySelector(".now"); if (nowEl) { sc2.scrollTop = Math.max(0, nowEl.offsetTop - 70); S.scrolled = true; } } } }
    // the WebGL canvas survives redraws: the viewer's element moves into the new slot
    function keepBody() { var slot = hm.querySelector(".mslot"); if (!slot) return; if (!S.vel) S.vel = slot.firstChild || null; else if (S.vel.parentNode !== slot) slot.appendChild(S.vel); }
    function drawCharacter() {
      hm.innerHTML = '<div class="wrap bw"><p class="back"><button type="button" class="btn" data-act="home">← Home</button></p><div class="charhost"></div></div>';
      S.charHandle = H.mountCharacter(hm.querySelector(".charhost"), Object.assign({}, o.character || {}, { css: o.css, areasCss: o.areasCss, theme: theme, today: S.today, pillars: o.pillars || [], title: "Character" }));
    }
    function load(which) {
      var go = function (k, sel, html) {
        if (!L[k]) { S.err[k] = true; return Promise.resolve(); }
        return Promise.resolve().then(function () { return L[k](); }).then(function (v) { S[k] = v; S.err[k] = false; }, function (e) { S.err[k] = true; if (window.console) console.warn("Home: " + k, e); })
          .then(function () { if (S.view === "home") part(sel, html()); });
      };
      var all = [];
      if (which.needs) all.push(go("needs", ".b2", needsHTML));
      if (which.how) all.push(go("how", ".b1", howHTML));
      if (which.week) all.push(go("week", ".b3", weekHTML));
      if (which.extras) all.push(go("extras", ".tail", tailHTML).then(function () { if (S.view === "home") part(".top-sync", topHTML()); }));
      return Promise.all(all);
    }
    /* the 3D body: only after the blocks are in (or after 2.5 s), when the browser is idle; never on the first screen's path */
    function body3d() {
      if (S.body !== "wait" || !o.body3d) return; S.body = "loading";
      var idle = window.requestIdleCallback || function (f) { return setTimeout(f, 300); };
      idle(function () {
        var slot = hm.querySelector(".mslot"); if (!slot || S.view !== "home") { S.body = "wait"; return; }
        // the quiet figure stays until the model is ready (or for good when it cannot load)
        var ready = function () { S.body = "on"; S.vel = slot.firstChild || S.vel; keepBody(); var s = hm.querySelector(".msil"); if (s) s.remove(); };
        Promise.resolve(o.body3d(slot, theme, ready)).then(function (ok) { if (!ok) S.body = "off"; }, function () { S.body = "off"; });
      }, { timeout: 4000 });
    }
    root.addEventListener("keydown", function (e) { var m = e.target.closest && e.target.closest('[data-act="body"]'); if (m && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); call("onOpenBody"); } });
    root.addEventListener("click", function (e) {
      if (e.target.closest('[data-act="body"]')) return call("onOpenBody");
      var t = e.target.closest("button"); if (!t) return;
      if (t.dataset.tick) { t.disabled = true; call("onToggle", t.dataset.tick, !!t.dataset.rep).then(function () { t.disabled = false; }, function () { t.disabled = false; }); return; }
      if (t.dataset.act === "character") { S.view = "character"; draw(); return; }
      if (t.dataset.act === "home") { S.view = "home"; S.charHandle = null; draw(); return; }
      if (t.dataset.act === "things") return call("onOpenThings");
      if (t.dataset.go) return call("onGo", t.dataset.go);
      var bl = e.target.closest(".week [data-blur]"); if (bl && !S.unblur) { S.unblur = true; root.querySelectorAll(".week [data-blur]").forEach(function (b) { b.classList.remove("blur"); b.removeAttribute("data-blur"); }); return; }
      if (t.dataset.pillar && t.closest(".week")) return call("onOpenPillar", t.dataset.pillar);
      if (t.dataset.item) return call("onOpenItem", t.dataset.item);
    });
    root.addEventListener("scroll", function (e) { if (e.target && e.target.classList && e.target.classList.contains("tlwrap")) S.scrolled = true; }, true);
    draw();
    var first = load({ needs: true, how: true, week: true, extras: true });
    var t25 = setTimeout(body3d, 2500); first.then(function () { clearTimeout(t25); body3d(); });
    return {
      update: function (d) {
        d = d || {}; if (d.theme && d.theme !== theme) { theme = d.theme; if (o.onTheme) o.onTheme(theme); }
        if (d.today && d.today !== S.today) { S.today = d.today; d.refresh = true; }
        if (d.pillars) o.pillars = d.pillars;
        if (S.view === "character") { if (S.charHandle) S.charHandle.update({ theme: theme, today: S.today, pillars: o.pillars, refresh: d.refresh }); return; }
        hm.dataset.theme = theme;
        load(d.refresh ? { needs: true, how: true, week: true, extras: true } : { needs: true });
      },
      state: function () { return { view: S.view, how: S.how, needs: S.needs, week: S.week, extras: S.extras, body: S.body }; }
    };
  };
  // a quiet figure while the 3D body loads (or when the device cannot show it)
  var SIL = '<svg viewBox="0 0 40 100" fill="currentColor"><circle cx="20" cy="9" r="7"/><path d="M11 19h18l4 30-4 1-3-22v70h-5V60h-2v38h-5V28L11 50l-4-1z"/></svg>';

  /* ---------------- a plain page: what will come, and what already exists ---------------- */
  var G = window.PPPillarPage = {};
  G.mount = function (host, o) {
    o = o || {};
    var root = host.shadowRoot || host.attachShadow({ mode: "open" }), theme = o.theme || "light", model = o.model;
    root.innerHTML = (o.areasCss ? '<link rel="stylesheet" href="' + esc(o.areasCss) + '">' : "") + '<link rel="stylesheet" href="' + esc(uiTokens(o)) + '"><link rel="stylesheet" href="' + esc(o.css || "home/home.css") + '"><div class="hm pg ppui" data-theme="' + theme + '"></div>';
    var hm = root.querySelector(".hm");
    function draw() {
      var m = typeof model === "function" ? model() : model; hm.dataset.theme = theme;
      var sec = function (s) {
        var items = (s.items || []).map(function (it) { return "<li>" + (it.act ? '<button data-act="' + esc(it.act) + '"' + (it.arg != null ? ' data-arg="' + esc(it.arg) + '"' : "") + ">" : '<div class="row">') + "<span><b>" + esc(it.title) + "</b>" + (it.sub ? "<small>" + esc(it.sub) + "</small>" : "") + "</span>" + (it.meta ? "<em>" + esc(it.meta) + "</em>" : "") + (it.act ? "</button>" : "</div>") + "</li>"; }).join("");
        return '<section class="card"><div class="sh"><div><h2>' + esc(s.title) + "</h2>" + (s.note ? '<p class="quiet">' + esc(s.note) + "</p>" : "") + "</div>" + (s.more ? '<button class="btn" data-act="' + esc(s.more.act) + '"' + (s.more.arg != null ? ' data-arg="' + esc(s.more.arg) + '"' : "") + ">" + esc(s.more.label) + "</button>" : "") + "</div>" +
          (items ? '<ul class="list">' + items + "</ul>" : '<p class="none">' + esc(s.empty || "Nothing here yet.") + "</p>") + "</section>";
      };
      hm.style.cssText = m.token ? tok(m.token) : "";
      hm.innerHTML = '<div class="wrap"><header class="top"><div><p class="eyebrow' + (m.token ? " ar" : "") + '">' + esc(m.eyebrow || "") + "</p><h1>" + esc(m.title) + "</h1>" + (m.intro ? '<p class="sub">' + esc(m.intro) + "</p>" : "") + "</div>" +
        (m.stat ? '<div class="statbox"><span class="v">' + esc(m.stat.display) + '</span><span class="lab">' + esc(m.stat.label) + "</span>" + (m.stat.status === "coming" ? '<span class="tag">coming</span>' : "") + "</div>" : "") + "</header>" +
        (m.coming && m.coming.length ? '<section class="card soon"><h2>What will come here</h2><ul class="soonlist">' + m.coming.map(function (c) { return "<li>" + esc(c) + "</li>"; }).join("") + "</ul></section>" : "") +
        '<div class="grid">' + (m.sections || []).map(sec).join("") + "</div></div>";
    }
    root.addEventListener("click", function (e) { var t = e.target.closest("button[data-act]"); if (t && o.onAct) o.onAct(t.dataset.act, t.dataset.arg); });
    draw();
    return { update: function (d) { d = d || {}; if (d.theme) theme = d.theme; if (d.model) model = d.model; draw(); } };
  };
})();
