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
      /* V2.9.3: a stat that carries the pillar's Score shows the score as the number (none in grief) and "set by you" */
      var sco = s && s.score && typeof s.score === "object" ? s.score : null, you = sco ? !!sco.set_by_you && !sco.grief : !!(s && s.set_by_you && !s.grief);
      if (sco) s = Object.assign({}, s, { display: sco.grief ? "" : sco.score == null ? "—" : String(sco.score), value: sco.grief ? null : sco.score, label: sco.grief ? "" : (s.label || "score, of 100") });
      var value = loading ? "…" : s ? s.display : "—", blur = !sco && p.key === "money" && s && s.value != null && !S.unblur && hideOn();
      var label = (s && s.label ? s.label : (loading ? "reading…" : "")) + (you ? " · set by you" : "");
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
  /* V2.9.3: Home shows one chosen day (S.date; today by default). ‹ › next to the day name, ← / → on a keyboard (not
     while typing), a swipe on a phone, and [ Today ] jump between days. Every block follows the day:
     o.load.how(date), o.load.needs(date), o.load.week(date) (that day's week), o.load.happened(date) → { workouts,
     stays, done } for today and past days (what happened: workouts and place stays on the timeline). The now marker
     shows only on today; a past day is read-only except its ticks (o.onToggle(id, repeats, date)). o.onDate(date)
     tells the page (it keeps the day in the address, #home/<date>); update({ date }) shows a day from outside. */
  var NOT_IN = "not in yet";
  var addDay = function (d, n) { var x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  var mondayOf = function (d) { var x = new Date(d + "T12:00:00Z"); return addDay(d, -((x.getUTCDay() + 6) % 7)); };
  H.addDay = addDay;
  /* the day's name in the header: Today, Yesterday, Tomorrow, else its weekday */
  H.dayName = function (date, today) { if (!date || date === today) return "Today"; if (date === addDay(today, -1)) return "Yesterday"; if (date === addDay(today, 1)) return "Tomorrow"; return new Date(date + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" }); };
  /* V2.9.6: Home is an operational Today page that fits one desktop screen:
     My stats      the seven pillar score rings (PPScores, the numbers get_character gives; V2.9.7: always with their
                   numbers, a past day shows that day's, Quiet mode alone hides them), energy (sleep score and hours,
                   Body Battery as a bar), mood (or a quick "how are you?"), the workout or days since the last one, and
                   the body (head to knees, a tall well sized by the layout) with the trained muscles and body notes
     What needs me at most five things (P0s and tasks due, the next event, the planned workout on a gym day, waiting items),
                   the rest one click away; the done list shows only what was ticked off on the shown day
     Today so far  the day's two lanes (Planned, Gathered by pillar) from waking on, full height, opening at now
     V2.9.7: two wide columns that fill the screen (DECISIONS.md "Home: design directions"): the left slab holds the
     rings, the vitals, What needs me and the body; the right slab is the day's lanes.
     "How is the week going" moved to the Character view (the link at the bottom). The day arrows stay.
     o.load.mine(date) → { scores, streak, gym, notes } (index.html homeMine); o.onMood(emotion, date) saves today's mood. */
  H.mount = function (host, o) {
    o = o || {};
    var root = host.shadowRoot || host.attachShadow({ mode: "open" }), theme = o.theme || "light", L = o.load || {};
    var S = { how: null, needs: null, week: null, extras: null, happened: null, mine: null, err: {}, view: "home", today: o.today || "", body: "wait", charHandle: null, scrolled: false, seq: 0, weekOf: null, more: false, html: null, tipKey: null };
    S.date = o.date && /^\d{4}-\d{2}-\d{2}$/.test(o.date) ? o.date : S.today;
    var mode = function () { return !S.today || S.date === S.today ? "today" : S.date < S.today ? "past" : "future"; };
    root.innerHTML = (o.areasCss ? '<link rel="stylesheet" href="' + esc(o.areasCss) + '">' : "") + '<link rel="stylesheet" href="' + esc(uiTokens(o)) + '"><link rel="stylesheet" href="' + esc(o.css || "home/home.css") + '"><div class="hm ppui hb" data-theme="' + theme + '"></div>';
    var hm = root.querySelector(".hm");
    var call = function (name) { var a = [].slice.call(arguments, 1); return Promise.resolve(o[name] ? o[name].apply(null, a) : null); };
    var dateLine = function () { var d = S.date ? new Date(S.date + "T12:00:00") : new Date(); return d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }) + (S.date && S.today && S.date.slice(0, 4) !== S.today.slice(0, 4) ? " " + S.date.slice(0, 4) : ""); };
    var wait = function (t) { return '<p class="wait" role="status">' + esc(t || "Reading…") + "</p>"; };
    var pad2 = function (v) { return (v < 10 ? "0" : "") + v; };
    var RING = ["health", "money", "time", "work", "people", "spirit", "admin"], RNAME = { health: "Health", money: "Money", time: "Time", work: "Work", people: "People", spirit: "Spirit", admin: "Admin" };
    var EMO = (window.PPMood && window.PPMood.EMOTIONS) || ["happy", "calm", "sad", "angry", "anxious", "tired", "overwhelmed"];

    /* ---------- the left slab: the seven rings, the day's vitals, the body ---------- */
    var RC = 2 * Math.PI * 26;
    function ringHTML(k, sc, i, ahead) {
      var s = sc && sc[k], quiet = !!(s && (s.quiet || s.grief)), v = s && !quiet && s.score != null ? Math.round(s.score) : null;
      var dash = v == null ? 0 : RC * Math.max(0, Math.min(100, v)) / 100, nm = RNAME[k], mvd = s && !quiet && s.explain ? String(s.explain.moved || "") : "";
      var mv = /^(Up|Down) (\d+)/.exec(mvd), flat = /^About the same/.test(mvd), you = !!(s && !quiet && s.set_by_you);
      var tr = v == null ? "" : mv ? '<i class="tr ' + (mv[1] === "Up" ? "up" : "dn") + '" aria-hidden="true">' + (mv[1] === "Up" ? "↑" : "↓") + mv[2] + "</i>" : flat ? '<i class="tr fl" aria-hidden="true">→</i>' : "";
      var aria = nm + (quiet ? ", hidden while Quiet mode is on" : v == null ? (ahead ? ", no score for a day ahead" : ", no score yet") : ", " + v + " of 100" + (mv ? ", " + mv[1].toLowerCase() + " " + mv[2] + " on a week before" : flat ? ", about the same as a week before" : "") + (you ? ", set by you" : "")) + ". Opens " + nm + ".";
      return '<button type="button" class="rg' + (quiet ? " quiet" : "") + (v == null ? " none" : "") + '" data-pillar="' + k + '" style="' + ptok(k) + ";--i:" + i + '" aria-label="' + esc(aria) + '" title="' + esc(aria) + '">' +
        '<span class="rd"><svg viewBox="0 0 60 60" aria-hidden="true"><circle class="rt" cx="30" cy="30" r="26"/><circle class="rf" cx="30" cy="30" r="26" style="--C:' + RC.toFixed(1) + '" stroke-dasharray="' + dash.toFixed(1) + " " + RC.toFixed(1) + '" transform="rotate(-90 30 30)"/></svg>' +
        '<b aria-hidden="true">' + (v == null ? (quiet ? "·" : "–") : v) + "</b></span>" +
        '<span class="rn" aria-hidden="true">' + nm + tr + "</span>" + (you ? '<em class="you" aria-hidden="true">set by you</em>' : "") + "</button>";
    }
    function ringsHTML() {
      var m = S.mine, md = mode(), sc = m && m.scores, ahead = md === "future";
      var title = md === "past" ? "How that day stood" : ahead ? "A day ahead" : "My stats";
      var quiet = !ahead && sc && RING.some(function (k) { return sc[k] && (sc[k].quiet || sc[k].grief); });
      var note = ahead ? "Scores are for days that have happened." : quiet ? 'Quiet mode is on, so the numbers are hidden. <button type="button" class="golink" data-go="settings">Settings</button>' :
        m && !sc ? "The scores could not be read just now." : S.err.mine ? "The scores could not be read just now." : "";
      return '<section class="rsec" aria-labelledby="hbStats"><div class="ph"><h2 id="hbStats" class="eyebrow">' + title + "</h2>" + (note ? '<p class="rnote">' + note + "</p>" : "") + "</div>" +
        '<div class="rgs' + (ahead ? " ahead" : "") + (!m && !S.err.mine ? " wait" : "") + '" role="group" aria-label="The seven pillar scores">' + RING.map(function (k, i) { return ringHTML(k, ahead ? null : sc, i, ahead); }).join("") + "</div></section>";
    }
    // V2.9.8: the quiet "last updated" line per source (Garmin under Energy, Hevy under Training), today only; never a warning
    function srcLine(k) {
      var h = S.how, n = h && mode() === "today" && (h.sources || []).filter(function (x) { return x.source === k; })[0];
      return n && n.text ? '<p class="src">' + esc(n.text) + "</p>" : "";
    }
    function vitalsHTML() {
      var h = S.how, m = S.mine, md = mode(), dots = '<span class="miss">…</span>', nope = function (t) { return '<span class="miss">' + esc(t) + "</span>"; };
      // energy: sleep score and hours, Body Battery as a bar
      var sl = h && h.sleep, bb = h && h.body_battery, bbn = bb && bb.number != null ? Math.max(0, Math.min(100, Math.round(bb.number))) : null;
      var energy = '<div class="vt en" style="' + ptok("health") + '"><p class="sl">Energy</p>' +
        '<p class="vv">' + (!h ? (S.err.how ? nope(NOT_IN) : dots) : sl && !sl.missing ? (sl.score != null ? "<b>" + Math.round(sl.score) + "</b><small>sleep</small>" : "") + (sl.hours ? '<span class="hrs">' + esc(sl.hours) + "</span>" : "") : nope(md === "future" ? "not yet" : "sleep " + NOT_IN)) + "</p>" +
        '<div class="bat' + (bbn == null ? " none" : "") + '" role="img" aria-label="Body Battery ' + (bbn == null ? NOT_IN : bbn + " of 100" + (bb.note ? ", " + bb.note : "")) + '"><span class="bb"><span class="bf" style="width:' + (bbn || 0) + '%"></span></span>' +
        '<small aria-hidden="true">Body Battery ' + (bbn == null ? (md === "future" ? "not yet" : NOT_IN) : "<b>" + bbn + "</b>" + (bb.note ? " · " + esc(bb.note) : "")) + "</small></div>" + srcLine("garmin") + "</div>";
      // mood: the word, or a quick "how are you?" on today
      var mo = h && h.mood, mine = mo && mo.by === "you", ask = md === "today" && h && !mine;
      var mood = '<div class="vt mo" style="' + ptok("spirit") + '"><p class="sl">Mood</p><p class="vv">' + (!h ? (S.err.how ? nope(NOT_IN) : dots) : mo && !mo.missing ? '<b class="w">' + esc(mo.value) + "</b><small>" + esc(mo.note || "") + "</small>" : nope(md === "future" ? "not yet" : "no check-in")) + "</p>" +
        (ask ? '<div class="ask" role="group" aria-label="How are you?"><span>How are you?</span>' + EMO.map(function (e) { return '<button type="button" class="emo" data-mood="' + esc(e) + '">' + esc(e) + "</button>"; }).join("") + "</div>" : "") + "</div>";
      // training: that day's workout, or whole days since the last one
      var stk = m && m.streak, here = m && m.gym && m.gym.trained;
      var train = '<div class="vt sk" style="' + ptok("health") + '"><p class="sl">Training</p><p class="vv">' + (!m ? (S.err.mine ? nope(NOT_IN) : dots) : here ? '<b class="w">Trained</b><small>' + esc(here) + "</small>" :
        stk ? "<b>" + stk.days + "</b><small>" + (stk.days === 1 ? "day" : "days") + " since the last workout</small>" : nope("no workout saved yet")) + "</p>" + srcLine("hevy") + "</div>";
      return '<div class="vits" role="group" aria-label="Energy, mood and training">' + energy + mood + train + "</div>";
    }
    // the body: a tall well sized by the layout alone (nothing jumps when the model arrives); the page paints the muscles
    function bodyHTML() {
      return '<div class="well" role="button" tabindex="0" data-act="body" aria-label="The body: trained muscles and body notes. Opens Health, Body."><span class="mslot" aria-hidden="true"></span>' + (S.body === "on" ? "" : '<span class="msil" aria-hidden="true">' + SIL + "</span>") + '<span class="floor" aria-hidden="true"></span></div>';
    }
    function binfoHTML() {
      var m = S.mine, md = mode(), mu = m && m.muscles, here = m && m.gym && m.gym.trained, when = md === "today" ? "today" : "that day";
      var tr = !m ? "" : mu && mu.main && mu.main.length ? '<p class="sl">Trained ' + when + '</p><p class="mus" style="' + ptok("health") + '">' + mu.main.map(function (x) { return '<span class="mc">' + esc(x) + "</span>"; }).join("") + (mu.also && mu.also.length ? '<span class="ma">also ' + esc(mu.also.slice(0, 4).join(", ")) + "</span>" : "") + "</p>" :
        '<p class="sl">Trained ' + when + '</p><p class="bnone">' + (here ? esc(here) : md === "future" ? "Not yet." : "No workout " + when + ".") + "</p>";
      var notes = !m ? "" : '<p class="sl">Body notes</p>' + (m.notes && m.notes.length ? '<ul class="bnotes">' + m.notes.slice(0, 3).map(function (n) { return '<li class="' + (n.highlight ? "hl" : "") + '">' + esc(n.title) + (n.state && n.state !== "watch" ? " <small>" + esc(n.state) + "</small>" : "") + "</li>"; }).join("") + (m.notes.length > 3 ? '<li class="more">+' + (m.notes.length - 3) + " more</li>" : "") + "</ul>" : '<p class="bnone">None open.</p>');
      return '<div class="bcol">' + tr + '</div><div class="bcol">' + notes + "</div>";
    }

    /* ---------- block 2: What needs me ---------- */
    function vNormT(t) { return String(t || "").toLowerCase().replace(/\s+/g, " ").trim(); }
    function needList() {
      var n = S.needs, md = mode(), m = S.mine, out = [], seen = {};
      if (!n) return null;
      var occ = (n.lanes_in && n.lanes_in.occs) || [], nowMin = n.nowMin;
      var add = function (x) { if (x.id && seen[x.id]) return; if (x.id) seen[x.id] = 1; out.push(x); };
      var isTask = function (x) { return x.kind === "task" || x.kind === "deadline"; };
      // P0s first (overdue or today), then the next event, the planned workout, the rest of today's tasks, overdue, waiting
      (n.overdue && n.overdue.all || []).filter(function (x) { return x.priority === "P0"; }).forEach(function (x) { add({ id: x.id, title: x.title, pillar: x.pillar, p0: true, tick: true, when: "overdue" }); });
      occ.filter(function (x) { return isTask(x) && !x.done && x.priority === "P0"; }).forEach(function (x) { add({ id: x.id, title: x.title, pillar: x.pillar, p0: true, tick: true, repeats: x.repeats, when: x.time || "today" }); });
      if (md !== "past") {
        var ev = occ.filter(function (x) { return (x.kind === "event" || x.kind === "block") && x.time && (md === "future" || nowMin == null || toMin(x.time) + (x.minutes || 0) > nowMin); }).sort(function (a, b) { return a.time.localeCompare(b.time); })[0];
        if (ev) add({ id: ev.id, title: ev.title, pillar: ev.pillar, when: ev.time, ev: true });
        if (m && m.gym && m.gym.day && !m.gym.trained && m.gym.routine) add({ id: null, title: "Workout: " + m.gym.routine, pillar: "health", when: "gym day", act: "training" });
      }
      occ.filter(function (x) { return isTask(x) && !x.done && x.priority !== "P0"; }).sort(function (a, b) { return String(a.time || "99").localeCompare(String(b.time || "99")); }).forEach(function (x) { add({ id: x.id, title: x.title, pillar: x.pillar, tick: true, repeats: x.repeats, when: x.time || "today", pr: x.priority }); });
      (n.overdue && n.overdue.all || []).filter(function (x) { return x.priority !== "P0"; }).forEach(function (x) { add({ id: x.id, title: x.title, pillar: x.pillar, tick: true, when: "overdue", late: true }); });
      if (md === "today" && n.waiting) n.waiting.items.forEach(function (w) { add({ id: null, title: w.text.charAt(0).toUpperCase() + w.text.slice(1), pillar: null, wait: true, go: w.go, label: w.label }); });
      return out;
    }
    var toMin = function (t) { var mm = /^(\d{1,2}):(\d{2})/.exec(String(t || "")); return mm ? +mm[1] * 60 + +mm[2] : null; };
    function needsHTML() {
      var n = S.needs, md = mode();
      var title = md === "past" ? "What was due" : md === "future" ? "What is planned" : "What needs me";
      var head = '<section class="needs" aria-labelledby="hbNeeds"><h2 id="hbNeeds" class="eyebrow">' + title + "</h2>";
      if (!n) return head + (S.err.needs ? '<p class="none">' + (md === "today" ? "Today" : "This day") + " could not be read.</p>" : wait()) + "</section>";
      // V2.9.9: the main thing shows once, as the starred line with its own done / tomorrow controls, and never again in the list
      var mainId = md === "today" && n.main ? n.main.id || null : null, mainT = mainId ? vNormT(n.main.title) : null;
      var list = needList().filter(function (x) { return !mainId || (x.id !== mainId && !(x.id == null && vNormT(x.title) === mainT)); }), MAX = 5, shown = S.more ? list : list.slice(0, MAX);
      var main = md === "today" && n.main ? '<div class="mainline"><span aria-hidden="true">★</span><span class="ml-k">Main thing:</span> ' + (mainId && o.onToggle ? tick({ id: mainId, title: n.main.title, kind: "task", done: !!n.main.done }) : "") + '<button type="button" class="ml-t" data-item="' + esc(mainId || "") + '">' + esc(n.main.title) + "</button>" +
        (mainId && o.onTomorrow && !n.main.done ? '<button type="button" class="ml-tm" data-tomorrow="' + esc(mainId) + '" aria-label="Move ' + esc(n.main.title) + ' to tomorrow">Tomorrow</button>' : "") + "</div>" : "";
      var row = function (x) {
        var lead = x.tick && x.id ? tick({ id: x.id, title: x.title, kind: "task", repeats: x.repeats }) : '<i class="dot" aria-hidden="true"></i>';
        var btn = x.wait ? '<span class="it" title="' + esc(x.title) + '">' + esc(x.title) + "</span>" + (x.go ? '<button type="button" class="golink" data-go="' + esc(x.go) + '">' + esc(x.label || "Open") + "</button>" : "") :
          x.act ? '<button type="button" class="it" data-open="' + esc(x.act) + '">' + esc(x.title) + "</button>" :
          '<button type="button" class="it"' + (x.id ? ' data-item="' + esc(x.id) + '"' : "") + ">" + esc(x.title) + "</button>";
        return '<li class="nd' + (x.p0 ? " p0" : "") + (x.wait ? " wt" : "") + (x.late ? " late" : "") + '" style="' + ptok(x.pillar || null, "none") + '">' + lead + btn + (x.when ? '<small class="wh">' + esc(x.p0 ? "P0 · " + x.when : x.when) + "</small>" : "") + "</li>";
      };
      var more = list.length > MAX ? '<button type="button" class="more" data-act="more" aria-expanded="' + S.more + '">' + (S.more ? "Show fewer" : "+" + (list.length - MAX) + " more") + "</button>" : "";
      var empty = list.length ? "" : '<p class="none">' + esc(md === "past" ? "Nothing was due that day." : md === "future" ? "Nothing planned yet." : "Nothing needs you right now.") + "</p>";
      // done: only what was ticked off on the shown day (by its done date)
      var hp = S.happened && S.happened.date === S.date ? S.happened : null, dn = md === "future" ? [] : ((hp && hp.done) || []);
      var done = dn.length ? '<div class="donel"><p class="sl">Done ' + (md === "today" ? "today" : "that day") + ' <small>' + dn.length + "</small></p><ul>" + dn.slice(0, 4).map(function (x) {
        return '<li style="' + ptok(x.pillar || null, "none") + '">' + (x.id ? tick({ id: x.id, title: x.title, kind: "task", done: true, repeats: x.repeats }) : '<i class="dot" aria-hidden="true"></i>') + '<button type="button" class="it"' + (x.id ? ' data-item="' + esc(x.id) + '"' : "") + ">" + esc(x.title) + "</button>" + (x.time ? '<small class="wh">' + esc(x.time) + "</small>" : "") + "</li>";
      }).join("") + (dn.length > 4 ? '<li class="more">+' + (dn.length - 4) + " more</li>" : "") + "</ul></div>" : "";
      return head + main + '<ul class="nlist">' + shown.map(row).join("") + "</ul>" + more + empty + done + "</section>";
    }
    function tick(x) {
      if (!x.id || x.kind === "event" || x.kind === "block" || x.kind === "work" || x.kind === "habit") return "";
      return '<button type="button" class="tick' + (x.done ? " on" : "") + '" data-tick="' + esc(x.id) + '"' + (x.repeats ? ' data-rep="1"' : "") + ' aria-pressed="' + !!x.done + '" aria-label="' + (x.done ? "Done: " : "Tick off: ") + esc(x.title) + '"><span aria-hidden="true">' + (x.done ? "✓" : "") + "</span></button>";
    }

    /* ---------- the right slab: the day in two lanes (Planned | Gathered by pillar), full height, opening at now ---------- */
    function todayHTML() {
      var n = S.needs, md = mode(), B = window.PPHomeBrief;
      var title = md === "today" ? "Today so far" : md === "past" ? "The day" : "The day ahead";
      var head = '<section class="tday" aria-labelledby="hbToday"><div class="ph"><h2 id="hbToday" class="eyebrow">' + title + "</h2></div>";
      if (!n || !B || !B.dayLanes) return head + (S.err.needs ? '<p class="none">This day could not be read.</p>' : wait()) + "</section>";
      var hp = S.happened && S.happened.date === S.date ? S.happened : null;
      var Ln = B.dayLanes(Object.assign({}, n.lanes_in || {}, { gathered: hp ? hp.gathered : null, span: "waking" })), PX = LPX();
      var from = Ln.from, to = Ln.to, H = (to - from) / 60 * PX, y = function (m) { return ((Math.min(to, Math.max(from, m)) - from) / 60 * PX).toFixed(1); };
      var inSpan = function (x) { return (x.point ? x.startMin : x.endMin) > from && x.startMin < to; };
      var axis = "", lines = "";
      for (var m0 = from; m0 <= to; m0 += 30) { var full = m0 % 60 === 0; if (full) axis += '<span class="hr" style="top:' + y(m0) + 'px">' + pad2(m0 / 60) + ":00</span>"; lines += '<i class="' + (full ? "hl" : "hh") + '" style="top:' + y(m0) + 'px"></i>'; }
      var openAttr = function (x) {
        if (x.kind === "card" || x.kind === "checkin") return ' data-open="day"';
        if (x.kind === "note" && x.id) return ' data-open="note" data-arg="' + esc(x.id) + '"';
        if (x.kind === "workout") return ' data-open="training"';
        if (x.kind === "sleep") return ' data-open="sleep"';
        if (x.kind === "music") return ' data-open="music"';
        if (x.kind === "stay") return x.lat != null ? ' data-open="place" data-arg="' + esc(x.lat + "," + x.lng + "," + x.title) + '"' : ' data-open="day"';
        return x.id ? ' data-item="' + esc(x.id) + '"' : "";
      };
      // the full label of an item: its time, its name, and what else it stands for (a merged block)
      var fullOf = function (x) { return (x.start ? x.start + (x.end ? "–" + x.end : "") + "  " : "") + x.title + (x.detail ? " · " + x.detail : "") + (x.also && x.also.length ? " · also " + x.also.join(", ") : ""); };
      var Pl = Ln.planned, Ga = Ln.gathered;
      var place = function (x) {
        var w = 100 / Pl.cols, st = ptok(x.pillar, x.token || "none"), cls = " k-" + x.kind + (x.past ? " past" : "") + (x.done ? " done" : ""), full = fullOf(x);
        if (x.point) return '<div class="lp' + cls + '" style="' + st + ";top:" + y(x.startMin) + 'px">' + (x.tick ? tick(x) : '<i class="dot"></i>') + '<button type="button" class="it"' + openAttr(x) + ' data-tip="' + esc(full) + '" aria-label="' + esc(full) + '"><time>' + esc(x.start) + "</time> " + esc(x.title) + "</button></div>";
        var top = +y(x.startMin), hgt = Math.max(20, +y(x.endMin) - top);
        return '<button type="button" class="lb' + cls + (hgt < 34 ? " thin" : "") + '"' + openAttr(x) + ' data-tip="' + esc(full) + '" aria-label="' + esc(full) + '" style="' + st + ";top:" + top + "px;height:" + hgt + "px;left:calc(" + (x.col * w) + "% + 2px);width:calc(" + w + '% - 4px)"><b>' + esc(x.title) + "</b>" + (hgt >= 34 ? "<time>" + esc(x.start + (x.end ? "–" + x.end : "")) + "</time>" : "") + "</button>";
      };
      var GL = Ga.lanes && Ga.lanes.length ? Ga.lanes : [{ key: "none", label: "Gathered", short: "", token: "none", cols: 1, n: 0 }];
      var gfr = function (l) { return Math.min(2.2, 1 + (l.cols - 1) * 0.6); };
      var gcols = GL.map(function (l) { return "minmax(0," + gfr(l) + "fr)"; }).join(" ");
      var gplace = function (x) {
        var l = GL[x.lane || 0] || GL[0], w = 100 / l.cols, st = ptok(x.pillar, x.token || "none"), cls = " k-" + x.kind + (x.past ? " past" : "") + (x.home ? " home" : ""), full = fullOf(x);
        if (x.point) return '<div class="gp' + cls + '" style="' + st + ";top:" + y(x.startMin) + 'px"><i class="dot"></i><button type="button" class="it"' + openAttr(x) + ' data-tip="' + esc(full) + '" aria-label="' + esc(full) + '">' + esc(x.title) + "</button></div>";
        var top = +y(x.startMin), hgt = Math.max(18, +y(x.endMin) - top);
        return '<button type="button" class="gb' + cls + (hgt < 34 ? " thin" : "") + '"' + openAttr(x) + ' data-tip="' + esc(full) + '" aria-label="' + esc(full) + '" style="' + st + ";top:" + top + "px;height:" + hgt + "px;left:calc(" + ((x.lcol || 0) * w) + "% + 3px);width:calc(" + w + '% - 5px)"><b>' + esc(x.title) + "</b>" + (hgt >= 56 && x.kind !== "sleep" ? "<time>" + esc(x.start + (x.end ? "–" + x.end : "")) + "</time>" : "") + "</button>";
      };
      var gItems = Ga.items.filter(inSpan), pItems = Pl.items.filter(inSpan);
      var gLanes = '<div class="gls" style="grid-template-columns:' + gcols + '">' + GL.map(function (l, i) {
        var mine = gItems.filter(function (x) { return (x.lane || 0) === i; });
        return '<div class="gl" style="' + ptok(l.key === "none" ? null : l.key, l.token) + '" aria-label="' + esc(l.label) + '"><i class="rail" aria-hidden="true"></i>' + mine.filter(function (x) { return !x.point; }).map(gplace).join("") + mine.filter(function (x) { return x.point; }).map(gplace).join("") + "</div>";
      }).join("") + "</div>";
      var gHead = Ga.lanes && Ga.lanes.length ? '<span class="gph" style="grid-template-columns:' + gcols + '">' + GL.map(function (l) { return '<span style="' + ptok(l.key === "none" ? null : l.key, l.token) + '" title="' + esc(l.label) + '">' + esc(l.short) + "</span>"; }).join("") + "</span>" : "";
      // the gathered lane is as wide as its pillar lanes need; a planned lane with nothing in it but the work band steps back
      var gw = (!(Ga.lanes && Ga.lanes.length) ? 0.7 : Math.min(4.2, (pItems.length ? 1 : 1.6) + 0.5 * GL.length)).toFixed(2);
      // the work hours: a soft band behind the planned lane, its hours written at the top
      var wkk = Pl.work && Pl.work.endMin > from && Pl.work.startMin < to ? Pl.work : null;
      var work = wkk ? '<div class="wkband' + (wkk.past ? " past" : "") + '" style="' + ptok("work") + ";top:" + y(wkk.startMin) + "px;height:" + Math.max(18, +y(wkk.endMin) - +y(wkk.startMin)) + 'px" data-tip="Work hours ' + esc(wkk.start + "–" + wkk.end) + '"><span>Work ' + esc(wkk.start + "–" + wkk.end) + "</span></div>" : "";
      var now = Ln.nowMin != null && Ln.nowMin >= from && Ln.nowMin <= to ? '<div class="now" style="top:' + y(Ln.nowMin) + 'px" aria-label="Now, ' + esc(Ln.now) + '"><span>now ' + esc(Ln.now) + "</span></div>" : "";
      var tab = S.laneTab === "planned" ? "planned" : "gathered";
      var tabs = '<div class="ltabs" role="tablist"><button type="button" role="tab" data-lane="planned" aria-selected="' + (tab === "planned") + '">Planned</button><button type="button" role="tab" data-lane="gathered" aria-selected="' + (tab === "gathered") + '">Gathered</button></div>';
      var emptyLine = !gItems.length && !pItems.length ? '<p class="calm on" style="top:12px">' + esc(md === "future" ? "Nothing planned yet." : md === "past" ? "Nothing was logged on this day." : "Nothing gathered yet today.") + "</p>" : "";
      var lbl = (md === "today" ? "Today so far" : dateLine()) + ": planned and gathered, on one time axis";
      var body = '<div class="dl" data-tab="' + tab + '" style="--dlcols:44px minmax(0,1fr) minmax(0,' + gw + 'fr)">' + tabs +
        '<div class="dlhead"><span></span><p class="lh lp-h">Planned</p><p class="lh lg-h">Gathered' + (hp || md === "future" ? "" : " <small>reading…</small>") + gHead + "</p></div>" +
        '<div class="tlwrap" tabindex="0" aria-label="' + esc(lbl) + '"><div class="dlg" data-from="' + from + '" style="height:' + H.toFixed(0) + 'px"><div class="hours" aria-hidden="true">' + axis + "</div>" +
        '<div class="lane lp-l" aria-label="Planned">' + lines + work + '<div class="bars">' + pItems.filter(function (x) { return !x.point; }).map(place).join("") + "</div>" + pItems.filter(function (x) { return x.point; }).map(place).join("") + "</div>" +
        '<div class="lane lg-l" aria-label="Gathered, by pillar">' + lines + gLanes + "</div>" + emptyLine + now + "</div></div></div>";
      return head + body + '<div class="tip" role="tooltip" hidden></div></section>';
    }

    /* ---------- the week, now in the Character view ---------- */
    function weekHTML() {
      var w = S.week;
      var head = '<section class="card week" aria-labelledby="hbWeek"><h2 id="hbWeek" class="eyebrow">How is the week going</h2>';
      if (!w) return head + (S.err.week ? '<p class="none">The week could not be read.</p>' : wait()) + "</section>";
      return head + '<ul class="rows">' + w.map(function (r) {
        var bar = r.status === "ok" && r.bar ? '<span class="trk" aria-hidden="true"><span class="fill" style="width:' + r.bar.value + '%"></span>' + (r.bar.usual != null ? '<span class="usual" style="left:' + r.bar.usual + '%"></span>' : "") + "</span>" : '<span class="trk empty" aria-hidden="true"></span>';
        var sco = r.score && typeof r.score === "object" ? r.score : null, rs = r.stat || {}, you = sco ? !!sco.set_by_you && !sco.grief : !!(r.set_by_you || rs.set_by_you) && !(r.grief || rs.grief);
        if (sco) { r = Object.assign({}, r, { main: sco.grief ? null : sco.score, main_label: sco.grief ? "" : "of 100", main_status: sco.grief ? "coming" : r.main_status }); }
        var has = r.main != null, blur = has && !sco && r.pillar === "money" && !S.unblur && hideOn();
        var mainTxt = has ? r.main : r.main_status === "coming" || r.status === "coming" ? "" : "—";
        var main = '<span class="pv' + (has ? "" : " none") + '"><b class="pvn' + (blur ? " blur" : "") + (String(mainTxt).length > 12 ? " long" : "") + '"' + (blur ? ' data-blur="1"' : "") + ">" + esc(mainTxt) + "</b>" +
          (has && r.main_label ? "<small>" + esc(r.main_label) + "</small>" : !has && r.stat && r.stat.label && !(sco && sco.grief) ? "<small>" + esc(r.stat.label) + ", no data yet</small>" : "") + (has && you ? '<small class="you">set by you</small>' : "") + "</span>";
        var second = r.status === "coming" ? (has ? "" : '<span class="tag">coming</span>') : esc(r.second != null ? r.second : r.line.indexOf(r.name + ": ") === 0 ? r.line.slice(r.name.length + 2) : r.line);
        var aria = (r.main_line ? (blur ? r.name + ": hidden, tap to show" : r.main_line) + ". " : "") + (r.second ? "This week: " + r.second + ". " : "") + "Opens " + r.name + ".";
        return '<li><button type="button" class="pr ' + esc(r.status) + (has ? " hasmain" : "") + '" data-pillar="' + esc(r.pillar) + '" style="' + ptok(r.pillar, r.token || "none") + '" aria-label="' + esc(aria) + '"><span class="pn"><i class="dot"></i>' + esc(r.name) + "</span>" + main +
          '<span class="ps2">' + (r.status === "coming" ? "" : bar) + '<span class="ps">' + second + "</span></span></button></li>";
      }).join("") + '</ul><p class="legend"><span class="lgfill" aria-hidden="true"></span> this week so far <span class="lgmark" aria-hidden="true"></span> my usual week (last eight weeks)</section>';
    }
    function topHTML() { var x = S.extras; return x && x.sync ? '<p class="syncline" role="status">' + esc(x.sync.line) + "</p>" : ""; }
    function headHTML() {
      var md = mode(), nm = H.dayName(S.date, S.today);
      return '<header class="top hbtop"><div class="dsw" role="group" aria-label="Choose the day">' +
        '<button type="button" class="dnav" data-day="-1" aria-label="The day before (' + esc(H.dayName(addDay(S.date, -1), S.today)) + ')" title="The day before (←)">‹</button>' +
        '<h1 aria-live="polite">' + esc(nm) + ' <span class="sub">' + esc(nm === "Today" || nm === "Yesterday" || nm === "Tomorrow" ? dateLine() : dateLine().replace(/^\S+\s/, "")) + "</span></h1>" +
        '<button type="button" class="dnav" data-day="1" aria-label="The day after (' + esc(H.dayName(addDay(S.date, 1), S.today)) + ')" title="The day after (→)">›</button>' +
        (md !== "today" ? '<button type="button" class="btn dtoday" data-day="0">Today</button>' : "") + (md === "past" ? '<span class="dro">read-only · ticks still work</span>' : "") + "</div>" +
        '<button type="button" class="pp-link charlink" data-act="character">Character and the week</button></header>';
    }
    function tailHTML() {
      var x = mode() === "today" ? S.extras || {} : {};
      return (x.since ? '<p class="since">' + esc(x.since.line) + "</p>" : "") + (x.nudge ? '<p class="nudge">' + esc(x.nudge) + "</p>" : "");
    }
    function draw() {
      hm.dataset.theme = theme;
      if (S.view === "character") return drawCharacter();
      var st = keepMin(hm);
      S.html = { ".p-rings": ringsHTML(), ".p-vit": vitalsHTML(), ".p-needs": needsHTML(), ".p-binfo": binfoHTML(), ".p-day": todayHTML() };
      hm.innerHTML = '<div class="wrap bw h7">' + '<div class="top-sync">' + topHTML() + "</div>" + headHTML() +
        '<div class="h7g"><div class="slab h7l"><div class="p-rings">' + S.html[".p-rings"] + '</div><div class="p-vit">' + S.html[".p-vit"] + '</div><div class="p-needs">' + S.html[".p-needs"] + '</div>' +
        '<div class="p-body">' + bodyHTML() + '<div class="p-binfo">' + S.html[".p-binfo"] + '</div></div></div><div class="slab h7r p-day">' + S.html[".p-day"] + "</div></div>" + '<div class="tail">' + tailHTML() + "</div></div>";
      keepBody();
      var sc2 = hm.querySelector(".tlwrap");
      if (sc2) { if (st != null && S.scrolled) toMin(sc2, st); else scrollStart(sc2); }
      fitLanes();
    }
    /* px per hour: 56 at least; when the slab is taller than the day at that scale, the day stretches to fill it */
    var LPX = function () { return S.px || (window.PPHomeBrief && window.PPHomeBrief.LANE_PX) || 56; };
    function fitLanes() {
      var sc = hm.querySelector(".p-day .tlwrap"), dg = sc && sc.querySelector(".dlg"); if (!sc || !dg || S.view !== "home") return;
      var base = (window.PPHomeBrief && window.PPHomeBrief.LANE_PX) || 56, hours = dg.offsetHeight / LPX(), room = sc.clientHeight - 14;
      var fixed = getComputedStyle(sc).maxHeight === "none";   // desktop: the slab sets the height; a phone lets the day set it
      var want = fixed && hours > 0 && room / hours > base ? Math.floor(room / hours * 10) / 10 : base;
      if (Math.abs(want - LPX()) < 0.6) return;
      S.px = want; if (S.html) S.html[".p-day"] = null; part(".p-day", todayHTML());
    }
    function keepMin(el) { var sc = el.querySelector(".tlwrap"), dg = sc && sc.querySelector(".dlg"); return sc && dg ? +dg.dataset.from + sc.scrollTop / LPX() * 60 : null; }
    function toMin(sc, m) { var dg = sc.querySelector(".dlg"); if (dg) sc.scrollTop = Math.max(0, (m - +dg.dataset.from) / 60 * LPX()); }
    // the timeline opens at now on today (the end of the day elsewhere)
    function scrollStart(sc) { var el = sc.querySelector(".now"); sc.scrollTop = el ? Math.max(0, el.offsetTop - sc.clientHeight * 0.62) : 0; }
    // a part is drawn again only when its HTML changed (so the rings draw in once, and the body is left alone)
    function part(sel, html) { var el = hm.querySelector(sel); if (!el) return draw(); if (S.html && S.html[sel] === html) return; if (S.html) S.html[sel] = html; var st = keepMin(el); el.innerHTML = html; keepBody(); var sc2 = el.querySelector(".tlwrap"); if (sc2) { if (st != null && S.scrolled) toMin(sc2, st); else scrollStart(sc2); if (sel === ".p-day") fitLanes(); } }
    function keepBody() { var slot = hm.querySelector(".mslot"); if (!slot) return; if (!S.vel) S.vel = slot.firstChild || null; else if (S.vel.parentNode !== slot) slot.appendChild(S.vel); }
    function drawCharacter() {
      hm.innerHTML = '<div class="wrap bw"><p class="back"><button type="button" class="btn" data-act="home">← Home</button></p><div class="charweek">' + weekHTML() + '</div><div class="charhost"></div></div>';
      S.charHandle = H.mountCharacter(hm.querySelector(".charhost"), Object.assign({}, o.character || {}, { css: o.css, areasCss: o.areasCss, theme: theme, today: S.today, pillars: o.pillars || [], title: "Character" }));
      if (!S.week && !S.err.week) load({ week: true });
    }
    function load(which) {
      var date = S.date, seq = S.seq;
      var go = function (k, after) {
        if (!L[k]) { S.err[k] = true; return Promise.resolve(); }
        return Promise.resolve().then(function () { return L[k](date); }).then(function (v) { if (seq !== S.seq) return; S[k] = v; S.err[k] = false; }, function (e) { if (seq !== S.seq) return; S.err[k] = true; if (window.console) console.warn("Home: " + k, e); })
          .then(function () { if (seq === S.seq) after(); });
      };
      var home = function (fn) { return function () { if (S.view === "home") fn(); }; };
      var stats = home(function () { part(".p-rings", ringsHTML()); part(".p-vit", vitalsHTML()); part(".p-binfo", binfoHTML()); }), needs = home(function () { part(".p-needs", needsHTML()); part(".p-day", todayHTML()); });
      var all = [];
      if (which.needs) all.push(go("needs", needs));
      if (which.needs && L.happened && date <= S.today) all.push(Promise.resolve().then(function () { return L.happened(date); }).then(function (v) { if (seq === S.seq && v) { S.happened = Object.assign({ date: date }, v); needs(); } }, function (e) { if (window.console) console.warn("Home: happened", e); }));
      if (which.how) { S.howAt = Date.now(); all.push(go("how", stats)); }
      if (which.how) all.push(go("mine", function () { stats(); needs(); }));
      if (which.week) { S.weekOf = mondayOf(date); all.push(go("week", function () { if (S.view === "character") { var w = hm.querySelector(".charweek"); if (w) w.innerHTML = weekHTML(); } })); }
      if (which.extras) all.push(go("extras", home(function () { part(".tail", tailHTML()); part(".top-sync", topHTML()); })));
      return Promise.all(all);
    }
    function setDay(d, from) {
      if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d) || d === S.date) return;
      S.date = d; S.seq++; S.needs = null; S.how = null; S.mine = null; S.happened = null; S.scrolled = false; S.more = false; S.err = {};
      var newWeek = mondayOf(d) !== S.weekOf; if (newWeek) S.week = null;
      if (S.view !== "home") S.view = "home";
      draw();
      load({ needs: true, how: true, week: false });
      if (from !== "outside") call("onDate", d, S.today);
      if (o.onBodyDay) o.onBodyDay(d, S.today);
    }
    function body3d() {
      if (S.body !== "wait" || !o.body3d) return; S.body = "loading";
      var idle = window.requestIdleCallback || function (f) { return setTimeout(f, 300); };
      idle(function () {
        var slot = hm.querySelector(".mslot"); if (!slot || S.view !== "home") { S.body = "wait"; return; }
        var ready = function () { S.body = "on"; S.vel = slot.firstChild || S.vel; keepBody(); var s = hm.querySelector(".msil"); if (s) s.remove(); };
        Promise.resolve(o.body3d(slot, theme, ready)).then(function (ok) { if (!ok) S.body = "off"; }, function () { S.body = "off"; });
      }, { timeout: 4000 });
    }
    root.addEventListener("keydown", function (e) { var m = e.target.closest && e.target.closest('[data-act="body"]'); if (m && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); call("onOpenBody"); } });
    /* the full label of a timeline item, beside it: on hover and keyboard focus; on touch the first tap on an item
       whose text is cut shows it, the next tap opens the item */
    var lastTouch = 0;
    function tipShow(el) {
      var box = hm.querySelector(".tday"), tip = box && box.querySelector(".tip"); if (!tip || !el || !el.dataset.tip) return;
      tip.textContent = el.dataset.tip; tip.hidden = false; tip.style.left = "0px"; tip.style.top = "0px";
      var b = box.getBoundingClientRect(), r = el.getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight;
      var x = Math.max(6, Math.min(b.width - tw - 6, r.left - b.left)), yy = r.top - b.top - th - 6; if (yy < 4) yy = Math.min(b.height - th - 4, r.bottom - b.top + 6);
      tip.style.left = x.toFixed(0) + "px"; tip.style.top = yy.toFixed(0) + "px"; S.tipKey = el.dataset.tip;
    }
    function tipHide() { var tip = hm.querySelector(".tday .tip"); if (tip) tip.hidden = true; S.tipKey = null; }
    var cut = function (el) { var t = el.matches(".it") ? el : el.querySelector("b") || el; return t.scrollWidth > t.clientWidth + 1 || el.scrollWidth > el.clientWidth + 1; };
    root.addEventListener("pointerover", function (e) { if (e.pointerType === "touch") return; var el = e.target.closest && e.target.closest("[data-tip]"); if (el) tipShow(el); });
    root.addEventListener("pointerout", function (e) { if (e.pointerType === "touch") return; var el = e.target.closest && e.target.closest("[data-tip]"); if (el && !(e.relatedTarget && el.contains(e.relatedTarget))) tipHide(); });
    root.addEventListener("focusin", function (e) { var el = e.target.closest && e.target.closest("[data-tip]"); if (el) tipShow(el); });
    root.addEventListener("focusout", function (e) { if (e.target.closest && e.target.closest("[data-tip]")) tipHide(); });
    root.addEventListener("touchstart", function () { lastTouch = Date.now(); }, { passive: true, capture: true });
    root.addEventListener("click", function (e) {
      if (e.target.closest('[data-act="body"]')) return call("onOpenBody");
      var tp = e.target.closest("[data-tip]");
      if (tp && Date.now() - lastTouch < 800 && cut(tp) && S.tipKey !== tp.dataset.tip) { e.preventDefault(); tipShow(tp); return; }
      if (!tp && S.tipKey) tipHide();
      var t = e.target.closest("button"); if (!t) return;
      if (t.dataset.day != null) { var dd = +t.dataset.day; setDay(dd === 0 ? S.today : addDay(S.date, dd)); var nb = hm.querySelector('[data-day="' + t.dataset.day + '"]'); if (nb) nb.focus(); else { var tb = hm.querySelector('[data-day="-1"]'); if (tb) tb.focus(); } return; }
      if (t.dataset.lane) { S.laneTab = t.dataset.lane; var dl = hm.querySelector(".dl"); if (dl) { dl.dataset.tab = S.laneTab; dl.querySelectorAll("[data-lane]").forEach(function (b) { b.setAttribute("aria-selected", String(b.dataset.lane === S.laneTab)); }); } return; }
      if (t.dataset.mood) { t.disabled = true; call("onMood", t.dataset.mood, S.date).then(function (ok) { if (ok) { S.seq++; load({ how: true }); } else t.disabled = false; }); return; }
      if (t.dataset.open) return call("onOpenGathered", t.dataset.open, t.dataset.arg || null, S.date);
      if (t.dataset.tick) { t.disabled = true; call("onToggle", t.dataset.tick, !!t.dataset.rep, S.date).then(function () { t.disabled = false; }, function () { t.disabled = false; }); return; }
      if (t.dataset.tomorrow) { t.disabled = true; call("onTomorrow", t.dataset.tomorrow).then(function () { t.disabled = false; S.seq++; load({ needs: true }); }, function () { t.disabled = false; }); return; }
      if (t.dataset.act === "more") { S.more = !S.more; part(".p-needs", needsHTML()); var mb = hm.querySelector('[data-act="more"]'); if (mb) mb.focus(); return; }
      if (t.dataset.act === "character") { S.view = "character"; draw(); return; }
      if (t.dataset.act === "home") { S.view = "home"; S.charHandle = null; draw(); return; }
      if (t.dataset.act === "things") return call("onOpenThings");
      if (t.dataset.go) return call("onGo", t.dataset.go);
      var bl = e.target.closest(".week [data-blur]"); if (bl && !S.unblur) { S.unblur = true; root.querySelectorAll(".week [data-blur]").forEach(function (b) { b.classList.remove("blur"); b.removeAttribute("data-blur"); }); return; }
      if (t.dataset.pillar && (t.closest(".week") || t.closest(".rgs"))) return call("onOpenPillar", t.dataset.pillar);
      if (t.dataset.item) return call("onOpenItem", t.dataset.item);
    });
    var onKey = function (e) {
      if (!host.isConnected) { window.removeEventListener("keydown", onKey); return; }
      if (S.view !== "home" || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
      if (!host.offsetParent && getComputedStyle(host).position !== "fixed") return;
      var tg = (e.composedPath && e.composedPath()[0]) || e.target, tn = tg && tg.tagName ? tg.tagName.toLowerCase() : "";
      if (tn === "input" || tn === "textarea" || tn === "select" || (tg && tg.isContentEditable)) return;
      if (document.querySelector("dialog[open], .modal.open, .modal-backdrop.open, [aria-modal='true']:not([hidden])")) return;
      e.preventDefault(); setDay(addDay(S.date, e.key === "ArrowLeft" ? -1 : 1));
    };
    window.addEventListener("keydown", onKey);
    var sw = null;
    hm.addEventListener("touchstart", function (e) { if (e.touches.length !== 1) { sw = null; return; } var t0 = e.touches[0]; sw = { x: t0.clientX, y: t0.clientY, at: Date.now(), inBody: !!(e.target.closest && e.target.closest(".well, .tlwrap")) }; }, { passive: true });
    hm.addEventListener("touchend", function (e) {
      if (!sw || sw.inBody || S.view !== "home") { sw = null; return; }
      var t1 = e.changedTouches[0], dx = t1.clientX - sw.x, dy = t1.clientY - sw.y, quick = Date.now() - sw.at < 700; sw = null;
      if (quick && Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.8) setDay(addDay(S.date, dx < 0 ? 1 : -1));
    }, { passive: true });
    ["wheel", "touchmove", "pointerdown", "keydown"].forEach(function (ev) { root.addEventListener(ev, function (e) { if (e.target && e.target.closest && e.target.closest(".tlwrap")) S.scrolled = true; }, { capture: true, passive: true }); });
    document.addEventListener("visibilitychange", function () {   // V2.9.8: the tab shows again after a while: fresh health and extras
      if (document.visibilityState !== "visible" || !host.isConnected || S.view !== "home" || (S.howAt && Date.now() - S.howAt < 60000)) return;
      load({ needs: true, how: true, extras: true });
    });
    // V2.9.9: today's rings follow the one shared score (PPScores announces each fresh reckoning: a write, the 5-minute tick)
    window.addEventListener("pp-scores", function (e) {
      var dt = e && e.detail; if (!host.isConnected || !dt || !dt.scores || dt.date !== S.today || S.date !== S.today || !S.mine) return;
      S.mine = Object.assign({}, S.mine, { scores: dt.scores });
      if (S.view === "home") part(".p-rings", ringsHTML());
    });
    var rsz = null; window.addEventListener("resize", function () { if (!host.isConnected) return; clearTimeout(rsz); rsz = setTimeout(fitLanes, 150); });
    draw();
    var first = load({ needs: true, how: true, week: false, extras: true });
    if (S.date !== S.today && o.onBodyDay) o.onBodyDay(S.date, S.today);
    var t25 = setTimeout(body3d, 2500); first.then(function () { clearTimeout(t25); body3d(); });
    return {
      update: function (d) {
        d = d || {}; if (d.theme && d.theme !== theme) { theme = d.theme; if (o.onTheme) o.onTheme(theme); }
        if (d.today && d.today !== S.today) { var wasToday = S.date === S.today; S.today = d.today; if (wasToday) S.date = d.today; d.refresh = true; }
        if (d.pillars) o.pillars = d.pillars;
        if (d.date && d.date !== S.date) { setDay(d.date, "outside"); return; }
        if (S.view === "character") { if (S.charHandle) S.charHandle.update({ theme: theme, today: S.today, pillars: o.pillars, refresh: d.refresh }); return; }
        hm.dataset.theme = theme;
        if (d.refresh) { S.seq++; S.week = null; }
        /* V2.9.8: coming back to Home re-reads the day's health row when the last read is over a minute old, so sleep
           written by Claude meanwhile shows on the Energy card (it used to wait for a full reload) */
        var stale = !S.howAt || Date.now() - S.howAt > 60000;
        load(d.refresh || stale ? { needs: true, how: true, extras: true } : { needs: true });
      },
      day: function (d) { setDay(d); },
      state: function () { return { view: S.view, date: S.date, today: S.today, how: S.how, needs: S.needs, mine: S.mine, week: S.week, extras: S.extras, happened: S.happened, body: S.body }; }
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
