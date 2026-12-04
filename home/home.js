/* Home: the Character page (Planner V2). Six stat tiles, one per pillar, then today's main thing and the next
   few tasks from Things.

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

  /* ---------------- Home ---------------- */
  var H = window.PPHome = {};
  /* hide amounts: one setting on this device, shared with Money ([ hide € ]). Not set yet = hidden here, as before; a click
     on the blurred value shows it for this visit. */
  function hideOn() { try { return localStorage.getItem("pp_hide_amounts") !== "0"; } catch (e) { return true; } }
  /* the shared depth tokens (shared/ui/tokens.css), found next to this page's own stylesheet */
  function uiTokens(o) { var c = (o && o.css) || "home/home.css", q = c.indexOf("?") >= 0 ? c.slice(c.indexOf("?")) : ""; return c.replace(/home\/home\.css.*$/, "shared/ui/tokens.css") + q; }
  H.mount = function (host, o) {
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
