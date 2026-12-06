/* The Day page (V2.2, timeline V2.3): one date, built from pillar cards, plus trends across days. A view only: the one thing it can do
   is archive a conversation summary (and remember Hide €).
   The host hands over load(from, to) → the raw rows for that range; PPDay.build (supabase/functions/_shared/day.js,
   the same code the connector uses) turns them into a day: the stats strip, "From our conversations" (every bullet of
   every summary saved that day), then one card per pillar that had something (Health, Money, Work, People, Spirit,
   Admin), each with what we talked about and that pillar's own data. The mood is PPMood.day, the same everywhere.
   On phones the cards are collapsed to their header and key number; a tap opens one.
   V2.3: under the stats strip, the 24-hour timeline (day/timeline.js): sleep, stress, body battery, places, training,
   notes and words, things, money, at the times they happened; [−] [+] zoom; click a station to open it. */
(function () {
  var D = window.PPDay, P = window.PPDayPage = {};
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var dash = function (v, suffix) { return v == null ? "—" : esc(v) + (suffix || ""); };
  var hm = function (m) { return m == null ? "—" : Math.floor(m / 60) + " h " + ("0" + Math.round(m % 60)).slice(-2); };
  var nf = function (v) { return v == null ? "—" : new Intl.NumberFormat("en-GB").format(v); };
  var long = function (d) { return new Date(d + "T12:00:00").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }); };
  var short = function (d) { return new Date(d + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" }); };
  var CHARTS = [["sleepScore", "health", "line", 100], ["mood", "spirit", "line", 100], ["stressAvg", "health", "line", 100], ["steps", "health", "bar"], ["restingHr", "health", "line"], ["workoutVolume", "health", "bar"], ["tasksDone", "admin", "bar"], ["spending", "task", "bar"]];
  var I = function (p) { return '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + p + "</svg>"; };
  var ICON = {
    health: I('<path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 7.5 2.8C19.5 15.4 12 20 12 20z"/><path d="M7.5 12h2.2l1.3-2.2 2 4 1.2-1.8h2.3"/>'),
    money: I('<ellipse cx="10" cy="7.5" rx="5.5" ry="2.5"/><path d="M4.5 7.5v4c0 1.4 2.5 2.5 5.5 2.5s5.5-1.1 5.5-2.5v-4"/><path d="M8.5 16.4c.5 1.2 2.8 2.1 5.5 2.1 3 0 5.5-1.1 5.5-2.5v-4c0-1.2-1.7-2.1-4-2.4"/>'),
    work: I('<rect x="3.5" y="7.5" width="17" height="12" rx="2.5"/><path d="M9 7.5V6a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1.5M3.5 12.5h17"/>'),
    people: I('<circle cx="9" cy="8.5" r="3"/><path d="M3.5 19c.6-3 2.8-5 5.5-5s4.9 2 5.5 5"/><circle cx="16.5" cy="9.5" r="2.3"/><path d="M15.5 14.2c2.3.1 4.2 1.9 4.8 4.3"/>'),
    spirit: I('<path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9z"/><path d="M18.5 16.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z"/>'),
    admin: I('<rect x="4" y="5.5" width="16" height="14" rx="2.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/><path d="M9 14.6l2 2 4-4"/>'),
    chat: I('<path d="M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 19 16.5h-8l-4.5 3.5v-3.5H5A1.5 1.5 0 0 1 3.5 15V7A1.5 1.5 0 0 1 5 5.5z"/>')
  };
  var TONE_WORD = { positive: "positive", neutral: "neutral", strained: "strained", conflict: "conflict" };
  var KIND_WORD = { call: "talked", met: "met", message: "messaged", other: "in touch" };

  P.mount = function (host, o) {
    var root = host.shadowRoot || host.attachShadow({ mode: "open" });
    var S = { back: o.back || null, date: o.date || o.today, today: o.today, tab: o.tab || "day", span: 30, raw: null, rawKey: "", err: "", loading: false, theme: o.theme || "light", open: {}, hide: readHide(), tlz: 0, cache: {}, loadedAt: 0, sel: null, menu: null, archived: null, map: null };
    root.innerHTML = (o.leafletCss ? '<link rel="stylesheet" href="' + o.leafletCss + '">' : "") + '<link rel="stylesheet" href="' + (o.css || "day/day.css") + '"><div class="dp"></div>';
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
      return '<div class="strip sk" aria-hidden="true">' + "<div class=\"tile\"><span>&nbsp;</span><b>&nbsp;</b></div>".repeat(6) + '</div><section class="tl sk" aria-hidden="true"><div class="tl-head"><h2>The day, hour by hour</h2></div><div class="skl"></div><div class="skl"></div><div class="skl"></div></section><p class="loading" role="status">Loading the day…</p>';
    }
    function head() {
      var isToday = S.date === S.today, trends = S.tab === "trends";
      return '<header class="top"><div class="ttl">' + (S.back ? '<button type="button" class="btn back" data-back>← ' + esc(S.back.label || "Back") + "</button>" : "") +
        '<p class="eyebrow">' + (trends ? "Trends" : isToday ? "Today" : S.date < S.today ? "A past day" : "A day ahead") + "</p><h1>" + esc(trends ? "The last " + S.span + " days" : long(S.date)) + "</h1></div>" +
        '<div class="tools">' + (trends ? "" : '<span class="nav"><button type="button" class="btn ic" data-go="-1" aria-label="Previous day">‹</button><input class="btn date" id="dpDate" type="date" value="' + esc(S.date) + '" aria-label="Choose a date"><button type="button" class="btn ic" data-go="1" aria-label="Next day">›</button><button type="button" class="btn" data-go="today"' + (isToday ? " disabled" : "") + ">Today</button></span>") +
        '<span class="seg" role="group" aria-label="View"><button type="button" data-tab="day" aria-pressed="' + (S.tab === "day") + '">Day</button><button type="button" data-tab="trends" aria-pressed="' + trends + '">Trends</button></span>' +
        (trends ? '<span class="seg" role="group" aria-label="Period">' + [7, 30, 90].map(function (n) { return '<button type="button" data-span="' + n + '" aria-pressed="' + (S.span === n) + '">' + n + " days</button>"; }).join("") + "</span>" : "") + "</div></header>";
    }
    var lab = function (t, extra) { return '<p class="lab">' + esc(t) + (extra || "") + "</p>"; };
    var kv = function (rows) { rows = rows.filter(function (r) { return r; }); return rows.length ? '<dl class="kv">' + rows.map(function (r) { return "<div><dt>" + esc(r[0]) + "</dt><dd>" + r[1] + "</dd></div>"; }).join("") + "</dl>" : ""; };
    var li = function (main, side, cls) { return "<li" + (cls ? ' class="' + cls + '"' : "") + ">" + main + (side ? "<small>" + side + "</small>" : "") + "</li>"; };
    var list = function (items) { return items.length ? '<ul class="list">' + items.join("") + "</ul>" : ""; };
    var chip = function (txt, cls, attrs) { return '<span class="chip' + (cls ? " " + cls : "") + '"' + (attrs || "") + ">" + txt + "</span>"; };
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
    /* the ⋯ menu of one bullet, card or moment: Archive, Move to another day (archived ones can be restored) */
    function menuBtn(kind, id, what) {
      if (!id || !o.onEntry) return "";
      var open = S.menu && S.menu.id === id, mid = "em-" + D.hash ? "em-" + String(id).replace(/[^\w-]/g, "") : "em";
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
    function convCard(c) {
      var meta = [];
      if (c.kind === "personal" && c.toneWord) meta.push(chip("Tone: " + esc(c.toneWord), "tonec"));
      if (c.emotion) meta.push(chip(esc(c.emotion) + "<small>read from conversation</small>", "emo read"));
      if (c.emotion2) meta.push(chip(esc(c.emotion2) + "<small>read from conversation</small>", "emo read"));
      c.people.forEach(function (p) { meta.push(personChip(p, p.tone)); });
      return '<article class="cv' + (c.kind === "personal" ? " personal" : "") + '" data-entry="card" data-eid="' + esc(c.id) + '">' + menuBtn("card", c.id, c.title) + '<h3>' + esc(c.title) + (c.kind === "personal" ? '<span class="kind">personal</span>' : "") + "</h3>" + (c.text ? "<p>" + esc(c.text) + "</p>" : "") + (meta.length ? '<p class="chips">' + meta.join("") + "</p>" : "") + "</article>";
    }
    function tasksHtml(t) {
      if (!t) return "";
      return (t.done.length ? lab("Done") + list(t.done.map(function (x) { return li('<span class="ck" aria-hidden="true">✓</span>' + esc(x.title), x.repeats ? "repeats" : "", "done"); })) : "") +
        (t.due.length ? lab("Due, not done") + list(t.due.map(function (x) { return li('<span class="ck" aria-hidden="true">' + (x.kind === "deadline" ? "◆" : "○") + "</span>" + esc(x.title), x.doneLater ? "done " + esc(short(x.doneLater)) : ""); })) : "");
    }
    function eventsHtml(e) { return e ? lab("Calendar") + list(e.map(function (x) { return li('<span class="tm">' + dash(x.time) + "</span>" + esc(x.title), x.minutes ? x.minutes + " min" : ""); })) : ""; }
    function moodHtml(m) {
      if (!m) return "";
      return '<div class="mood">' + (m.score != null ? "<b>" + m.score + '</b><span>/100 · ' + esc(m.label) + "</span>" : "<b>—</b>") + '</div><p class="basis">' + esc(m.basisText) + "</p>" +
        (m.score != null ? '<div class="mbar" role="img" aria-label="Mood ' + m.score + ' of 100"><i style="width:' + m.score + '%"></i></div>' : "") +
        (m.inputs.length ? '<ul class="mparts">' + m.inputs.map(function (p) { return "<li><span>" + esc(p.name) + '</span><span class="mb" aria-hidden="true"><i style="width:' + p.v + '%"></i></span><span class="mv">' + p.v + "</span><small>" + esc(p.t) + (m.inputs.length > 1 ? " · weight " + p.weight : "") + "</small></li>"; }).join("") + "</ul>" : "") +
        (m.ignored && m.ignored.length ? '<p class="hint">Your check-in decides the mood; ' + esc(m.ignored.join(", ").toLowerCase()) + " " + (m.ignored.length === 1 ? "is" : "are") + " not counted.</p>" : "") +
        emotionChips(m);
    }
    function dataHtml(p) {
      var d = p.data; if (!d) return "";
      var h = "";
      if (p.key === "health") {
        h += kv([d.sleep ? ["Sleep score", dash(d.sleep.score)] : null, d.sleep ? ["Slept", hm(d.sleep.minutes)] : null, d.sleep && (d.sleep.bed || d.sleep.wake) ? ["Bed and wake", dash(d.sleep.bed) + " – " + dash(d.sleep.wake)] : null,
          d.restingHr != null ? ["Resting heart rate", dash(d.restingHr, " bpm")] : null, d.stressAvg != null ? ["Stress", dash(d.stressAvg) + partialTag()] : null, d.steps != null ? ["Steps", nf(d.steps) + partialTag()] : null, d.bodyBattery != null ? ["Body Battery", dash(d.bodyBattery)] : null]);
        (d.workouts || []).forEach(function (w) {
          h += '<div class="wo"><p class="t">' + esc(w.title) + "<small>" + [w.start, w.minutes != null ? w.minutes + " min" : null, w.volumeKg != null ? nf(Math.round(w.volumeKg)) + " kg" : null].filter(Boolean).join(" · ") + "</small></p>" +
            (w.exercises.length ? '<ul class="ex">' + w.exercises.slice(0, 8).map(function (e) { return "<li><span>" + esc(e.name) + "</span><span>" + dash(e.topSet) + "</span></li>"; }).join("") + (w.exercises.length > 8 ? '<li class="more">and ' + (w.exercises.length - 8) + " more</li>" : "") + "</ul>" : "") + "</div>";
        });
        (d.activities || []).forEach(function (a) { h += '<div class="wo"><p class="t">' + esc(a.name) + "<small>" + [a.minutes != null ? Math.round(a.minutes) + " min" : null, a.km != null ? a.km + " km" : null, a.avgHr != null ? a.avgHr + " bpm" : null].filter(Boolean).join(" · ") + "</small></p></div>"; });
        if (d.meals) h += lab("Meals") + list(d.meals.map(function (m) { return li(esc(m.type) + (m.text ? " · " + esc(m.text) : "")); }));
        if (d.privateNote) h += '<p class="priv">' + esc(d.privateNote) + "</p>";
      }
      if (p.key === "money") {
        h += '<p class="hidebar"><button type="button" class="lnk" data-hide aria-pressed="' + S.hide + '">' + (S.hide ? "Show amounts" : "Hide €") + "</button></p>" + kv([["Spent", money(d.spent)], ["Received", money(d.received)]]);
        if (d.transactions) h += list(d.transactions.map(function (t) { return li("<span>" + esc(t.counterparty || t.description || "Transaction") + (t.category ? '<em class="cat">' + esc(t.category) + "</em>" : "") + "</span>", money(t.amount), "tx"); }));
      }
      if (p.key === "work" && d.updates) h += lab("Project updates") + list(d.updates.map(function (u) { return li(esc(u.title), esc(u.what)); }));
      if (p.key === "people") {
        if (d.contacts) h += lab("In touch") + list(d.contacts.map(function (c) { return li(c.id ? '<button type="button" class="lnk" data-person="' + esc(c.id) + '">' + esc(c.name) + "</button>" : esc(c.name), esc(KIND_WORD[c.kind] || "in touch")); }));
        if (d.moments) h += lab("Moments") + list(d.moments.map(function (m) { return li(menuBtn("moment", m.id, m.line) + (m.personId ? '<button type="button" class="lnk" data-person="' + esc(m.personId) + '">' + esc(m.name) + "</button>" : esc(m.name)) + (m.line ? '<span class="line">' + esc(m.line) + "</span>" : ""), '<em class="tone t-' + esc(m.tone) + '">' + esc(m.tone) + "</em>"); }));
      }
      if (p.key === "spirit") {
        h += moodHtml(d.mood);
        h += kv([d.energy != null ? ["Energy", d.energy + " of 5"] : null, d.checkinNote ? ["Your note", esc(d.checkinNote)] : null]);
        if (d.dailyLog) h += lab("Daily log") + '<p class="chips">' + d.dailyLog.map(function (t) { return chip(esc(t)); }).join("") + "</p>";
        if (d.experiences) h += lab("Experiences", "<small> · they fill life force</small>") + list(d.experiences.map(function (e) { return li(esc(e.title), esc([e.type, e.place].filter(Boolean).join(" · ")), "xp xp-" + (e.size || "medium")); }));
        if (d.suggestion) h += lab("Journal suggestion") + '<div class="sugg"><b>' + esc(d.suggestion.title || "A suggested entry") + "</b>" + (d.suggestion.text ? "<span>" + esc(d.suggestion.text) + "</span>" : "") + '<small>A suggestion from Claude. Add it to your journal on the Spirit page.</small></div>';
        if (d.notesWritten) h += '<p class="priv">' + d.notesWritten + (d.notesWritten === 1 ? " note" : " notes") + ' written this day. Your notes stay in My words. <button type="button" class="lnk" data-notes>Open My words</button></p>';
      }
      h += tasksHtml(d.tasks) + eventsHtml(d.events);
      return h;
    }
    /* V2.4: a day whose last Garmin sync was before it ended shows "partial" next to its running totals */
    function partialTag() {
      var h = (S.raw && S.raw.health || []).filter(function (x) { return String(x.date).slice(0, 10) === S.date; })[0];
      if (!h || !h.synced_at || S.date >= S.today || !window.PPPlaces) return "";   // no sync time on record: unknown, not partial
      var end = window.PPPlaces.dayStart(D.add(S.date, 1)), at = h.synced_at ? new Date(h.synced_at).getTime() : null;
      if (at != null && at >= end) return "";
      var when = at ? new Date(at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "an unknown time";
      return ' <span class="tag partial" title="' + esc("Last synced " + when + ", before the day ended; the next Garmin sync fills it in") + '">partial</span>';
    }
    function keyNum(p) {
      var k = p.key_number; if (!k) return "";
      var v = k.unit === "€" ? money(k.value) : esc(k.value);
      return '<span class="kn"><b>' + v + "</b><small>" + esc(k.label) + "</small></span>";
    }
    function pillarCard(p) {
      var open = !!S.open[p.key], tok = esc(p.token), id = "pb-" + p.key;
      var inner = '<i class="ic">' + (ICON[p.key] || ICON.spirit) + '</i><h2>' + esc(p.name) + "</h2>" + keyNum(p);
      var body = "";
      if (p.conversation.length) body += '<div class="blk">' + lab("From our conversations") + p.conversation.map(convCard).join("") + "</div>";
      var dh = dataHtml(p); if (dh) body += '<div class="blk">' + lab("Data") + dh + "</div>";
      if (p.people.length) body += '<p class="chips ppl" aria-label="People">' + p.people.map(function (x) { return personChip(x); }).join("") + "</p>";
      body += '<button type="button" class="btn openp" data-pillar="' + esc(p.key) + '">Open ' + esc(p.name) + " ›</button>";
      return '<section class="pc' + (open ? " open" : "") + '" style="--c:var(--area-' + tok + ");--cs:var(--area-" + tok + "-soft);--ct:var(--area-" + tok + '-text)" aria-label="' + esc(p.name) + '">' +
        '<header class="ph"><button type="button" class="phb wide" data-pillar="' + esc(p.key) + '" aria-label="' + esc(p.name) + (p.key_number ? ", " + esc(p.key_number.unit === "€" && S.hide ? "amount hidden" : p.key_number.value) + " " + esc(p.key_number.label) : "") + '. Open the ' + esc(p.name) + ' page">' + inner + '<span class="go" aria-hidden="true">›</span></button>' +
        '<button type="button" class="phb narrow" data-toggle="' + esc(p.key) + '" aria-expanded="' + open + '" aria-controls="' + id + '">' + inner + '<span class="chev" aria-hidden="true">▾</span></button></header>' +
        '<div class="pb" id="' + id + '">' + body + "</div></section>";
    }
    function dayHtml() {
      var d = D.build(S.date, S.raw), s = d.summary, h = "", m = d.mood;
      var tile = function (k, l, v, sub) { return '<div class="tile" style="--c:var(--area-' + k + ')"><span>' + l + "</span><b>" + v + "</b>" + (sub ? "<small>" + esc(sub) + "</small>" : "") + "</div>"; };
      h += '<div class="strip" role="group" aria-label="The day in numbers" tabindex="0">' +
        tile("health", "Sleep score", dash(s.sleepScore)) + tile("spirit", "Mood", s.mood == null ? "—" : s.mood + "<small>/100</small>", m ? m.basisText : null) + tile("health", "Stress", dash(s.stressAvg)) +
        tile("health", "Workout", s.workout ? "Yes" : "No") + tile("admin", "Tasks done", String(s.tasksDone)) + tile("task", "Spent", money(s.spending)) + "</div>";
      // V2.3: the 24-hour timeline (day/timeline.js), under the stats strip
      if (window.PPDayTimeline) { var nowD = new Date(), nowMin = nowD.getHours() * 60 + nowD.getMinutes(); S.tl = window.PPDayTimeline.model(S.date, S.raw, { today: S.today, nowMin: nowMin }); h += window.PPDayTimeline.html(S.tl, { zoom: S.tlz, hide: S.hide, day0: window.PPPlaces ? window.PPPlaces.dayStart(S.date) : "", money: function (v) { return S.hide ? "€ ••" : moneyRaw(v); } }); }
      // V2.4: the map card, right under the timeline (hidden on a day without location data)
      var pl = S.tl && S.tl.lanes.filter(function (l) { return l.key === "places"; })[0];
      S.pday = pl ? pl.day : null;
      if (S.pday && window.PPDayMap) h += '<section class="dm-card" aria-label="Map of the day"><div class="dm-head"><h2>Where you were</h2><span class="sub">' + S.pday.stays.length + (S.pday.stays.length === 1 ? " stay" : " stays") + ", " + S.pday.trips.length + (S.pday.trips.length === 1 ? " trip" : " trips") + '</span></div><div class="dm-body"><div class="dm-slot"></div>' + window.PPDayMap.listHtml(S.pday, { canLike: !!o.onLikePlace }) + "</div></section>";
      // V2.8: the day's top artists (Spotify), under the map
      var ml = S.tl && S.tl.lanes.filter(function (l) { return l.key === "music"; })[0];
      if (ml && ml.music && ml.music.top.length) h += '<section class="dm-card mu-day" aria-label="Music of the day"><div class="dm-head"><h2>Top artists</h2><span class="sub">' + ml.music.summary.plays + (ml.music.summary.plays === 1 ? " play" : " plays") + " · " + esc(String(ml.music.summary.hours).replace(".", ",")) + ' h of music</span></div><ol>' + ml.music.top.map(function (a) { return "<li>" + esc(a.name) + "<small>" + a.plays + (a.plays === 1 ? " play" : " plays") + "</small></li>"; }).join("") + "</ol></section>";
      if (d.overview || d.summaries) {
        var ov = d.overview || { bullets: [], topics: [], unsorted: [] };
        h += '<section class="ov" aria-label="From our conversations"><h2><i class="ic">' + ICON.chat + "</i>From our conversations<small>saved by Claude, not in your notes</small></h2>" +
          (ov.items.length ? '<ul class="bul">' + ov.items.map(function (b) { return '<li data-entry="bullet" data-eid="' + esc(b.id) + '"><span class="btx">' + esc(b.text) + "</span>" + menuBtn("bullet", b.id, b.text) + "</li>"; }).join("") + "</ul>" : !d.pillars.some(function (p) { return p.conversation.length; }) ? "" : '<p class="sub">No summary points this day; what we talked about is in the cards below.</p>') +
          (ov.topics.length ? '<p class="chips topics">' + ov.topics.map(function (t) { return chip(esc(t)); }).join("") + "</p>" : "") +
          (ov.unsorted.length ? '<div class="blk">' + lab("Not filed under a pillar") + ov.unsorted.map(convCard).join("") + "</div>" : "") +
          archivedHtml() + '<ul class="sums">' + (d.summaries || []).map(function (c) { return '<li><span>Saved from ' + (c.source === "voice" ? "voice" : "chat") + (c.time ? " at " + esc(c.time) : "") + (c.cards ? " · " + c.cards + (c.cards === 1 ? " card" : " cards") : "") + '</span><button type="button" class="arch" data-archive="' + esc(c.id) + '" aria-label="Archive this summary' + (c.time ? " from " + esc(c.time) : "") + '">Archive</button></li>'; }).join("") + "</ul></section>";
      }
      if (d.pillars.length) h += '<div class="pgrid">' + d.pillars.map(pillarCard).join("") + "</div>";
      else if (!d.overview) h += '<section class="card empty"><p>' + (S.date > S.today ? "Nothing is planned for this day yet." : "Nothing was recorded for this day.") + "</p></section>";
      if (d.empty.length && d.empty.length < 6) h += '<p class="nothing">Nothing logged for ' + esc(d.empty.join(", ")) + ".</p>";
      return h;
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
      return '<section class="card ch" style="--c:var(--area-' + key + ')"><h2><i aria-hidden="true"></i>' + esc(D.METRICS[m]) + "</h2>" + (have.length ? '<p class="num"><b>' + fmtV(last) + "</b><span>latest · average " + fmtV(avg) + " · " + have.length + " of " + n + ' days</span></p><svg viewBox="0 0 ' + W + " " + H + '" role="group" aria-label="' + esc(D.METRICS[m]) + ' by day">' + g + "</svg>" : '<p class="none">No data in this period.</p>') + "</section>";
    }
    function trendsHtml() {
      var r = need(), days = D.range(r[0], r[1]).map(function (d) { return D.build(d, S.raw); });
      return '<p class="sub">Each metric by day. Click a point to open that day.</p><div class="grid charts">' + CHARTS.map(function (c) { return chart(c[0], c[1], c[2], c[3], days); }).join("") + "</div>";
    }
    function draw() {
      dp.dataset.theme = S.theme;
      var f = root.activeElement, keep = f && (f.getAttribute("data-toggle") || f.getAttribute("data-go") || f.id);
      dp.innerHTML = '<div class="wrap">' + head() + (S.err ? '<section class="card empty"><p>' + esc(S.err) + '</p><button type="button" class="btn" data-retry="1">Try again</button></section>' : S.loading || !S.raw ? (S.tab === "day" ? skeleton() : '<p class="loading" role="status">Loading…</p>') : S.tab === "trends" ? trendsHtml() : dayHtml()) + "</div>";
      afterDraw();
      if (keep) { var el = dp.querySelector('[data-toggle="' + keep + '"]') || dp.querySelector('[data-go="' + keep + '"]') || (keep === "dpDate" ? dp.querySelector("#dpDate") : null); if (el) el.focus({ preventScroll: true }); }
    }
    function afterDraw() {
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
      pack();
    }
    /* packed cards: each card goes to the shorter column, in pillar order, so no card leaves a gap under it */
    function pack() {
      // the cards stay in pillar order in the page (reading and keyboard order); each spans as many 4 px grid rows as it
      // is tall, so the grid places it straight under the card above it in its column
      var g = dp.querySelector(".pgrid"); if (!g) return;
      var cards = [].slice.call(g.querySelectorAll(".pc")), two = g.clientWidth >= 700;
      cards.forEach(function (c) { c.style.gridRowEnd = ""; });
      if (!two) { g.classList.remove("packed"); return; }
      g.classList.add("packed");
      cards.forEach(function (c) { c.style.gridRowEnd = "span " + Math.ceil((c.getBoundingClientRect().height + 12) / 4); });
    }
    /* one stay or trip marked in the timeline, the list and the map */
    function mark(pk) {
      [].forEach.call(dp.querySelectorAll("[data-pk].hl"), function (e) { e.classList.remove("hl"); });
      if (pk) [].forEach.call(dp.querySelectorAll('[data-pk="' + pk + '"]'), function (e) { e.classList.add("hl"); });
      if (S.map) S.map.h.highlight(pk);
    }
    function pick(pk, fromMap) { S.sel = S.sel === pk && !fromMap ? null : pk; mark(S.sel); if (S.sel && S.map && !fromMap) S.map.h.focus(S.sel); if (fromMap) { var li2 = dp.querySelector('.dm-list [data-pk="' + pk + '"]'); if (li2) li2.scrollIntoView({ block: "nearest" }); } }
    if (window.ResizeObserver) new ResizeObserver(function () { if (S.raw && !S.loading) { var g = dp.querySelector(".pgrid"); if (g && (g.clientWidth >= 700) !== g.classList.contains("packed")) draw(); } }).observe(dp);
    function go(date, tab) { S.menu = null; S.sel = null; if (date) { S.date = date; S.open = {}; } if (tab) S.tab = tab; if (o.onChange) o.onChange(S.date, S.tab); return load(); }
    dp.addEventListener("click", function (e) {
      var t = e.target.closest && e.target.closest("[data-go],[data-tab],[data-span],[data-date],[data-retry],[data-archive],[data-back],[data-toggle],[data-pillar],[data-person],[data-notes],[data-hide],[data-tlzoom],[data-tlplace],[data-tlnote],[data-tlworkout],[data-tltask],[data-tlevent],[data-tlov],[data-menu],[data-entryact],[data-showarch],[data-hidearch],[data-restore],[data-pk],[data-like]"); if (!t || t.disabled) return; var d = t.dataset;
      if (d.hide != null) { S.hide = !S.hide; try { localStorage.setItem("pp_hide_amounts", S.hide ? "1" : "0"); } catch (x) { /* this browser only */ } draw(); var hb = dp.querySelector("[data-hide]"); if (hb) hb.focus({ preventScroll: true }); return; }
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
      if (d.tlworkout) { if (o.onOpenWorkout) o.onOpenWorkout(d.tlworkout); else if (o.onOpenPillar) o.onOpenPillar("health"); return; }
      if (d.tltask) { if (o.onOpenTask) o.onOpenTask(d.tltask); return; }
      if (d.tlevent) { if (o.onOpenEvent) o.onOpenEvent(d.tlevent); return; }
      if (d.tlov) { var ovs = dp.querySelector(".ov"); if (ovs) { ovs.scrollIntoView({ behavior: "smooth", block: "start" }); var h2 = ovs.querySelector("h2"); if (h2) { h2.tabIndex = -1; h2.focus({ preventScroll: true }); } } return; }
      if (d.back != null && S.back) { if (o.onBack) o.onBack(S.back); return; }   // back to where the day was opened from
      if (d.go) go(d.go === "today" ? S.today : D.add(S.date, +d.go));
      else if (d.tab) go(null, d.tab);
      else if (d.span) { S.span = +d.span; load(); }
      else if (d.toggle) { S.open[d.toggle] = !S.open[d.toggle]; draw(); }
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
      if (e.key === "Escape" && S.menu) { var back = S.menu.kind + "|" + S.menu.id; S.menu = null; draw(); var b2 = dp.querySelector('[data-menu="' + back + '"]'); if (b2) b2.focus({ preventScroll: true }); return; }
      if (S.tab === "day" && !e.altKey && !e.ctrlKey && !e.metaKey && !(e.target.matches && e.target.matches("input,textarea,select"))) { if (e.key === "ArrowLeft" && e.shiftKey) { e.preventDefault(); go(D.add(S.date, -1)); } else if (e.key === "ArrowRight" && e.shiftKey) { e.preventDefault(); go(D.add(S.date, 1)); } }
    });
    load();
    return {
      show: function (date, tab, back) { var hadBack = !!S.back; S.back = back || null; if (hadBack !== !!S.back && S.raw) draw(); if ((date && date !== S.date) || (tab && tab !== S.tab)) { if (date) { S.date = date; S.open = {}; } if (tab) S.tab = tab; } return load(); },
      update: function (d) { if (d.theme) S.theme = d.theme; if (d.today) S.today = d.today; var h = readHide(); if (h !== S.hide) { S.hide = h; if (S.raw && !d.refresh) draw(); } if (d.refresh && (d.force || Date.now() - S.loadedAt > 30000)) { S.rawKey = ""; S.cache = {}; } return load(); },
      state: function () { return { date: S.date, tab: S.tab, span: S.span }; }
    };
  };
})();
