/* PPMusicView (Planner V2.8): Spirit › Music. Drawn inside the Spirit page's shadow root (its .music-host), on the
   shared look. Numbers come from the database function music_stats (one call per period) and PPMusic
   (supabase/functions/_shared/music.js), the same code as the connector's get_music.
   Shows: top artists and tracks (week, month, year, all time) with plays and hours; genres over time; when you listen
   (hours, weekdays); new discoveries; on this day; concerts and festivals linked to artists; one artist's history;
   and, on request, what played on the best and the hardest days of the Spirit curve (said gently, no cause claimed).
   Writes: music_plays and music_artists from the "Upload Spotify history" button (read in this browser, the raw file
   is never stored; only plays the planner does not have yet are added). */
(function () {
  "use strict";
  var V = window.PPMusicView = {};
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var num = function (n) { return (n == null ? 0 : n).toLocaleString("en-GB"); };
  var fmt = function (d, o) { return new Date(String(d).slice(0, 10) + "T12:00:00").toLocaleDateString("en-GB", o || { day: "numeric", month: "short", year: "numeric" }); };
  var PERIODS = [["week", "This week"], ["month", "This month"], ["year", "This year"], ["all", "All time"]];
  // genre colours: a fixed order of hues (never cycled; a seventh genre folds into "other")
  var GENRE_COLORS = ["var(--mu-1)", "var(--mu-2)", "var(--mu-3)", "var(--mu-4)", "var(--mu-5)", "var(--mu-6)"];
  var S = V.state = { period: "month", stats: {}, status: null, day: null, dayData: null, artist: null, artistData: null, moods: null, busy: false };

  function css() {
    return "<style>" +
      ".mu{display:grid;gap:18px}.mu .row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}" +
      ".mu{--mu-1:#7A4CC2;--mu-2:#2F7FA8;--mu-3:#B8562E;--mu-4:#3E8E5A;--mu-5:#A8327A;--mu-6:#8A7A2A;--mu-o:#9A9AA6}" +
      "[data-theme=dark] .mu{--mu-1:#B79AF2;--mu-2:#6FB6DB;--mu-3:#E58A60;--mu-4:#79C493;--mu-5:#E277B8;--mu-6:#D2C068;--mu-o:#6E6E7A}" +
      ".mu .card{padding:16px 18px}.mu h3{margin:0 0 10px;font-size:15px}.mu .soft{opacity:.72}.mu .note{font-size:13px;opacity:.75;margin:6px 0 0}" +
      ".mu .warn{border-left:3px solid var(--pp-warn,#C77700);padding:8px 12px;border-radius:6px;background:rgba(199,119,0,.08)}" +
      ".mu .sum{display:flex;gap:22px;flex-wrap:wrap}.mu .sum b{font-size:22px;display:block;font-variant-numeric:tabular-nums}" +
      ".mu .two{display:grid;grid-template-columns:1fr 1fr;gap:18px}@media (max-width:760px){.mu .two{grid-template-columns:1fr}}" +
      ".mu ol.top{list-style:none;margin:0;padding:0;display:grid;gap:6px}.mu ol.top li{display:grid;grid-template-columns:22px 1fr auto;gap:8px;align-items:center}" +
      ".mu ol.top .bar{height:4px;border-radius:2px;background:var(--mu-1);margin-top:3px}.mu ol.top .n{font-variant-numeric:tabular-nums;font-size:13px;opacity:.8;text-align:right}" +
      ".mu ol.top button{all:unset;cursor:pointer;display:block}.mu ol.top button:hover .nm,.mu ol.top button:focus-visible .nm{text-decoration:underline}.mu ol.top button:focus-visible{outline:2px solid var(--mu-1);outline-offset:2px;border-radius:4px}" +
      ".mu .nm{font-weight:500}.mu .by{font-size:12px;opacity:.7}.mu .rk{font-size:12px;opacity:.55;font-variant-numeric:tabular-nums}" +
      ".mu .bars{display:grid;align-items:end;gap:2px;height:90px}.mu .bars i{display:block;background:var(--mu-2);border-radius:2px 2px 0 0;min-height:1px}" +
      ".mu .bars.h{grid-template-columns:repeat(24,1fr)}.mu .bars.w{grid-template-columns:repeat(7,1fr);height:70px}.mu .ax{display:grid;font-size:11px;opacity:.6;margin-top:3px}.mu .ax.h{grid-template-columns:repeat(24,1fr)}.mu .ax.w{grid-template-columns:repeat(7,1fr);text-align:center}" +
      ".mu .gchart{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:3px;align-items:end;height:130px}.mu .gcol{display:flex;flex-direction:column-reverse;gap:2px;height:100%}.mu .gcol i{display:block;border-radius:1px}" +
      ".mu .lg{display:flex;flex-wrap:wrap;gap:10px;font-size:12px;margin-top:8px}.mu .lg span{display:inline-flex;align-items:center;gap:5px}.mu .lg i{width:10px;height:10px;border-radius:2px;display:inline-block}" +
      ".mu ul.plain{list-style:none;margin:0;padding:0;display:grid;gap:4px}.mu ul.plain li{display:flex;gap:10px;align-items:baseline}.mu ul.plain .t{font-variant-numeric:tabular-nums;font-size:12px;opacity:.65;min-width:42px}" +
      ".mu .spark{display:flex;gap:1px;align-items:end;height:40px}.mu .spark i{flex:1;background:var(--mu-1);border-radius:1px 1px 0 0;min-height:1px}" +
      ".mu .gentle{font-size:13px;opacity:.8}.mu input[type=date]{font:inherit;padding:4px 6px;border-radius:6px;border:1px solid var(--pp-line,#ccc);background:transparent;color:inherit}" +
      "</style>";
  }

  function rpc(sb, period, today) {
    var M = window.PPMusic, p = M.period(period, today);
    var args = period === "all" ? { p_limit: 10 } : { p_from: p.from, p_to: p.to, p_limit: 10 };
    return sb.rpc("music_stats", args).then(function (r) { if (r.error) throw r.error; return r.data; });
  }
  function load(ctx, force) {
    var sb = ctx.sb, want = [S.period, "all"].filter(function (x, i, a) { return a.indexOf(x) === i; });
    var jobs = want.filter(function (k) { return force || !S.stats[k]; }).map(function (k) { return rpc(sb, k, ctx.today).then(function (d) { S.stats[k] = d; }); });
    jobs.push(sb.from("sync_status").select("*").eq("service", "spotify").maybeSingle().then(function (r) { S.status = r.data || null; }, function () { S.status = null; }));
    // V2.9.1: does Spotify give genres at all? (In development mode it answers artists without them.)
    if (force || !S.genres) jobs.push(sb.from("music_artists").select("genres").not("fetched_at", "is", null).limit(200).then(function (r) {
      var rows = (r && r.data) || []; S.genres = { looked: rows.length, with: rows.filter(function (a) { return a.genres && a.genres.length; }).length };
    }, function () { S.genres = null; }));
    return Promise.all(jobs);
  }

  function statusBlock(ctx) {
    var st = S.status, all = S.stats.all, plays = all && all.summary ? all.summary.plays : 0;
    var connected = st && st.meta && st.meta.connected_at;
    var failing = st && st.fail_streak > 0 && st.reason && (!st.last_ok_at || st.last_failed_at > st.last_ok_at);
    var last = st && st.last_ok_at ? new Date(st.last_ok_at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : null;
    var line = connected ? "Spotify connected" + (last ? " · last sync " + last : "") : "Spotify is not connected yet";
    var range = all && all.summary && all.summary.first ? " · " + num(plays) + " plays from " + fmt(all.summary.first) + " to " + fmt(all.summary.last) : "";
    return '<section class="card" aria-label="Music sync"><div class="row" style="justify-content:space-between"><p style="margin:0">' + esc(line + range) + '</p><div class="row">' +
      (connected ? '<button type="button" class="pp-btn br sm quiet" data-mu="sync">Sync now</button>' : '<button type="button" class="pp-btn br sm" data-mu="connect">Connect Spotify</button>') +
      '<button type="button" class="pp-btn br sm quiet" data-mu="upload">Upload Spotify history</button></div></div>' +
      (failing ? '<p class="warn" role="status">' + esc(st.reason) + "</p>" : "") +
      (!connected && !plays ? '<p class="note">Connect once (Settings › Music has the steps); plays then arrive every two hours. Your full past arrives with the extended streaming history from Spotify\'s privacy settings: upload its zip here.</p>' : "") +
      "</section>";
  }
  function topList(items, kind) {
    if (!items || !items.length) return '<p class="soft">Nothing played in this period.</p>';
    var max = items[0].plays || 1;
    return '<ol class="top">' + items.map(function (x, i) {
      var inner = '<span class="nm">' + esc(x.name) + "</span>" + (kind === "track" && x.artist ? ' <span class="by">' + esc(x.artist) + "</span>" : "") + '<span class="bar" style="width:' + Math.max(4, Math.round(x.plays / max * 100)) + '%"></span>';
      return '<li><span class="rk">' + (i + 1) + "</span>" + (kind === "artist" ? '<button type="button" data-artist="' + esc(x.name) + '">' + inner + "</button>" : "<span>" + inner + "</span>") + '<span class="n">' + num(x.plays) + " · " + x.hours + " h</span></li>";
    }).join("") + "</ol>";
  }
  function genresChart(all) {
    var g = (all && all.genres) || []; if (!g.length) return '<p class="soft">Genres appear once artists have been looked up on Spotify (a few each sync).</p>';
    var months = {}, tot = {};
    g.forEach(function (r) { (months[r.month] || (months[r.month] = {}))[r.genre] = r.plays; if (r.genre !== "unknown") tot[r.genre] = (tot[r.genre] || 0) + r.plays; });
    var ml = Object.keys(months).sort().slice(-24), top = Object.keys(tot).sort(function (a, b) { return tot[b] - tot[a]; }).slice(0, 6);
    if (!top.length) return '<p class="soft">Genres appear once artists have been looked up on Spotify (a few each sync).</p>';
    var maxT = Math.max.apply(null, ml.map(function (m) { return Object.keys(months[m]).reduce(function (s, k) { return s + months[m][k]; }, 0); })) || 1;
    var cols = ml.map(function (m) {
      var segs = top.map(function (gname, i) { var v = months[m][gname] || 0; return v ? '<i style="height:' + (v / maxT * 100).toFixed(2) + "%;background:" + GENRE_COLORS[i] + '" title="' + esc(gname + ", " + m + ": " + v + " plays") + '"></i>' : ""; }).join("");
      var other = Object.keys(months[m]).filter(function (k) { return top.indexOf(k) < 0; }).reduce(function (s, k) { return s + months[m][k]; }, 0);
      return '<div class="gcol" role="img" aria-label="' + esc(m + ": " + top.map(function (x) { return x + " " + (months[m][x] || 0); }).join(", ") + ", other " + other) + '">' + segs + (other ? '<i style="height:' + (other / maxT * 100).toFixed(2) + '%;background:var(--mu-o)" title="' + esc("other or unknown, " + m + ": " + other) + '"></i>' : "") + "</div>";
    }).join("");
    return '<div class="gchart">' + cols + '</div><div class="ax" style="display:flex;justify-content:space-between"><span>' + esc(ml[0]) + "</span><span>" + esc(ml[ml.length - 1]) + '</span></div><div class="lg">' +
      top.map(function (x, i) { return '<span><i style="background:' + GENRE_COLORS[i] + '"></i>' + esc(x) + "</span>"; }).join("") + '<span><i style="background:var(--mu-o)"></i>other or unknown</span></div>';
  }
  function whenBlock(st) {
    if (!st || !st.summary || !st.summary.plays) return '<p class="soft">Nothing played in this period.</p>';
    var h = st.hours || [], w = st.weekdays || [], mh = Math.max.apply(null, h) || 1, mw = Math.max.apply(null, w) || 1;
    var busiest = h.indexOf(Math.max.apply(null, h));
    return '<div class="bars h" role="img" aria-label="Plays by hour of the day; most around ' + busiest + ':00">' + h.map(function (v, i) { return '<i style="height:' + (v / mh * 100).toFixed(1) + '%" title="' + i + ":00 · " + v + ' plays"></i>'; }).join("") + "</div>" +
      '<div class="ax h"><span>0</span><span></span><span></span><span></span><span></span><span></span><span>6</span><span></span><span></span><span></span><span></span><span></span><span>12</span><span></span><span></span><span></span><span></span><span></span><span>18</span><span></span><span></span><span></span><span></span><span>23</span></div>' +
      '<div class="bars w" style="margin-top:14px" role="img" aria-label="Plays by weekday">' + w.map(function (v, i) { return '<i style="height:' + (v / mw * 100).toFixed(1) + '%" title="' + window.PPMusic.WEEKDAYS[i] + " · " + v + ' plays"></i>'; }).join("") + "</div>" +
      '<div class="ax w">' + window.PPMusic.WEEKDAYS.map(function (d) { return "<span>" + d + "</span>"; }).join("") + "</div>";
  }
  function discBlock(st) {
    var d = (st && st.discoveries) || [];
    if (!d.length) return '<p class="soft">No artist heard for the first time in this period.</p>';
    return '<ul class="plain">' + d.map(function (x) { return '<li><span class="t">' + esc(fmt(x.first_at, { day: "numeric", month: "short" })) + '</span><button type="button" class="pp-link" data-artist="' + esc(x.name) + '">' + esc(x.name) + '</button><span class="soft">' + num(x.plays) + (x.plays === 1 ? " play" : " plays") + "</span></li>"; }).join("") + "</ul>";
  }
  function dayBlock(ctx) {
    var d = S.day || ctx.today, dd = S.dayData;
    var body = !dd ? '<p class="soft">Reading…</p>' : !dd.plays.length ? '<p class="soft">No music logged on ' + esc(fmt(d, { weekday: "long", day: "numeric", month: "long" })) + ".</p>" :
      '<p class="note">' + num(dd.summary.plays) + " tracks · " + dd.summary.hours + " h · mostly " + esc(dd.top.slice(0, 3).map(function (a) { return a.name; }).join(", ")) + '</p><ul class="plain" style="max-height:260px;overflow:auto;margin-top:8px">' +
      dd.plays.map(function (p) { return '<li><span class="t">' + new Date(p.start).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" }) + "</span><span>" + esc(p.track) + ' <span class="by">' + esc(p.artist) + "</span></span></li>"; }).join("") + "</ul>";
    return '<div class="row"><label class="pp-label" for="muDay">Day</label><input type="date" id="muDay" value="' + esc(d) + '" max="' + esc(ctx.today) + '"></div>' + body;
  }
  function concertsBlock(ctx) {
    var all = S.stats.all, names = ((all && all.artists) || []).map(function (a) { return a.name; });
    var ex = (ctx.experiences || []).filter(function (e) { return (e.type === "concert" || e.type === "event") && !e.archived_at; }).sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    if (!ex.length) return '<p class="soft">No concerts or festivals logged yet (Spirit › Experiences).</p>';
    return '<ul class="plain">' + ex.slice(0, 12).map(function (e) {
      var arts = window.PPMusic.experienceArtists(e, (S.artistNames || names));
      return "<li><span class=\"t\">" + esc(fmt(e.date, { day: "numeric", month: "short", year: "2-digit" })) + "</span><span>" + esc(e.title) + (arts.length ? " · " + arts.map(function (a) { return '<button type="button" class="pp-link" data-artist="' + esc(a) + '">' + esc(a) + "</button>"; }).join(", ") : ' <span class="soft">· no artist linked yet (tell Claude which artists played)</span>') + "</span></li>";
    }).join("") + "</ul>";
  }
  function artistBlock() {
    var a = S.artistData; if (!S.artist) return "";
    if (!a) return '<section class="card"><h3>' + esc(S.artist) + '</h3><p class="soft">Reading…</p></section>';
    var mx = Math.max.apply(null, a.months.map(function (m) { return m.plays; }).concat([1]));
    return '<section class="card" aria-label="' + esc(a.name) + '"><div class="row" style="justify-content:space-between"><h3 style="margin:0">' + esc(a.name) + '</h3><button type="button" class="pp-btn br sm quiet" data-mu="close-artist">Close</button></div>' +
      (a.plays ? '<p class="note">' + num(a.plays) + " plays · " + a.hours + " h · first " + esc(fmt(a.first)) + " · last " + esc(fmt(a.last)) + "</p>" +
        '<div class="spark" role="img" aria-label="Plays per month">' + a.months.map(function (m) { return '<i style="height:' + (m.plays / mx * 100).toFixed(1) + '%" title="' + esc(m.month + ": " + m.plays) + '"></i>'; }).join("") + "</div>" +
        '<div class="two" style="margin-top:12px"><div><h3>Top tracks</h3>' + topList(a.tracks, "track") + "</div><div><h3>Concerts</h3>" +
        (a.concerts.length ? '<ul class="plain">' + a.concerts.map(function (c) { return '<li><span class="t">' + esc(fmt(c.date, { day: "numeric", month: "short", year: "2-digit" })) + "</span><span>" + esc(c.title) + ' <span class="soft">· ' + c.playsBefore + " plays in the 30 days before, " + c.playsAfter + " after</span></span></li>"; }).join("") + "</ul>" : '<p class="soft">No concert of theirs logged.</p>') + "</div></div>"
        : '<p class="soft">No plays of ' + esc(a.name) + " yet.</p>") + "</section>";
  }
  function moodBlock() {
    if (!S.moods) return '<p class="gentle">What was playing on the days the Spirit curve was highest and lowest. It shows what played, not why a day felt the way it did.</p><button type="button" class="pp-btn br sm quiet" data-mu="moods">Show</button>';
    if (S.moods === "none") return '<p class="soft">Not enough days with both music and a curve yet.</p>';
    var side = function (t, x) { return "<div><h3>" + t + ' <small class="soft">' + x.days + " days</small></h3>" + (x.artists.length ? '<ul class="plain">' + x.artists.map(function (a) { return "<li>" + esc(a.name) + ' <span class="soft">' + a.plays + "</span></li>"; }).join("") + "</ul>" : '<p class="soft">—</p>') + "</div>"; };
    return '<p class="gentle">What was playing on the days the Spirit curve was highest and lowest (the last year). It shows what played, not why.</p><div class="two">' + side("Brightest days", S.moods.best) + side("Hardest days", S.moods.hardest) + "</div>";
  }

  function draw(host, ctx) {
    var st = S.stats[S.period], P = window.PPMusic.period(S.period, ctx.today);
    host.innerHTML = css() + '<div class="mu">' + statusBlock(ctx) +
      '<div class="pp-tabs" role="group" aria-label="Period">' + PERIODS.map(function (p) { return '<button type="button" class="pp-chip" data-period="' + p[0] + '" aria-pressed="' + (S.period === p[0]) + '">' + p[1] + "</button>"; }).join("") + "</div>" +
      '<section class="card"><div class="sum"><div><b>' + num(st && st.summary ? st.summary.plays : 0) + '</b><span class="soft">plays</span></div><div><b>' + (st && st.summary ? st.summary.hours : 0) + '</b><span class="soft">hours</span></div><div><b>' + num(st && st.summary ? st.summary.days : 0) + '</b><span class="soft">days with music</span></div></div><p class="note">' + esc(P.label) + (st && st.genre_top && st.genre_top.length ? " · mostly " + esc(st.genre_top.slice(0, 3).map(function (g) { return g.name; }).join(", ")) : "") + "</p></section>" +
      artistBlock() +
      '<div class="two"><section class="card"><h3>Top artists</h3>' + topList(st && st.artists, "artist") + '</section><section class="card"><h3>Top tracks</h3>' + topList(st && st.tracks, "track") + "</section></div>" +
      // V2.9.1: Spotify gives this app no genres (every artist comes back without them): the card is hidden, with the reason
      (S.genres && S.genres.looked >= 5 && !S.genres.with ? '<p class="soft mu-nogenre">Genres are hidden: Spotify no longer gives genres to this app (it answers every artist without them).</p>'
        : '<section class="card"><h3>Genres over time</h3>' + genresChart(S.stats.all) + "</section>") +
      '<div class="two"><section class="card"><h3>When you listen</h3>' + whenBlock(st) + '</section><section class="card"><h3>New discoveries</h3>' + discBlock(st) + "</section></div>" +
      '<div class="two"><section class="card"><h3>On this day</h3>' + dayBlock(ctx) + '</section><section class="card"><h3>Concerts and festivals</h3>' + concertsBlock(ctx) + "</section></div>" +
      '<section class="card"><h3>Best and hardest days</h3>' + moodBlock() + "</section></div>";
  }

  function loadDay(ctx, host) {
    var d = S.day || ctx.today, M = window.PPMusic;
    var from = new Date(new Date(d + "T00:00:00Z").getTime() - 3 * 3600000).toISOString(), to = new Date(new Date(d + "T23:59:59Z").getTime() + 3 * 3600000).toISOString();
    S.dayData = null;
    return ctx.sb.from("music_plays").select("played_at,track_key,track_name,artist_names,album_name,duration_ms,ms_played,archived_at").is("archived_at", null).gte("played_at", from).lte("played_at", to).order("played_at").limit(2000)
      .then(function (r) { S.dayData = M.dayPlays(r.data || [], d); draw(host, ctx); });
  }
  function loadArtist(ctx, host, name) {
    S.artist = name; S.artistData = null; draw(host, ctx);
    var all = [], from = 0;
    var page = function () {
      return ctx.sb.from("music_plays").select("played_at,track_key,track_name,artist_names,duration_ms,ms_played,archived_at").is("archived_at", null).contains("artist_names", [name]).order("played_at").range(from, from + 999).then(function (r) {
        all = all.concat(r.data || []); if (r.data && r.data.length === 1000 && all.length < 50000) { from += 1000; return page(); }
      });
    };
    page().then(function () { if (S.artist !== name) return; S.artistData = window.PPMusic.artist(all, name, ctx.experiences); draw(host, ctx); var c = host.querySelector('[aria-label="' + CSS.escape(S.artistData.name) + '"]'); if (c) c.scrollIntoView({ block: "nearest" }); });
  }
  function loadMoods(ctx, host) {
    var M = window.PPMusic, cv = (ctx.curve || []).filter(function (c) { return c.w > 0; });
    var byDay = {}; cv.forEach(function (c) { byDay[c.date] = c.value; });
    var days = Object.keys(byDay).sort(function (a, b) { return byDay[b] - byDay[a]; });
    if (days.length < 12) { S.moods = "none"; draw(host, ctx); return; }
    var pick = days.slice(0, 15).concat(days.slice(-15)), want = {}; pick.forEach(function (d) { want[d] = byDay[d]; });
    var plays = [];
    Promise.all(pick.map(function (d) {
      var from = new Date(new Date(d + "T00:00:00Z").getTime() - 2 * 3600000).toISOString(), to = new Date(new Date(d + "T23:59:59Z").getTime() + 2 * 3600000).toISOString();
      return ctx.sb.from("music_plays").select("played_at,artist_names,ms_played,duration_ms,track_key,track_name,archived_at").is("archived_at", null).gte("played_at", from).lte("played_at", to).limit(1000).then(function (r) { plays = plays.concat(r.data || []); });
    })).then(function () { S.moods = M.moodDays(plays, want, 10) || "none"; draw(host, ctx); });
  }

  // "Upload Spotify history": the extended streaming history (a zip of JSON files) or the short account data
  V.upload = async function (files, ctx, say) {
    var M = window.PPMusic, Z = window.PPZip, sb = ctx.sb;
    say("Reading the files…");
    var texts = await Z.readAll(files, /\.json$/i), lists = [];
    texts.forEach(function (f) { try { var j = JSON.parse(f.text); if (Array.isArray(j)) lists.push(j); } catch (e) { /* not a history file */ } });
    texts = null;
    var parsed = M.historyRows(lists); lists = null;
    var rows = parsed.rows;
    if (!rows.length) throw new Error("No music plays found. Upload the zip from Spotify (Privacy settings › Download your data › Extended streaming history), or its Streaming_History_Audio JSON files.");
    say("Checking what the planner already has…");
    var first = rows[0].played_at, last = rows[rows.length - 1].played_at, have = [], from = 0;
    var a0 = new Date(new Date(first).getTime() - 3600000).toISOString(), a1 = new Date(new Date(last).getTime() + 3600000).toISOString();
    for (;;) {
      var r = await sb.from("music_plays").select("played_at,track_key").gte("played_at", a0).lte("played_at", a1).order("played_at").range(from, from + 999);
      if (r.error) throw new Error(r.error.message);
      have = have.concat(r.data || []); if (!r.data || r.data.length < 1000) break; from += 1000;
      if (from % 20000 === 0) say("Checking what the planner already has… " + num(from));
    }
    var nw = M.onlyNew(rows, have), fresh = nw.fresh;
    var uid = ctx.userId;
    for (var i = 0; i < fresh.length; i += 1000) {
      var chunk = fresh.slice(i, i + 1000).map(function (x) { return Object.assign({ user_id: uid }, x); });
      var up = await sb.from("music_plays").upsert(chunk, { onConflict: "user_id,played_at,track_key", ignoreDuplicates: true });
      if (up.error) throw new Error("Saving plays failed: " + up.error.message);
      say("Saving " + num(Math.min(i + 1000, fresh.length)) + " of " + num(fresh.length) + "…");
    }
    // artists heard in the upload: new rows get looked up on Spotify, a few each sync
    var first_at = {}; fresh.forEach(function (x) { var n = x.artist_names[0], k = M.artistKey(n); if (!first_at[k] || x.played_at < first_at[k].at) first_at[k] = { at: x.played_at, name: n }; });
    var keys = Object.keys(first_at), newArtists = 0;
    for (var j = 0; j < keys.length; j += 500) {
      var part = keys.slice(j, j + 500);
      var ex = await sb.from("music_artists").select("artist_key,first_played_at").in("artist_key", part);
      var exm = {}; (ex.data || []).forEach(function (a) { exm[a.artist_key] = a; });
      var add = part.filter(function (k) { return !exm[k]; }).map(function (k) { return { user_id: uid, artist_key: k, name: first_at[k].name, first_played_at: first_at[k].at }; });
      newArtists += add.length;
      if (add.length) { var ia = await sb.from("music_artists").upsert(add, { onConflict: "user_id,artist_key", ignoreDuplicates: true }); if (ia.error) throw new Error("Saving artists failed: " + ia.error.message); }
      var earlier = part.filter(function (k) { return exm[k] && (!exm[k].first_played_at || first_at[k].at < exm[k].first_played_at); });
      for (var e = 0; e < earlier.length; e++) await sb.from("music_artists").update({ first_played_at: first_at[earlier[e]].at }).eq("artist_key", earlier[e]);
    }
    var range = fresh.length ? " (" + fmt(fresh[0].played_at) + " – " + fmt(fresh[fresh.length - 1].played_at) + ")" : "";
    var summary = (fresh.length ? "Added " + num(fresh.length) + " plays" + range + ", " + num(newArtists) + (newArtists === 1 ? " new artist" : " new artists") : "No new plays") +
      "; skipped " + num(nw.duplicates) + " already there" + (parsed.notMusic ? " and " + num(parsed.notMusic) + " podcast or other entries" : "") + ".";
    try {
      var cur = await sb.from("sync_status").select("meta").eq("service", "spotify").maybeSingle();
      var meta = Object.assign({}, (cur.data && cur.data.meta) || {}, { history_upload: { at: new Date().toISOString(), added: fresh.length, from: fresh.length ? fresh[0].played_at.slice(0, 10) : null, to: fresh.length ? fresh[fresh.length - 1].played_at.slice(0, 10) : null } });
      await sb.from("sync_status").upsert({ user_id: uid, service: "spotify", meta: meta, updated_at: new Date().toISOString() }, { onConflict: "user_id,service" });
    } catch (x) { /* the plays are saved */ }
    return { summary: summary, added: fresh.length, duplicates: nw.duplicates };
  };

  V.mount = function (host, ctx) {
    V.ctx = ctx;
    var shown = function () { draw(host, ctx); };
    if (ctx.sample) { host.innerHTML = '<p class="none">Music has no sample data.</p>'; return; }
    if (S.stats[S.period]) shown();
    load(ctx).then(function () { shown(); if (!S.dayData) loadDay(ctx, host); }, function (e) { host.innerHTML = '<p class="none">Music could not be read' + (e && /music_stats/.test(String(e.message || "")) ? " (has the V2.8 migration been run?)" : "") + ".</p>"; });
    if (host._muWired) return;
    host._muWired = true;
    host.addEventListener("click", function (ev) {
      var b = ev.target.closest && ev.target.closest("button"); if (!b) return;
      var c = V.ctx;
      if (b.dataset.period) { S.period = b.dataset.period; draw(host, c); load(c).then(function () { draw(host, c); }); return; }
      if (b.dataset.artist) { loadArtist(c, host, b.dataset.artist); return; }
      var a = b.dataset.mu;
      if (a === "close-artist") { S.artist = null; S.artistData = null; draw(host, c); return; }
      if (a === "moods") { loadMoods(c, host); return; }
      if (a === "upload" || a === "sync" || a === "connect") {
        if (c.onMusicAct) c.onMusicAct(a, function () { S.stats = {}; load(c, true).then(function () { draw(host, c); }); });
      }
    });
    host.addEventListener("change", function (ev) { if (ev.target && ev.target.id === "muDay" && ev.target.value) { S.day = ev.target.value; loadDay(V.ctx, host); } });
  };
})();
