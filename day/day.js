/* The Day page (V2.2; timeline V2.3; V2.9.3 redesign): one date as a full page in the planner's shared look (shared/ui
   tokens: raised cards, the PP fonts, the pillar colours, light and dark), plus trends across days. Its own address
   (#day/2026-12-02), a back button, and the day switcher (‹ › arrows, ←/→ keys, a swipe on phones, "Today").
   The host hands over load(from, to) → the raw rows for that range; PPDay.build (supabase/functions/_shared/day.js,
   the same code the connector uses) turns them into a day. The page is a board of cards:
     the day's timeline (day/timeline.js: sleep, stress, places, music, training, things, money, and the day-summary
     cards at their times), the Day summary (Claude's cards, each in its pillar's colour, sorted by time; the points;
     archive and move from the ⋯ menu), Health (sleep, Body Battery, stress, readiness, training), Mood and check-ins,
     People (met or talked to), Money (Hide € as everywhere), Music (every play of the day, a plain list), Tasks and
     events, and the map (where you were).
   The mood is PPMood.day, the same everywhere. A view only, apart from the ⋯ menu, archive and ☆ a place. */
(function () {
  var D = window.PPDay, P = window.PPDayPage = {};
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var dash = function (v, suffix) { return v == null ? "—" : esc(v) + (suffix || ""); };
  var hm = function (m) { return m == null ? "—" : Math.floor(m / 60) + " h " + ("0" + Math.round(m % 60)).slice(-2); };
  var nf = function (v) { return v == null ? "—" : new Intl.NumberFormat("en-GB").format(v); };
  var long = function (d) { return new Date(d + "T12:00:00").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }); };
  var short = function (d) { return new Date(d + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" }); };
  var clockOf = function (iso) { try { return new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso)); } catch (e) { return ""; } };
  var CHARTS = [["sleepScore", "health", "line", 100], ["mood", "spirit", "line", 100], ["stressAvg", "health", "line", 100], ["steps", "health", "bar"], ["restingHr", "health", "line"], ["workoutVolume", "health", "bar"], ["tasksDone", "admin", "bar"], ["spending", "money", "bar"]];
  var I = function (p) { return '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + p + "</svg>"; };
  var ICON = {
    health: I('<path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 7.5 2.8C19.5 15.4 12 20 12 20z"/><path d="M7.5 12h2.2l1.3-2.2 2 4 1.2-1.8h2.3"/>'),
    money: I('<ellipse cx="10" cy="7.5" rx="5.5" ry="2.5"/><path d="M4.5 7.5v4c0 1.4 2.5 2.5 5.5 2.5s5.5-1.1 5.5-2.5v-4"/><path d="M8.5 16.4c.5 1.2 2.8 2.1 5.5 2.1 3 0 5.5-1.1 5.5-2.5v-4c0-1.2-1.7-2.1-4-2.4"/>'),
    work: I('<rect x="3.5" y="7.5" width="17" height="12" rx="2.5"/><path d="M9 7.5V6a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1.5M3.5 12.5h17"/>'),
    people: I('<circle cx="9" cy="8.5" r="3"/><path d="M3.5 19c.6-3 2.8-5 5.5-5s4.9 2 5.5 5"/><circle cx="16.5" cy="9.5" r="2.3"/><path d="M15.5 14.2c2.3.1 4.2 1.9 4.8 4.3"/>'),
    spirit: I('<path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9z"/><path d="M18.5 16.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z"/>'),
    admin: I('<rect x="4" y="5.5" width="16" height="14" rx="2.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/><path d="M9 14.6l2 2 4-4"/>'),
    time: I('<circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/>'),
    chat: I('<path d="M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 19 16.5h-8l-4.5 3.5v-3.5H5A1.5 1.5 0 0 1 3.5 15V7A1.5 1.5 0 0 1 5 5.5z"/>'),
    music: I('<path d="M9 17.5V6l10-2v11.5"/><circle cx="6.5" cy="17.5" r="2.5"/><circle cx="16.5" cy="15.5" r="2.5"/>'),
    map: I('<path d="M9 4.5L3.5 6.5v13L9 17.5l6 2 5.5-2v-13L15 6.5z"/><path d="M9 4.5v13M15 6.5v13"/>'),
    tasks: I('<path d="M4 6.5l1.6 1.6L8.5 5.2M4 12.5l1.6 1.6 2.9-2.9M4 18.5l1.6 1.6 2.9-2.9"/><path d="M11.5 7h8.5M11.5 13h8.5M11.5 19h8.5"/>')
  };
  var TONE_WORD = { positive: "positive", neutral: "neutral", strained: "strained", conflict: "conflict" };
  var KIND_WORD = { call: "talked", met: "met", message: "messaged", other: "in touch" };
  var pillarLabel = function (k) { return k === "time" ? "Time and Place" : D.pillarName(k); };

  P.mount = function (host, o) {
    var root = host.shadowRoot || host.attachShadow({ mode: "open" });
    var S = { back: o.back || null, date: o.date || o.today, today: o.today, tab: o.tab || "day", span: 30, raw: null, rawKey: "", err: "", loading: false, theme: o.theme || "light", hide: readHide(), tlz: 0, cache: {}, loadedAt: 0, sel: null, menu: null, archived: null, map: null, muAll: false, ptsOpen: false, lk: {}, lkAsk: {}, lkWant: {} };
    root.innerHTML = (o.leafletCss ? '<link rel="stylesheet" href="' + o.leafletCss + '">' : "") + (o.uiCss ? '<link rel="stylesheet" href="' + o.uiCss + '">' : "") + '<link rel="stylesheet" href="' + (o.css || "day/day.css") + '"><div class="dp ppui"></div>';
    var dp = root.querySelector(".dp");
    function readHide() { try { return localStorage.getItem("pp_hide_amounts") !== "0"; } catch (e) { return true; } }   // the same switch as Money, Home and the ledger
    var moneyRaw = function (v) { return v == null ? "—" : new Intl.NumberFormat("en-GB", { style: "currency", currency: o.currency || "EUR" }).format(v); };
    var money = function (v) { return v == null ? "—" : S.hide ? '<span class="hid" aria-label="amount hidden">€ ••</span>' : moneyRaw(v); };

    function need() { return S.tab === "trends" ? [D.add(S.today, -(S.span - 1)), S.today] : [S.date, S.date]; }
    /* V2.4: a day already fetched (or prefetched as the day before or after) shows at once; the page shows its header
       and a skeleton while the rest arrives; the days either side are fetched in the background. */
    function cacheGet(key) { var c = S.cache[key]; return c && Date.now() - c.at < 120000 ? c.raw : null; }
    function prefetch() {
      if (S.tab !== "day") return;
      [D.add(S.date, -1), D.add(S.date, 1)].forEach(function (d) { var k = d + ".." + d; if (cacheGet(k) || S.cache[k] && S.cache[k].pending) return; S.cache[k] = { pending: true, at: Date.now() }; Promise.resolve(o.load(d, d)).then(function (raw) { S.cache[k] = { raw: raw || {}, at: Date.now() }; }, function () { delete S.cache[k]; }); });
    }
    function load() {
      var r = need(), key = r[0] + ".." + r[1];
      if (S.rawKey === key && S.raw) return Promise.resolve();
      var hit = cacheGet(key);
      if (hit) { S.raw = hit; S.rawKey = key; S.err = ""; S.loading = false; S.loadedAt = Date.now(); draw(); if (S.tab === "day" && o.onLoaded) o.onLoaded(S.date, S.raw); prefetch(); return Promise.resolve(); }
      S.loading = true; S.raw = null; draw();
      return Promise.resolve(o.load(r[0], r[1])).then(function (raw) { if (key !== need().join("..")) return; S.raw = raw || {}; S.rawKey = key; S.err = ""; S.cache[key] = { raw: S.raw, at: Date.now() }; S.loadedAt = Date.now(); }, function (e) { S.raw = {}; S.rawKey = ""; S.err = "This day couldn’t be loaded. Check your connection and try again."; if (window.console) console.warn(e); }).then(function () { if (key !== need().join("..")) return; S.loading = false; draw(); if (S.tab === "day" && S.raw && !S.err && o.onLoaded) o.onLoaded(S.date, S.raw); prefetch(); });
    }
    function reloadNow() { S.rawKey = ""; S.cache = {}; return load(); }
    function skeleton() {
      return '<div class="board sk" aria-hidden="true"><div class="main"><section class="card tl sk"><div class="skl"></div><div class="skl"></div><div class="skl"></div><div class="skl"></div></section><div class="mini">' + '<section class="card sk"><div class="skl"></div><div class="skl"></div></section>'.repeat(3) + '</div></div><div class="side"><section class="card sk"><div class="skl"></div><div class="skl"></div><div class="skl"></div></section></div></div><p class="loading" role="status">Loading the day…</p>';
    }
    function head() {
      var isToday = S.date === S.today, trends = S.tab === "trends";
      var backLabel = S.back && S.back.label ? S.back.label : "Back";
      return '<header class="top"><div class="ttl"><button type="button" class="btn back" data-back>‹ ' + esc(backLabel) + "</button>" +
        '<div><p class="eyebrow">' + (trends ? "Trends" : isToday ? "Today" : S.date < S.today ? "A past day" : "A day ahead") + "</p><h1>" + esc(trends ? "The last " + S.span + " days" : long(S.date)) + "</h1></div></div>" +
        '<div class="tools">' + (trends ? "" : '<span class="nav" role="group" aria-label="Change the day"><button type="button" class="btn ic" data-go="-1" aria-label="Previous day" title="Previous day (←)">‹</button><input class="btn date" id="dpDate" type="date" value="' + esc(S.date) + '" aria-label="Choose a date"><button type="button" class="btn ic" data-go="1" aria-label="Next day" title="Next day (→)">›</button><button type="button" class="btn" data-go="today"' + (isToday ? " disabled" : "") + ">Today</button></span>") +
        '<span class="seg" role="group" aria-label="View"><button type="button" data-tab="day" aria-pressed="' + (S.tab === "day") + '">Day</button><button type="button" data-tab="trends" aria-pressed="' + trends + '">Trends</button></span>' +
        (trends ? '<span class="seg" role="group" aria-label="Period">' + [7, 30, 90].map(function (n) { return '<button type="button" data-span="' + n + '" aria-pressed="' + (S.span === n) + '">' + n + " days</button>"; }).join("") + "</span>" : "") + "</div></header>";
    }
    var lab = function (t, extra) { return '<p class="lab">' + esc(t) + (extra || "") + "</p>"; };
    var kv = function (rows) { rows = rows.filter(function (r) { return r; }); return rows.length ? '<dl class="kv">' + rows.map(function (r) { return "<div><dt>" + esc(r[0]) + "</dt><dd>" + r[1] + "</dd></div>"; }).join("") + "</dl>" : ""; };
    var li = function (main, side, cls) { return "<li" + (cls ? ' class="' + cls + '"' : "") + ">" + main + (side ? "<small>" + side + "</small>" : "") + "</li>"; };
    var list = function (items, cls) { return items.length ? '<ul class="list' + (cls ? " " + cls : "") + '">' + items.join("") + "</ul>" : ""; };
    var chip = function (txt, cls, attrs) { return '<span class="chip' + (cls ? " " + cls : "") + '"' + (attrs || "") + ">" + txt + "</span>"; };
    var none = function (t) { return '<p class="none">' + esc(t) + "</p>"; };
    /* one card of the board: a pillar colour (--c / --ct), an icon, a title, an optional figure on the right */
    var card = function (cls, k, icon, title, fig, body, extra) {
      return '<section class="card ' + cls + ' pc-' + k + '" aria-label="' + esc(title) + '"' + (extra || "") + '><header class="ch2"><i class="ic">' + (ICON[icon] || "") + "</i><h2>" + esc(title) + "</h2>" + (fig ? '<span class="fig">' + fig + "</span>" : "") + '</header><div class="cb">' + body + "</div></section>";
    };
    var personChip = function (p, tone) {
      var t = tone ? '<em class="tone t-' + esc(tone) + '">' + esc(TONE_WORD[tone] || tone) + "</em>" : "";
      return p.id ? '<button type="button" class="chip person" data-person="' + esc(p.id) + '" aria-label="Open ' + esc(p.name) + ' on People' + (tone ? ", tone " + esc(tone) : "") + '">' + esc(p.name) + t + "</button>" : chip(esc(p.name) + t, "person off", ' title="Not matched to anyone in People yet"');
    };
    function emotionChips(m) {
      if (!m || !m.emotions || !m.emotions.length) return "";
      return '<p class="chips emos">' + m.emotions.map(function (e) {
        return e.by === "you" ? chip(esc(e.emotion) + '<small>your check-in</small>', "emo mine") : e.by === "conversation" ? chip(esc(e.emotion) + '<small>read from conversation</small>', "emo read") : chip(esc(e.emotion) + "<small>from your notes</small>", "emo read");
      }).join("") + "</p>";
    }
    /* the ⋯ menu of one point, card or moment: Archive, Move to another day (archived ones can be restored) */
    function menuBtn(kind, id, what) {
      if (!id || !o.onEntry) return "";
      var open = S.menu && S.menu.id === id;
      return '<span class="em"><button type="button" class="em-b" data-menu="' + esc(kind) + "|" + esc(id) + '" aria-haspopup="true" aria-expanded="' + open + '" aria-label="' + esc("More for this " + kind + (what ? ": " + String(what).slice(0, 40) : "")) + '">⋯</button>' +
        (open ? '<span class="em-p" role="menu"><button type="button" role="menuitem" data-entryact="archive">Archive</button><span class="em-mv"><label>Move to <input type="date" value="' + esc(S.date) + '" data-movedate aria-label="Move to which day"></label><button type="button" role="menuitem" data-entryact="move">Move</button></span>' + (S.menu.err ? '<span class="em-err" role="alert">' + esc(S.menu.err) + "</span>" : "") + "</span>" : "") + "</span>";
    }
    function archivedHtml() {
      if (!o.loadArchived) return "";
      if (!S.archived || S.archived.date !== S.date) return '<p class="archq"><button type="button" class="lnk" data-showarch>Show archived entries</button></p>';
      var a = S.archived, rows = [];
      a.bullets.forEach(function (b) { rows.push(li('<span class="btx">' + esc(b.text) + "</span>", '<button type="button" class="lnk" data-restore="bullet|' + esc(b.id) + '">Restore</button>')); });
      a.cards.forEach(function (c) { rows.push(li("<b>" + esc(c.title) + "</b> (card)", '<button type="button" class="lnk" data-restore="card|' + esc(c.id) + '">Restore</button>')); });
      a.moments.forEach(function (m) { rows.push(li(esc(m.name) + ": " + esc(m.line) + " (moment)", '<button type="button" class="lnk" data-restore="moment|' + esc(m.id) + '">Restore</button>')); });
      return '<div class="archl">' + lab("Archived from this day") + (rows.length ? list(rows) : '<p class="sub">Nothing archived for this day.</p>') + '<button type="button" class="lnk" data-hidearch>Hide archived</button></div>';
    }
    /* V2.9.3: one summary card in its pillar's colour: a coloured left edge, the heading in the pillar's text colour
       (body text stays the page's ink, readable in both modes), its time when Claude saved one (never made up) */
    function convCard(c) {
      var meta = [], k = c.colour || c.pillar || "work";
      if (c.kind === "personal" && c.toneWord) meta.push(chip("Tone: " + esc(c.toneWord), "tonec"));
      if (c.emotion) meta.push(chip(esc(c.emotion) + "<small>read from conversation</small>", "emo read"));
      if (c.emotion2) meta.push(chip(esc(c.emotion2) + "<small>read from conversation</small>", "emo read"));
      c.people.forEach(function (p) { meta.push(personChip(p, p.tone)); });
      (c.links || []).forEach(function (l) { if (l.type === "person" && c.people.some(function (p) { return p.id === l.id; })) return; meta.push(linkChip(l)); });
      var when = c.time ? '<span class="when">' + esc(c.time + (c.timeEnd ? "–" + c.timeEnd : "")) + "</span>" : "";
      return '<article class="cv pc-' + esc(k) + (c.kind === "personal" ? " personal" : "") + '" id="cv-' + esc(String(c.id).replace(/[^\w-]/g, "")) + '" data-entry="card" data-eid="' + esc(c.id) + '">' + menuBtn("card", c.id, c.title) +
        '<p class="cvm">' + when + '<span class="pl">' + esc(pillarLabel(k)) + (c.pillarGuessed ? '<small title="Guessed from the words; Claude or a voice command can change it"> · guessed</small>' : "") + "</span>" + (c.kind === "personal" ? '<span class="kind">personal</span>' : "") + "</p>" +
        "<h3>" + esc(c.title) + "</h3>" + (c.text ? "<p>" + esc(c.text) + "</p>" : "") + (meta.length ? '<p class="chips">' + meta.join("") + "</p>" : "") + "</article>";
    }
    /* V2.9.9: a card's link as a chip in that item's pillar colour; it opens the item. The current state (archived: greyed,
       still opens; a newer title) comes from o.linkState, asked once per link after the page is drawn. */
    var LINK_LABEL = { person: "Person", project: "Project", task: "Task", event: "Event", goal: "Goal" };
    function linkChip(l) {
      var key = l.type + ":" + l.id, st = S.lk[key]; if (!st && !S.lkAsk[key]) S.lkWant[key] = l;
      var gone = !!(st && st.archived), k = (st && st.pillar) || l.pillar || (l.type === "person" ? "people" : "admin"), title = (st && st.title) || l.title, lab = LINK_LABEL[l.type] || "Item";
      return '<button type="button" class="chip lk lk-' + esc(k === "planner" ? "admin" : k) + (gone ? " gone" : "") + (st && st.done ? " done" : "") + '" data-link="' + esc(l.type + "|" + l.id) + '" aria-label="' + esc("Open " + lab.toLowerCase() + " " + title + (gone ? " (archived)" : "")) + '"><small>' + esc(lab) + "</small>" + esc(title) + (gone ? "<small>archived</small>" : "") + "</button>";
    }
    function dot(k) { return '<i class="pdot pc-' + esc(k === "planner" ? "admin" : k || "admin") + '" aria-hidden="true"></i>'; }
    function moodHtml(m) {
      if (!m) return "";
      return '<div class="mood">' + (m.score != null ? "<b>" + m.score + '</b><span>/100 · ' + esc(m.label) + "</span>" : "<b>—</b>") + '</div><p class="basis">' + esc(m.basisText) + "</p>" +
        (m.score != null ? '<div class="mbar" role="img" aria-label="Mood ' + m.score + ' of 100"><i style="width:' + m.score + '%"></i></div>' : "") +
        (m.inputs.length > 1 ? '<ul class="mparts">' + m.inputs.map(function (p) { return "<li><span>" + esc(p.name) + '</span><span class="mb" aria-hidden="true"><i style="width:' + p.v + '%"></i></span><span class="mv">' + p.v + "</span><small>" + esc(p.t) + " · weight " + p.weight + "</small></li>"; }).join("") + "</ul>" : m.inputs.length ? '<p class="hint">' + esc(m.inputs[0].name + ": " + m.inputs[0].t) + "</p>" : "") +
        (m.ignored && m.ignored.length ? '<p class="hint">Your check-in decides the mood; ' + esc(m.ignored.join(", ").toLowerCase()) + " " + (m.ignored.length === 1 ? "is" : "are") + " not counted.</p>" : "") +
        emotionChips(m);
    }
    /* V2.4: a day whose last Garmin sync was before it ended shows "partial" next to its running totals */
    function partialTag() {
      var h = (S.raw && S.raw.health || []).filter(function (x) { return String(x.date).slice(0, 10) === S.date; })[0];
      if (!h || !h.synced_at || S.date >= S.today || !window.PPPlaces) return "";   // no sync time on record: unknown, not partial
      var end = window.PPPlaces.dayStart(D.add(S.date, 1)), at = h.synced_at ? new Date(h.synced_at).getTime() : null;
      if (at != null && at >= end) return "";
      if (window.PPHomeBrief && window.PPHomeBrief.isPartial && !window.PPHomeBrief.isPartial(S.date, h.synced_at, S.today, window.PPPlaces.dayStart)) return "";   // V2.9.8: written at or after 17:00 that day
      var when = at ? new Date(at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "an unknown time";
      return ' <span class="tag partial" title="' + esc("Last synced " + when + ", before 17:00 that day; reading Garmin again fills it in") + '">partial</span>';
    }
    var pill = function (d, k) { return (d.pillars || []).filter(function (p) { return p.key === k; })[0] || null; };

    /* ---- the cards ---- */
    function summaryCard(d) {
      var ov = d.overview || { items: [], topics: [] }, cards = d.cards || [], b = "";
      if (!cards.length && !ov.items.length && !d.summaries) return card("sum", "spirit", "chat", "Day summary", "", none(S.date > S.today ? "Nothing saved for this day yet." : "No summary was saved for this day. Ask Claude to save your day.") + archivedHtml());
      b += '<p class="sub">Saved by Claude from your conversations, not in your notes.' + (cards.some(function (c) { return c.time; }) ? " Sorted by time." : "") + "</p>";
      if (cards.length) b += '<div class="cvs">' + cards.map(convCard).join("") + "</div>";
      if (ov.items.length) {
        var open = S.ptsOpen || !cards.length;
        b += '<div class="pts"><button type="button" class="lnk ptsb" data-pts aria-expanded="' + open + '">' + ov.items.length + (ov.items.length === 1 ? " point" : " points") + " from our conversations</button>" +
          (open ? '<ul class="bul">' + ov.items.map(function (x) { return '<li data-entry="bullet" data-eid="' + esc(x.id) + '"><span class="btx">' + esc(x.text) + "</span>" + menuBtn("bullet", x.id, x.text) + "</li>"; }).join("") + "</ul>" : "") + "</div>";
      }
      if (ov.topics && ov.topics.length) b += '<p class="chips topics">' + ov.topics.map(function (t) { return chip(esc(t)); }).join("") + "</p>";
      b += archivedHtml() + '<ul class="sums">' + (d.summaries || []).map(function (c) { return '<li><span>Saved from ' + (c.source === "voice" ? "voice" : "chat") + (c.time ? " at " + esc(c.time) : "") + (c.cards ? " · " + c.cards + (c.cards === 1 ? " card" : " cards") : "") + '</span><button type="button" class="arch" data-archive="' + esc(c.id) + '" aria-label="Archive this summary' + (c.time ? " from " + esc(c.time) : "") + '">Archive</button></li>'; }).join("") + "</ul>";
      return card("sum", "spirit", "chat", "Day summary", cards.length ? cards.length + (cards.length === 1 ? " card" : " cards") : "", b);
    }
    function healthCard(d) {
      var h = d.health, hp = pill(d, "health"), hd = (hp && hp.data) || {}, b = "";
      if (h) b += kv([["Sleep score", dash(h.sleepScore)], ["Slept", hm(h.sleepMinutes)], h.bed || h.wake ? ["Bed – wake", dash(h.bed) + " – " + dash(h.wake)] : null, ["Body Battery", dash(h.bodyBattery)],
        ["Stress", dash(h.stressAvg) + (h.stressAvg != null ? partialTag() : "")], h.readiness != null ? ["Readiness", dash(h.readiness)] : null, h.restingHr != null ? ["Resting HR", dash(h.restingHr, " bpm")] : null, h.steps != null ? ["Steps", nf(h.steps) + partialTag()] : null]);
      var tr = [];
      (hd.workouts || []).forEach(function (w) { tr.push(li('<button type="button" class="lnk" data-tlworkout="' + esc(w.id || "") + '">' + esc(w.title) + "</button>", [w.start, w.minutes != null ? w.minutes + " min" : null, w.volumeKg != null ? nf(Math.round(w.volumeKg)) + " kg" : null].filter(Boolean).join(" · "))); });
      (hd.activities || []).forEach(function (a) { tr.push(li(esc(a.name), [a.minutes != null ? Math.round(a.minutes) + " min" : null, a.km != null ? a.km + " km" : null].filter(Boolean).join(" · "))); });
      if (tr.length) b += lab("Training") + list(tr);
      if (hd.meals) b += lab("Meals") + list(hd.meals.map(function (m) { return li(esc(m.type) + (m.text ? " · " + esc(m.text) : "")); }));
      if (hd.privateNote) b += '<p class="priv">' + esc(hd.privateNote) + "</p>";
      if (!b) b = none(S.date > S.today ? "Health data arrives after the day." : "No health data for this day.");
      return card("hl", "health", "health", "Health", "", b + '<button type="button" class="lnk more" data-pillar="health">Open Health ›</button>');
    }
    function moodCard(d) {
      var sp = pill(d, "spirit"), sd = (sp && sp.data) || {}, b = moodHtml(d.mood);
      if (d.checkins && d.checkins.length) b += lab("Check-ins") + list(d.checkins.map(function (c) {
        var bits = [c.emotion, c.emotion2].filter(Boolean).join(", ");
        return li((c.time ? '<span class="tm">' + esc(c.time) + "</span>" : "") + "<span>" + esc(bits || (c.by === "claude" ? "noted by Claude" : "check-in")) + (c.note && c.by !== "claude" ? '<span class="line">' + esc(c.note) + "</span>" : "") + "</span>", c.energy != null ? "energy " + c.energy + "/5" : "");
      }));
      if (sd.dailyLog) b += lab("Daily log") + '<p class="chips">' + sd.dailyLog.map(function (t) { return chip(esc(t)); }).join("") + "</p>";
      if (sd.experiences) b += lab("Experiences") + list(sd.experiences.map(function (e) { return li(esc(e.title), esc([e.type, e.place].filter(Boolean).join(" · ")), "xp xp-" + (e.size || "medium")); }));
      if (sd.suggestion) b += '<div class="sugg"><b>' + esc(sd.suggestion.title || "A suggested journal entry") + "</b><small>A suggestion from Claude. Add it to your journal on the Spirit page.</small></div>";
      if (sd.notesWritten) b += '<p class="priv">' + sd.notesWritten + (sd.notesWritten === 1 ? " note" : " notes") + ' written this day. They stay in My words. <button type="button" class="lnk" data-notes>Open My words</button></p>';
      if (!b) b = none("No mood or check-in for this day.");
      return card("md", "spirit", "spirit", "Mood and check-ins", d.mood && d.mood.score != null ? "<b>" + d.mood.score + "</b><small>/100</small>" : "", b);
    }
    function peopleCard(d) {
      var pp = pill(d, "people"), pd = (pp && pp.data) || {}, b = "", seen = {}, n = 0;
      if (pd.contacts) { b += lab("In touch") + list(pd.contacts.map(function (c) { seen[c.id || c.name] = 1; n++; return li(c.id ? '<button type="button" class="lnk" data-person="' + esc(c.id) + '">' + esc(c.name) + "</button>" : esc(c.name), esc(KIND_WORD[c.kind] || "in touch")); })); }
      if (pd.moments) b += lab("Moments") + list(pd.moments.map(function (m) { if (!seen[m.personId || m.name]) { seen[m.personId || m.name] = 1; n++; } return li(menuBtn("moment", m.id, m.line) + "<span>" + (m.personId ? '<button type="button" class="lnk" data-person="' + esc(m.personId) + '">' + esc(m.name) + "</button>" : esc(m.name)) + (m.line ? '<span class="line">' + esc(m.line) + "</span>" : "") + "</span>", '<em class="tone t-' + esc(m.tone) + '">' + esc(m.tone) + "</em>"); }));
      var more = []; (d.cards || []).forEach(function (c) { c.people.forEach(function (p) { var key = p.id || p.name; if (!seen[key]) { seen[key] = 1; n++; more.push(personChip(p)); } }); });
      if (more.length) b += lab("Named in the summary") + '<p class="chips">' + more.join("") + "</p>";
      if (!b) b = none("Nobody logged for this day.");
      return card("pp", "people", "people", "People", n ? "<b>" + n + "</b><small>" + (n === 1 ? "person" : "people") + "</small>" : "", b);
    }
    function moneyCard(d) {
      var m = d.money, b = '<p class="hidebar"><button type="button" class="lnk" data-hide aria-pressed="' + S.hide + '">' + (S.hide ? "Show amounts" : "Hide €") + "</button></p>";
      if (m) {
        b += kv([["Spent", money(m.spent)], ["Received", money(m.received)]]);
        b += list(m.transactions.map(function (t) { return li("<span>" + esc(t.counterparty || t.description || "Transaction") + (t.category ? '<em class="cat">' + esc(t.category) + "</em>" : "") + "</span>", money(t.amount), "tx"); }), "scroll");
      } else b += none("No transactions on this day.");
      return card("mn", "money", "money", "Money", m ? money(m.spent) + "<small>spent</small>" : "", b);
    }
    function musicCard() {
      var MU = window.PPMusic; if (!MU || !S.raw.music || !S.raw.music.length) return "";
      var di = MU.dayPlays(S.raw.music, S.date); if (!di.plays.length) return "";
      var rows = di.plays.map(function (p) { return li('<span class="tm">' + esc(clockOf(p.start)) + "</span><span>" + esc(p.track || "A track") + (p.artist ? '<span class="line">' + esc(p.artist) + "</span>" : "") + "</span>"); });
      return card("mu", "spirit", "music", "Music", "<b>" + di.plays.length + "</b><small>" + (di.plays.length === 1 ? "play" : "plays") + "</small>", list(rows, "scroll mul"));
    }
    function thingsCard(d) {
      var b = "", t = d.tasks, ev = d.events, upd = [];
      (d.pillars || []).forEach(function (p) { if (p.data && p.data.updates) upd = upd.concat(p.data.updates); });
      if (ev) b += lab("Calendar") + list(ev.map(function (x) { return li(dot(x.pillar) + '<span class="tm">' + dash(x.time) + '</span><button type="button" class="lnk" data-tlevent="' + esc(x.id) + '">' + esc(x.title) + "</button>", x.minutes ? x.minutes + " min" : ""); }));
      if (t && t.done.length) b += lab("Done") + list(t.done.map(function (x) { return li(dot(x.pillar) + '<button type="button" class="lnk" data-tltask="' + esc(x.id) + '">' + esc(x.title) + "</button>", x.repeats ? "repeats" : "", "done"); }));
      if (t && t.dueNotDone.length) b += lab("Due, not done") + list(t.dueNotDone.map(function (x) { return li(dot(x.pillar) + '<button type="button" class="lnk" data-tltask="' + esc(x.id) + '">' + esc(x.title) + "</button>", x.doneLater ? "done " + esc(short(x.doneLater)) : x.kind === "deadline" ? "deadline" : ""); }));
      if (upd.length) b += lab("Project updates") + list(upd.map(function (u) { return li(esc(u.title), esc(u.what)); }));
      if (!b) return "";
      return card("th", "admin", "tasks", "Tasks and events", t ? "<b>" + t.done.length + "</b><small>done</small>" : "", '<div class="scroll">' + b + "</div>");
    }
    function mapCard() {
      if (!S.pday || !window.PPDayMap) return "";
      return '<section class="card dm-card pc-time" aria-label="Where you were"><header class="ch2"><i class="ic">' + ICON.map + '</i><h2>Where you were</h2><span class="fig"><small>' + S.pday.stays.length + (S.pday.stays.length === 1 ? " stay" : " stays") + ", " + S.pday.trips.length + (S.pday.trips.length === 1 ? " trip" : " trips") + '</small></span></header><div class="dm-body"><div class="dm-slot"></div>' + window.PPDayMap.listHtml(S.pday, { canLike: !!o.onLikePlace }) + "</div></section>";
    }
    function dayHtml() {
      var d = D.build(S.date, S.raw), tl = "";
      if (window.PPDayTimeline) {
        var nowD = new Date(), nowMin = nowD.getHours() * 60 + nowD.getMinutes();
        S.tl = window.PPDayTimeline.model(S.date, S.raw, { today: S.today, nowMin: nowMin });
        tl = window.PPDayTimeline.html(S.tl, { zoom: S.tlz, hide: S.hide, day0: window.PPPlaces ? window.PPPlaces.dayStart(S.date) : "", money: function (v) { return S.hide ? "€ ••" : moneyRaw(v); } });
      }
      if (!tl) tl = '<section class="card tl tl-none"><div class="tl-head"><h2>The day, hour by hour</h2></div>' + none(S.date > S.today ? "This day hasn’t happened yet." : "Nothing with a time was recorded for this day.") + "</section>";
      var pl = S.tl && S.tl.lanes.filter(function (l) { return l.key === "places"; })[0];
      S.pday = pl ? pl.day : null;
      var mini = [healthCard(d), moodCard(d), peopleCard(d), moneyCard(d), musicCard(), thingsCard(d)].filter(Boolean).join("");
      return '<div class="board"><div class="main">' + tl + '<div class="mini">' + mini + "</div></div>" +
        '<div class="side">' + summaryCard(d) + mapCard() + "</div></div>";
    }
    function chart(m, key, kind, max, days) {
      var vals = days.map(function (d) { return D.metric(d, m); }), have = vals.filter(function (v) { return v != null; });
      var W = 320, H = 96, L = 4, T = 8, B = 16, n = days.length, top = max || Math.max.apply(null, have.concat([1])), lo = kind === "line" && !max && have.length ? Math.min.apply(null, have) * 0.9 : 0;
      var x = function (i) { return L + (n === 1 ? (W - 2 * L) / 2 : i * (W - 2 * L) / (n - 1)); }, y = function (v) { return T + (H - T - B) * (1 - (v - lo) / ((top - lo) || 1)); };
      var avg = have.length ? have.reduce(function (s, v) { return s + v; }, 0) / have.length : null, last = null; for (var i = n - 1; i >= 0; i--) if (vals[i] != null) { last = vals[i]; break; }
      var fmtV = function (v) { return m === "spending" ? (S.hide ? "€ ••" : moneyRaw(v)) : nf(Math.round(v * 10) / 10); };
      var g = '<line class="base" x1="' + L + '" y1="' + (H - B) + '" x2="' + (W - L) + '" y2="' + (H - B) + '"/>';
      if (kind === "line") { var seg = [], cur = []; vals.forEach(function (v, i) { if (v == null) { if (cur.length) seg.push(cur); cur = []; } else cur.push(x(i).toFixed(1) + "," + y(v).toFixed(1)); }); if (cur.length) seg.push(cur); g += seg.map(function (s) { return '<polyline points="' + s.join(" ") + '"/>'; }).join(""); }
      var bw = Math.max(2, Math.min(14, (W - 2 * L) / n - 2));
      vals.forEach(function (v, i) {
        if (v == null) return; var lb = short(days[i].date) + ": " + fmtV(v);
        g += kind === "bar" ? '<rect class="pt" data-date="' + days[i].date + '" tabindex="0" role="link" aria-label="' + esc(lb) + '" x="' + (x(i) - bw / 2).toFixed(1) + '" y="' + y(v).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(1, H - B - y(v)).toFixed(1) + '" rx="2"><title>' + esc(lb) + "</title></rect>"
          : '<circle class="pt' + (n > 45 ? " sm" : "") + '" data-date="' + days[i].date + '" tabindex="0" role="link" aria-label="' + esc(lb) + '" cx="' + x(i).toFixed(1) + '" cy="' + y(v).toFixed(1) + '" r="' + (n > 45 ? 1.8 : 3.2) + '"><title>' + esc(lb) + "</title></circle>";
      });
      g += '<text class="ax" x="' + L + '" y="' + (H - 3) + '">' + esc(short(days[0].date)) + '</text><text class="ax" x="' + (W - L) + '" y="' + (H - 3) + '" text-anchor="end">' + esc(short(days[n - 1].date)) + "</text>";
      return '<section class="card chc pc-' + key + '"><header class="ch2"><h2>' + esc(D.METRICS[m]) + "</h2></header>" + (have.length ? '<p class="num"><b>' + fmtV(last) + "</b><span>latest · average " + fmtV(avg) + " · " + have.length + " of " + n + ' days</span></p><svg viewBox="0 0 ' + W + " " + H + '" role="group" aria-label="' + esc(D.METRICS[m]) + ' by day">' + g + "</svg>" : none("No data in this period.")) + "</section>";
    }
    function trendsHtml() {
      var r = need(), days = D.range(r[0], r[1]).map(function (d) { return D.build(d, S.raw); });
      return '<p class="sub">Each metric by day. Click a point to open that day.</p><div class="charts">' + CHARTS.map(function (c) { return chart(c[0], c[1], c[2], c[3], days); }).join("") + "</div>";
    }
    function draw() {
      dp.dataset.theme = S.theme;
      var f = root.activeElement, keep = f && (f.getAttribute("data-go") || f.getAttribute("data-pts") != null && "pts" || f.id);
      dp.innerHTML = '<div class="wrap">' + head() + (S.err ? '<section class="card empty"><p>' + esc(S.err) + '</p><button type="button" class="btn" data-retry="1">Try again</button></section>' : S.loading || !S.raw ? (S.tab === "day" ? skeleton() : '<p class="loading" role="status">Loading…</p>') : S.tab === "trends" ? trendsHtml() : dayHtml()) + "</div>";
      afterDraw();
      if (keep) { var el = dp.querySelector('[data-go="' + keep + '"]') || (keep === "pts" ? dp.querySelector("[data-pts]") : null) || (keep === "dpDate" ? dp.querySelector("#dpDate") : null); if (el) el.focus({ preventScroll: true }); }
    }
    function askLinks() {
      var keys = Object.keys(S.lkWant); if (!keys.length || !o.linkState) return;
      var list = keys.map(function (k) { S.lkAsk[k] = 1; return S.lkWant[k]; }); S.lkWant = {};
      Promise.resolve(o.linkState(list)).then(function (m) { var any = false; Object.keys(m || {}).forEach(function (k) { S.lk[k] = m[k]; any = true; }); if (any) draw(); }, function () { /* chips stay as saved */ });
    }
    function afterDraw() {
      askLinks();
      // labels inside a bar only when they fit: nothing is ever cut off (the full name is on hover, focus or tap)
      [].forEach.call(dp.querySelectorAll(".tl-stay .tx, .tl-bl .tx"), function (t) { t.parentNode.classList.toggle("nolab", t.scrollWidth > t.parentNode.clientWidth - 6); });
      [].forEach.call(dp.querySelectorAll(".tl-trip"), function (t) { t.classList.toggle("narrow", t.clientWidth < 20); });
      // the map: kept across redraws of the same day (a toggle never reloads the tiles)
      var slot = dp.querySelector(".dm-slot"), mkey = S.date + "|" + S.theme;
      if (slot && S.pday && window.PPDayMap) {
        if (S.map && S.map.key === mkey) { slot.appendChild(S.map.wrap); setTimeout(function () { if (S.map && S.map.wrap.isConnected) { try { S.map.h.map.invalidateSize(); } catch (x) { /* replaced */ } } }, 0); }
        else {
          if (S.map) S.map.h.destroy();
          var wrap = document.createElement("div"); wrap.className = "dm-wrap"; slot.appendChild(wrap);
          var hnd = window.PPDayMap.mount(wrap, { day: S.pday, pings: (S.raw.loc && S.raw.loc.pings) || [], places: (S.raw.loc && S.raw.loc.places) || [], theme: S.theme, onPick: function (pk) { pick(pk, true); }, onHover: function (pk) { mark(pk); } });
          S.map = hnd ? { key: mkey, wrap: wrap, h: hnd } : null;
        }
        if (S.sel) mark(S.sel);
      } else if (S.map && !slot) { S.map.h.destroy(); S.map = null; }
    }
    /* one stay or trip marked in the timeline, the list and the map */
    function mark(pk) {
      [].forEach.call(dp.querySelectorAll("[data-pk].hl"), function (e) { e.classList.remove("hl"); });
      if (pk) [].forEach.call(dp.querySelectorAll('[data-pk="' + pk + '"]'), function (e) { e.classList.add("hl"); });
      if (S.map) S.map.h.highlight(pk);
    }
    function pick(pk, fromMap) { S.sel = S.sel === pk && !fromMap ? null : pk; mark(S.sel); if (S.sel && S.map && !fromMap) S.map.h.focus(S.sel); if (fromMap) { var li2 = dp.querySelector('.dm-list [data-pk="' + pk + '"]'); if (li2) li2.scrollIntoView({ block: "nearest" }); } }
    function go(date, tab) { S.menu = null; S.sel = null; S.muAll = false; S.ptsOpen = false; if (date) S.date = date; if (tab) S.tab = tab; if (o.onChange) o.onChange(S.date, S.tab); return load(); }
    function step(n) { if (S.tab === "day") go(D.add(S.date, n)); }
    dp.addEventListener("click", function (e) {
      var t = e.target.closest && e.target.closest("[data-go],[data-tab],[data-span],[data-date],[data-retry],[data-archive],[data-back],[data-pillar],[data-person],[data-notes],[data-hide],[data-tlzoom],[data-tlplace],[data-tlnote],[data-tlworkout],[data-tltask],[data-tlevent],[data-tlov],[data-tlcard],[data-menu],[data-entryact],[data-showarch],[data-hidearch],[data-restore],[data-pk],[data-like],[data-pts],[data-link]"); if (!t || t.disabled) return; var d = t.dataset;
      if (d.link) { var lp = d.link.split("|"); if (o.onOpenLink) o.onOpenLink(lp[0], lp[1]); else if (lp[0] === "person" && o.onOpenPerson) o.onOpenPerson(lp[1]); else if (lp[0] === "task" && o.onOpenTask) o.onOpenTask(lp[1]); else if (lp[0] === "event" && o.onOpenEvent) o.onOpenEvent(lp[1]); return; }
      if (d.hide != null) { S.hide = !S.hide; try { localStorage.setItem("pp_hide_amounts", S.hide ? "1" : "0"); } catch (x) { /* this browser only */ } draw(); var hb = dp.querySelector("[data-hide]"); if (hb) hb.focus({ preventScroll: true }); return; }
      if (d.pts != null) { S.ptsOpen = !S.ptsOpen; draw(); var pb = dp.querySelector("[data-pts]"); if (pb) pb.focus({ preventScroll: true }); return; }
      if (d.menu) { var mp = d.menu.split("|"); S.menu = S.menu && S.menu.id === mp[1] ? null : { kind: mp[0], id: mp[1] }; draw(); var mb = dp.querySelector('[data-menu="' + d.menu + '"]'); if (mb) { var first = mb.parentNode.querySelector("[data-entryact]"); (first || mb).focus({ preventScroll: true }); } return; }
      if (d.entryact && S.menu && o.onEntry) {
        var mv = d.entryact === "move" ? (t.parentNode.querySelector("[data-movedate]") || {}).value : null;
        if (d.entryact === "move" && (!/^\d{4}-\d{2}-\d{2}$/.test(mv || "") || mv === S.date)) { S.menu.err = "Pick another day first."; draw(); return; }
        var job = { action: d.entryact, kind: S.menu.kind, id: S.menu.id, date: S.date, to: mv }; t.disabled = true;
        Promise.resolve(o.onEntry(job)).then(function () { S.menu = null; S.archived = null; reloadNow(); }, function (er) { S.menu.err = (er && er.message) || "That didn't work."; draw(); });
        return;
      }
      if (d.showarch != null) { Promise.resolve(o.loadArchived(S.date)).then(function (a) { S.archived = Object.assign({ date: S.date, bullets: [], cards: [], moments: [] }, a || {}); draw(); }); return; }
      if (d.hidearch != null) { S.archived = null; draw(); return; }
      if (d.restore && o.onEntry) { var rp = d.restore.split("|"); t.disabled = true; Promise.resolve(o.onEntry({ action: "restore", kind: rp[0], id: rp[1], date: S.date })).then(function () { S.archived = null; reloadNow(); }, function () { t.disabled = false; }); return; }
      if (d.like != null && o.onLikePlace && S.pday) { var st = S.pday.stays[+d.like]; if (st) { t.disabled = true; Promise.resolve(o.onLikePlace({ name: st.name, lat: st.lat, lng: st.lng })).then(function () { reloadNow(); }, function () { t.disabled = false; }); } return; }
      if (d.pk) { pick(d.pk); return; }
      if (d.tlzoom) {
        var sc = dp.querySelector(".tl-scroll"), mid = sc ? (sc.scrollLeft + sc.clientWidth / 2) / sc.scrollWidth : 0.5;
        S.tlz = Math.max(0, Math.min(3, S.tlz + +d.tlzoom)); draw();
        var sc2 = dp.querySelector(".tl-scroll"); if (sc2) sc2.scrollLeft = mid * sc2.scrollWidth - sc2.clientWidth / 2;
        var zb = dp.querySelector('[data-tlzoom="' + d.tlzoom + '"]:not([disabled])') || dp.querySelector("[data-tlzoom]:not([disabled])"); if (zb) zb.focus({ preventScroll: true });
        return;
      }
      if (d.tlplace) { var pp = d.tlplace.split("|"); if (o.onOpenPlace) o.onOpenPlace(+pp[0], +pp[1], pp.slice(2).join("|")); return; }
      if (d.tlnote) { if (o.onOpenNote) o.onOpenNote(d.tlnote); return; }
      if (d.tlworkout != null) { if (o.onOpenWorkout) o.onOpenWorkout(d.tlworkout); else if (o.onOpenPillar) o.onOpenPillar("health"); return; }
      if (d.tltask) { if (o.onOpenTask) o.onOpenTask(d.tltask); return; }
      if (d.tlevent) { if (o.onOpenEvent) o.onOpenEvent(d.tlevent); return; }
      // a summary card on the timeline: scroll to it in the Day summary
      if (d.tlcard) { var cv = dp.querySelector("#cv-" + String(d.tlcard).replace(/[^\w-]/g, "")); if (cv) { cv.scrollIntoView({ behavior: "smooth", block: "nearest" }); cv.classList.add("flash"); cv.tabIndex = -1; cv.focus({ preventScroll: true }); setTimeout(function () { cv.classList.remove("flash"); }, 1600); } return; }
      if (d.tlov) { var ovs = dp.querySelector(".card.sum"); if (ovs) { ovs.scrollIntoView({ behavior: "smooth", block: "start" }); var h2 = ovs.querySelector("h2"); if (h2) { h2.tabIndex = -1; h2.focus({ preventScroll: true }); } } return; }
      if (d.back != null) { if (o.onBack) o.onBack(S.back); return; }   // back to where the day was opened from
      if (d.go) go(d.go === "today" ? S.today : D.add(S.date, +d.go));
      else if (d.tab) go(null, d.tab);
      else if (d.span) { S.span = +d.span; load(); }
      else if (d.pillar) { if (o.onOpenPillar) o.onOpenPillar(d.pillar); }
      else if (d.person) { if (o.onOpenPerson) o.onOpenPerson(d.person); }
      else if (d.notes != null) { var b = D.build(S.date, S.raw); if (o.onOpenNote && b.notes && b.notes[0]) o.onOpenNote(b.notes[0].id); }
      else if (d.date) go(d.date, "day");
      else if (d.retry) { reloadNow(); }
      else if (d.archive && o.onArchiveSummary) { t.disabled = true; Promise.resolve(o.onArchiveSummary(d.archive)).then(function () { reloadNow(); }, function () { t.disabled = false; }); }
    });
    // V2.3: the timeline's details on hover and on keyboard focus
    function tlTip(b) {
      var tl = b.closest(".tl"), tip = tl && tl.querySelector(".tl-tip"); if (!tip) return;
      tip.textContent = b.getAttribute("data-tip"); tip.hidden = false;
      var r = b.getBoundingClientRect(), hr = tl.getBoundingClientRect(), w = tip.offsetWidth, left = Math.max(r.left, hr.left), x = left - hr.left + Math.min(r.width, 40) / 2;
      tip.style.left = Math.max(4, Math.min(hr.width - w - 4, x - w / 2)) + "px"; tip.style.top = (r.top - hr.top - tip.offsetHeight - 6) + "px";
    }
    function tlHide() { var tip = dp.querySelector(".tl-tip"); if (tip) tip.hidden = true; }
    dp.addEventListener("pointerover", function (e) { var b = e.target.closest && e.target.closest(".tl [data-tip]"); if (b) tlTip(b); var pk = e.target.closest && e.target.closest("[data-pk]"); if (pk && !S.sel) mark(pk.dataset.pk); });
    // hovering the timeline: a dot on the map where the owner was at that time
    dp.addEventListener("pointermove", function (e) {
      if (!S.map) return; var inner = e.target.closest && e.target.closest(".tl-inner"); if (!inner) return;
      var cell = inner.querySelector(".tl-row[data-lane] .tl-cell"); if (!cell) return; var r = cell.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right) return;
      var f = +inner.dataset.from, to = +inner.dataset.to, d0 = +inner.dataset.day0; if (!d0) return;
      S.map.h.dot(d0 + (f + (e.clientX - r.left) / r.width * (to - f)) * 60000);
    });
    dp.addEventListener("pointerleave", function () { if (S.map) S.map.h.dot(null); if (!S.sel) mark(null); }, true);
    dp.addEventListener("pointerout", function (e) { if (e.target.closest && e.target.closest(".tl [data-tip]")) tlHide(); });
    dp.addEventListener("focusin", function (e) { var b = e.target.closest && e.target.closest(".tl [data-tip]"); if (b) tlTip(b); else tlHide(); var pk = e.target.closest && e.target.closest("[data-pk]"); if (pk && !S.sel) mark(pk.dataset.pk); });
    dp.addEventListener("change", function (e) { if (e.target.id === "dpDate" && /^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) go(e.target.value); });
    dp.addEventListener("keydown", function (e) {
      var t = e.target.closest && e.target.closest(".pt[data-date]"); if (t && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); go(t.dataset.date, "day"); return; }
      var lp = e.target.closest && e.target.closest(".dm-list [data-pk]"); if (lp && (e.key === "Enter" || e.key === " ") && e.target === lp) { e.preventDefault(); pick(lp.dataset.pk); return; }
      if (e.key === "Escape" && S.menu) { var back = S.menu.kind + "|" + S.menu.id; S.menu = null; draw(); var b2 = dp.querySelector('[data-menu="' + back + '"]'); if (b2) b2.focus({ preventScroll: true }); }
    });
    /* V2.9.3: ← and → change the day, the same as Home, while the Day page is on screen; not while typing, inside the
       timeline or the map (their arrows scroll), in an open ⋯ menu or with a modifier key */
    function shown() { return host.isConnected && host.getClientRects().length > 0 && getComputedStyle(host).display !== "none"; }
    function onKey(e) {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
      if (S.tab !== "day" || S.menu || !shown()) return;
      var path = e.composedPath ? e.composedPath() : [e.target], el = path[0];
      if (el && el.matches && el.matches("input,textarea,select,[contenteditable],[contenteditable=true]")) return;
      if (path.some(function (n) { return n && n.classList && (n.classList.contains("tl-scroll") || n.classList.contains("dm-map") || n.classList.contains("leaflet-container")); })) return;
      if (path.some(function (n) { return n && n.getAttribute && n.getAttribute("role") === "dialog"; })) return;
      e.preventDefault(); step(e.key === "ArrowLeft" ? -1 : 1);
    }
    document.addEventListener("keydown", onKey);
    /* a sideways swipe on a phone: right = the day before, left = the day after (not on the timeline, the map or a list
       that scrolls sideways, and only a clear, quick, mostly sideways swipe) */
    var sw = null;
    dp.addEventListener("touchstart", function (e) {
      if (e.touches.length !== 1 || S.tab !== "day") { sw = null; return; }
      var path = e.composedPath ? e.composedPath() : [], skip = path.some(function (n) { return n && n.classList && (n.classList.contains("tl-scroll") || n.classList.contains("dm-map") || n.classList.contains("leaflet-container") || n.classList.contains("em-p")); });
      sw = skip ? null : { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() };
    }, { passive: true });
    dp.addEventListener("touchend", function (e) {
      if (!sw || !e.changedTouches.length) return; var dx = e.changedTouches[0].clientX - sw.x, dy = e.changedTouches[0].clientY - sw.y, dt = Date.now() - sw.t; sw = null;
      if (Math.abs(dx) >= 70 && Math.abs(dx) > 2 * Math.abs(dy) && dt < 700) step(dx > 0 ? -1 : 1);
    }, { passive: true });
    load();
    return {
      show: function (date, tab, back) { var hadBack = S.back; S.back = back || null; if (hadBack !== S.back && S.raw) draw(); if ((date && date !== S.date) || (tab && tab !== S.tab)) { if (date) S.date = date; if (tab) S.tab = tab; } return load(); },
      update: function (d) { if (d.theme && d.theme !== S.theme) { S.theme = d.theme; if (S.raw && !S.loading) draw(); } if (d.today) S.today = d.today; var h = readHide(); if (h !== S.hide) { S.hide = h; if (S.raw && !d.refresh) draw(); } if (d.refresh && (d.force || Date.now() - S.loadedAt > 30000)) { S.rawKey = ""; S.cache = {}; S.lk = {}; S.lkAsk = {}; } return load(); },
      state: function () { return { date: S.date, tab: S.tab, span: S.span }; },
      step: step,
      destroy: function () { document.removeEventListener("keydown", onKey); if (S.map) { try { S.map.h.destroy(); } catch (x) { /* gone */ } } }
    };
  };
})();
