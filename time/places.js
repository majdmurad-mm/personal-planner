/* PPPlacesView: Time and Place › Places, the map page (V2.4 view, V2.5 map page, V2.5 add-on: range, navigation, size).
   - one range drives everything on the page: the map, the place list, the time table and the trips. It is a step (All,
     year, month, week, day) and a position on the time slider; [ This year ] etc. are the step at today. It is kept in
     the URL hash (#time/places?range=year&at=2026-07-01, dates only) so a reload keeps it.
   - the map is made once and kept: zooming, panning, layer switches and new data never reset the range or the view.
     Changing the range re-fits the map once with a short ease; after that the viewer's own zoom and pan stay.
   - the wheel and trackpad zoom the map while the pointer is over it (smooth, fractional steps); drag to pan, double-click
     to zoom in, Shift-drag to zoom to a box, + − and the arrow keys when the map has focus, pinch on touch, [ Fit ],
     [ ⤢ Full screen ] (Esc leaves).
   - layers: Been (a dot per saved or frequent place, sized by visits, coloured by category), Heat (where the time went),
     Trips (a marker per trip city, clustering when zoomed out), Lived (the place chapters), Liked ★ and Want to go ☆.
   - clicking a place (map or list) flies to it, highlights it in the list and lists when I was there, with links to
     those Day pages and to that moment on the Life timeline.
   Data comes from the page (raw.location, the place chapters); the module only draws. Tiles: the keyless Esri canvas.
   No coordinates are logged or put in a URL. */
(function () {
  var V = window.PPPlacesView = {};
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var CATS = [["", "All categories"], ["home", "Home"], ["work", "Work"], ["sport", "Sport"], ["friends", "Friends"], ["shopping", "Shopping"], ["cafe", "Café"], ["restaurant", "Restaurant"], ["bar", "Bar"], ["club", "Club"], ["cinema", "Cinema"], ["park", "Park"], ["shop", "Shop"], ["viewpoint", "Viewpoint"], ["other", "Other"]];
  var CAT = {}; CATS.forEach(function (c) { CAT[c[0]] = c[1]; });
  /* category colours for the Been dots (text never wears them; the list shows the category as a word) */
  var CCOL = { home: "#2F6FB0", work: "#B5762B", sport: "#2E8B57", friends: "#8A4FBF", shopping: "#C0397A", shop: "#C0397A", cafe: "#8B5A2B", restaurant: "#C2410C", bar: "#B83280", club: "#6D28D9", cinema: "#4C51BF", park: "#3F8F3F", viewpoint: "#0E7C86", other: "#5F6B7A", "": "#5F6B7A" };
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var hrs = function (h) { return h < 1 ? Math.round(h * 60) + " min" : String(Math.round(h * 10) / 10).replace(".", ",") + " h"; };
  var dm = function (d) { return new Date(d + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }); };
  var add = function (d, n) { var x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  var monday = function (d) { var x = new Date(d + "T12:00:00Z"); return add(d, -((x.getUTCDay() + 6) % 7)); };
  var STEPS = ["all", "year", "month", "week", "day"];
  var DAYRX = /^\d{4}-\d{2}-\d{2}$/;

  V.mount = function (el, o) {
    var P = window.PPPlaces, L = window.L, loc = o.location || {}, today = o.today;
    var dataStart = (function () { var v = (loc.visits || [])[0]; return v ? P.date(v.start_time) : today; })();
    var S = { step: "month", at: today, layers: { been: true, heat: true, trips: true, lived: true, liked: true, want: true }, sort: "visits", cat: "", by: null, map: null, pick: null, coords: {}, fitKey: null, hi: null };
    /* the range from the URL hash, then a focus from [ Open on map ] (it wins) */
    (function () {
      var m = /[?&]range=(all|year|month|week|day)\b/.exec(location.hash), a = /[?&]at=(\d{4}-\d{2}-\d{2})\b/.exec(location.hash);
      if (m) S.step = m[1]; if (a && a[1] <= today) S.at = a[1];
      var f = o.focus; if (!f) return;
      var days = f.from && f.to ? Math.round((Date.parse(f.to) - Date.parse(f.from)) / 864e5) + 1 : 1;
      S.step = f.kind === "residence" ? "all" : days <= 1 ? "day" : days <= 7 ? "week" : days <= 31 ? "month" : days <= 366 ? "year" : "all"; S.at = f.from && f.from <= today ? f.from : today;
    })();
    function range() {
      var a = S.at;
      if (S.step === "all") return ["1900-01-01", today];
      if (S.step === "year") return [a.slice(0, 4) + "-01-01", a.slice(0, 4) + "-12-31"];
      if (S.step === "month") { var y = +a.slice(0, 4), m = +a.slice(5, 7); return [a.slice(0, 8) + "01", new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)]; }
      if (S.step === "week") { var mo = monday(a); return [mo, add(mo, 6)]; }
      return [a, a];
    }
    var rangeKey = function () { var r = range(); return S.step + "|" + r[0]; };
    /* the slider's positions for the step, from the first location data to today */
    function positions() {
      var out = [], start = dataStart;
      if (S.step === "all") return [today];
      if (S.step === "year") { for (var y = +start.slice(0, 4); y <= +today.slice(0, 4); y++) out.push(y === +today.slice(0, 4) ? today : y + "-07-01"); return out; }
      if (S.step === "month") { var d = start.slice(0, 8) + "15"; while (d.slice(0, 7) < today.slice(0, 7)) { out.push(d); var yy = +d.slice(0, 4), mm = +d.slice(5, 7); d = new Date(Date.UTC(yy, mm, 15)).toISOString().slice(0, 10); } out.push(today); return out; }
      if (S.step === "week") { var w = monday(start); while (add(w, 6) < today) { out.push(add(w, 3)); w = add(w, 7); } out.push(today); return out; }
      for (var dd = start; dd <= today; dd = add(dd, 1)) out.push(dd); return out;
    }
    var posIndex = function (pos) { var r = range(), i = -1; pos.forEach(function (x, k) { if (x >= r[0] && x <= r[1]) i = k; }); return i < 0 ? pos.length - 1 : i; };
    var isNow = function () { var r = range(); return today >= r[0] && today <= r[1]; };
    function label() {
      var r = range();
      if (S.step === "all") return "All · the whole history" + (dataStart < today ? " (since " + MON[+dataStart.slice(5, 7) - 1] + " " + dataStart.slice(0, 4) + ")" : "");
      if (S.step === "year") return r[0].slice(0, 4);
      if (S.step === "month") return MON[+r[0].slice(5, 7) - 1] + " " + r[0].slice(0, 4);
      if (S.step === "week") return "Week of " + dm(r[0]);
      return new Date(r[0] + "T12:00:00").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    }
    function stepWord(st) { var now = isNow() && S.step === st; return st === "all" ? "All" : st === "day" ? (now || S.step !== st ? "Today" : "Day") : (now || S.step !== st ? "This " : "") + st; }
    function saveHash() {
      if (!/^#\/?time\/places/.test(location.hash)) return;
      var h = location.hash.split("?")[0] + "?range=" + S.step + (S.step !== "all" && !isNow() ? "&at=" + S.at : "");
      if (h !== location.hash) try { history.replaceState(null, "", location.pathname + location.search + h); } catch (e) { /* no history */ }
    }
    var catOf = function (k) { if (!k.place_id) return /^(home|zuhause)$/i.test(k.name) ? "home" : ""; var p = (loc.places || []).filter(function (x) { return x.id === k.place_id; })[0]; return (p && p.category) || (p && /^(home|zuhause)$/i.test(p.name) ? "home" : "") || ""; };
    function data() {
      var r = range(), inR = function (d) { return d >= r[0] && d <= r[1]; };
      var vis = (loc.visits || []).filter(function (v) { var a = P.date(v.start_time), b = P.date(v.end_time); return a <= r[1] && b >= r[0]; });
      var known = P.known(vis, loc.places || [], loc.names || [], { min: S.step === "day" || S.step === "week" ? 0 : 1 }).map(function (k) { k.cat = catOf(k); return k; });
      var liked = (loc.places || []).filter(function (p) { return p.liked && p.status !== "want_to_go"; });
      var want = (loc.places || []).filter(function (p) { return p.status === "want_to_go"; });
      var D = P.days({ visits: loc.visits || [], pings: loc.pings || [], places: loc.places || [] });
      var trips = P.tripsAway(D.days, loc.names || []).filter(function (t) { return t.start <= r[1] && t.end >= r[0]; }).reverse();
      var lived = (o.chapters || []).filter(function (c) { var a = String(c.start_date).slice(0, 10), b = c.end_date ? String(c.end_date).slice(0, 10) : today; return a <= r[1] && b >= r[0]; });
      var pings = S.step === "day" || S.step === "week" ? (loc.pings || []).filter(function (q) { return inR(P.date(q.recorded_at)); }) : [];
      var by = S.by || (S.step === "week" || S.step === "day" ? "week" : "month");
      return { r: r, vis: vis, known: known, liked: liked, want: want, trips: trips, lived: lived, pings: pings, by: by, time: P.timeAt(vis, loc.places || [], by, {}) };
    }
    function listRows(d) {
      var rows = [], seen = {};
      if (S.layers.been) d.known.forEach(function (k) { rows.push({ kind: "been", name: k.name, visits: k.visits, hours: k.hours, last: k.last, liked: k.liked, lat: k.lat, lng: k.lng, cat: k.cat }); seen[k.name] = rows[rows.length - 1]; });
      if (S.layers.liked) d.liked.forEach(function (p) { var same = seen[p.name]; if (same) { same.rating = p.rating; same.cat = same.cat || p.category; same.liked = true; } else rows.push({ kind: "liked", name: p.name, rating: p.rating, cat: p.category, lat: p.lat, lng: p.lng, liked: true }); });
      if (S.layers.want) d.want.forEach(function (p) { rows.push({ kind: "want", name: p.name, cat: p.category, lat: p.lat, lng: p.lng }); });
      if (S.cat) rows = rows.filter(function (r) { return r.cat === S.cat; });
      rows.sort(function (a, b) { return S.sort === "rating" ? (b.rating || 0) - (a.rating || 0) || (b.visits || 0) - (a.visits || 0) : (b.visits || 0) - (a.visits || 0) || (b.rating || 0) - (a.rating || 0); });
      return rows;
    }
    function seg(name, opts, cur) { return '<span class="pv-seg" role="group" aria-label="' + esc(name) + '">' + opts.map(function (x) { return '<button type="button" class="pp-btn sm" data-' + name + '="' + x[0] + '" aria-pressed="' + (cur === x[0]) + '">' + esc(x[1]) + "</button>"; }).join("") + "</span>"; }

    /* ---------- the shell: made once; the map element in it is never replaced ---------- */
    el.innerHTML = '<div class="pv"><div class="pv-ctl"></div>' +
      (!(loc.visits || []).length && !(loc.pings || []).length ? '<p class="none">No location history yet. The Google Timeline import and the phone (OwnTracks) fill this map.</p>' : "") +
      '<div class="pv-main"><div class="pv-mapw"><div class="pv-map" role="region" aria-label="Map of where you have been in this range. Use plus and minus to zoom and the arrow keys to move."></div></div><div class="pv-side"></div></div>' +
      '<div class="pv-legend"></div><div class="pv-below"></div></div>';
    var ctl = el.querySelector(".pv-ctl"), side = el.querySelector(".pv-side"), below = el.querySelector(".pv-below"), legend = el.querySelector(".pv-legend"), mapw = el.querySelector(".pv-mapw");

    /* V2.9.9: when the Timeline was last uploaded, beside the upload button; after 14 days a gentle note to upload a fresh
       export (Google Timeline is the main source; the phone only fills what it does not cover) */
    function tlNote() {
      if (!window.ppTimelineLast) return;
      window.ppTimelineLast().then(function (t) {
        var n = el.querySelector(".pv-tlnote"); if (!n || !t) return;
        var day = t.date ? dm(t.date) : null;
        n.className = "pv-tlnote" + (!t.at || t.days >= 14 ? " due" : "");
        n.textContent = !t.at ? "No Timeline upload yet: export it from your phone and upload it here." : t.days >= 14 ? "Timeline last uploaded " + day + ": export it from your phone and upload it here." : "Timeline last uploaded " + day + (t.days === 0 ? " (today)" : t.days === 1 ? " (yesterday)" : " (" + t.days + " days ago)") + ".";
      });
    }
    function render() {
      var d = S.d = data(), pos = positions(), idx = posIndex(pos), rows = S.rows = listRows(d);
      ctl.innerHTML = '<div class="pv-time" role="group" aria-label="Range">' + seg("step", STEPS.map(function (s) { return [s, stepWord(s)]; }), S.step) +
          (S.step === "all" ? "" : '<button type="button" class="pp-btn icon sm" data-move="-1" aria-label="Earlier"' + (idx <= 0 ? " disabled" : "") + '>‹</button><input type="range" class="pv-slider" min="0" max="' + Math.max(0, pos.length - 1) + '" value="' + idx + '" aria-label="Move through time" aria-valuetext="' + esc(label()) + '"><button type="button" class="pp-btn icon sm" data-move="1" aria-label="Later"' + (idx >= pos.length - 1 ? " disabled" : "") + ">›</button>") +
          '<b class="pv-when" aria-live="polite">' + esc(label()) + "</b>" + (S.step !== "all" && d.r[1] < dataStart ? '<span class="pv-note">Location history starts ' + esc(dm(dataStart)) + "</span>" : "") + "</div>" +
        '<div class="pv-bar"><span class="pv-seg" role="group" aria-label="Layers">' + [["been", "● Been"], ["heat", "Heat"], ["trips", "◆ Trips"], ["lived", "▢ Lived"], ["liked", "★ Liked"], ["want", "☆ Want to go"]].map(function (x) { return '<button type="button" class="pp-btn sm" data-layer2="' + x[0] + '" aria-pressed="' + !!S.layers[x[0]] + '">' + x[1] + "</button>"; }).join("") + "</span>" +
          '<label class="pv-cat">Category <select data-cat>' + CATS.map(function (c) { return '<option value="' + c[0] + '"' + (S.cat === c[0] ? " selected" : "") + ">" + c[1] + "</option>"; }).join("") + "</select></label>" + (window.ppTimelineUpload ? '<button type="button" class="pp-btn sm" data-upload="1" title="The phone’s Timeline export (JSON or zipped) or a Takeout file. Only new days are added.">⇩ Upload Timeline export</button><span class="pv-tlnote" aria-live="polite"></span>' : "") + "</div>";
      tlNote();
      var cats = {}; rows.forEach(function (r) { if (r.kind === "been") cats[r.cat || ""] = 1; });
      legend.innerHTML = '<p class="pp-legend">' + Object.keys(cats).map(function (k) { return '<span><i class="pv-dot" style="--c:' + CCOL[k] + '"></i>' + esc(k ? CAT[k] : "other places") + "</span>"; }).join("") + '<span><i class="lg heat"></i>where the time went</span><span class="tr">◆ trip</span><span>▢ lived</span><span class="lk">★ liked</span><span>☆ want to go</span></p>';
      sideRender();
      var periods = []; d.time.forEach(function (r) { Object.keys(r.periods).forEach(function (k) { if (periods.indexOf(k) < 0) periods.push(k); }); }); periods.sort(); periods = periods.slice(-12);
      below.innerHTML = '<section class="pp-frame pv-trips"><span class="pp-frame-l">Trips away · ' + d.trips.length + "</span>" + (d.trips.length ? '<ul class="pv-tl">' + d.trips.map(function (t, i) { return '<li><button type="button" class="pv-trip" data-trip="' + i + '" aria-label="' + esc("Show " + t.title + " on the map") + '"><b>' + esc(t.title) + "</b><span>" + t.days + (t.days === 1 ? " day" : " days") + (t.abroad ? " · abroad" : "") + "</span></button></li>"; }).join("") + "</ul>" : '<p class="none">No trips away in this range.</p>') + "</section>" +
        '<section class="pp-frame pv-timeat"><span class="pp-frame-l">Time at saved places</span>' + seg("by", [["week", "Per week"], ["month", "Per month"]], d.by) +
          (d.time.length ? '<div class="pv-tw"><table><thead><tr><th scope="col">Place</th>' + periods.map(function (k) { return '<th scope="col">' + esc(/W/.test(k) ? k.replace("-W", " w") : MON[+k.slice(5, 7) - 1] + " " + k.slice(2, 4)) + "</th>"; }).join("") + '<th scope="col">Total</th></tr></thead><tbody>' +
            d.time.slice(0, 10).map(function (r) { return '<tr><th scope="row">' + esc(r.place) + "</th>" + periods.map(function (k) { return "<td>" + (r.periods[k] != null ? hrs(r.periods[k]) : "—") + "</td>"; }).join("") + "<td><b>" + hrs(r.total) + "</b></td></tr>"; }).join("") + "</tbody></table></div>" : '<p class="none">Nothing at saved places in this range.</p>') + "</section>";
      drawLayers();
      saveHash();
      nameUnknown(d);
    }
    /* V2.7: places with no name yet ("Unknown place") are named server-side (the place-names function: OpenStreetMap
       reverse geocoding, cached in location_names), 25 at a time, most visited first; the list fills in as names arrive */
    // one queue per page load (V.naming), shared by every mount, so re-renders never start a second batch at once; a
    // batch that fails or names nothing stops the queue until the page is opened again
    var naming = V.naming || (V.naming = { busy: false, tried: {}, rounds: 0, stop: false });
    function nameUnknown(d) {
      if (!o.nameSpots || naming.busy || naming.stop || naming.rounds >= 8 || !d) return;
      var want = d.known.filter(function (k) { return k.kind === "unknown" && !naming.tried[k.key]; }).slice(0, 25); if (!want.length) return;
      naming.busy = true; naming.rounds++; want.forEach(function (k) { naming.tried[k.key] = 1; });
      Promise.resolve(o.nameSpots(want.map(function (k) { return { lat: k.lat, lng: k.lng }; }))).then(function (rows) {
        naming.busy = false; var got = (rows || []).filter(function (r) { return r && r.key; });
        if (got.length) { var have = {}; (loc.names || (loc.names = [])).forEach(function (r) { have[r.key] = 1; }); got.forEach(function (r) { if (!have[r.key]) loc.names.push(r); }); if (S.map) setTimeout(render, 11000); }   // the next batch after the function's per-minute limit
        else naming.stop = true;
      }, function () { naming.busy = false; naming.stop = true; });
    }
    function sideRender() {
      var rows = S.rows;
      side.innerHTML = pickHtml() + '<div class="pv-lh"><b>Places · ' + rows.length + "</b> " + seg("sort", [["visits", "By visits"], ["rating", "By rating"]], S.sort) + "</div>" +
        (rows.length ? '<ol class="pv-list">' + rows.slice(0, 80).map(function (r, i) {
          var meta = (r.cat ? CAT[r.cat] + " · " : "") + (r.kind === "been" ? r.visits + (r.visits === 1 ? " visit" : " visits") + " · " + hrs(r.hours) + (r.last ? " · last " + dm(r.last) : "") : r.kind === "liked" ? "liked" + (r.rating ? " · " + "★".repeat(r.rating) : "") : "want to go");
          return '<li class="k-' + r.kind + (S.hi === r.name ? " on" : "") + '"><button type="button" class="pv-pl" data-pi="' + i + '" aria-label="' + esc(r.name + ", " + meta + ". Show it on the map and when you were there") + '"><span class="nm">' + (r.kind === "been" ? '<i class="pv-dot" style="--c:' + CCOL[r.cat || ""] + '"></i>' : "") + (r.liked ? "★ " : r.kind === "want" ? "☆ " : "") + esc(r.name) + '</span><span class="mt">' + esc(meta) + "</span></button>" +
            (r.kind === "been" && !r.liked && o.onLike ? '<button type="button" class="pv-like" data-likei="' + i + '" aria-label="' + esc("Save " + r.name + " as a place you like") + '" title="Save as a place you like">☆</button>' : "") + "</li>";
        }).join("") + "</ol>" : '<p class="none">No places for this range and layer.</p>');
    }
    /* a picked place (or trip): when I was there, with links to those days and to the Life timeline */
    function pickHtml() {
      if (!S.pick) return "";
      var k = S.pick, days = {};
      if (k.trip) { for (var dd0 = k.trip.start; dd0 <= k.trip.end; dd0 = add(dd0, 1)) days[dd0] = null; }
      else (loc.visits || []).forEach(function (v) { var at = k.place_id && P.placeAt ? P.placeAt(+v.lat, +v.lng, loc.places || []) : null; if ((at && at.id === k.place_id) || P.dist(k.lat, k.lng, +v.lat, +v.lng) <= P.NAME_RADIUS) {   /* V2.9.3: a merged place's stays count too */ var dd = P.date(v.start_time); days[dd] = (days[dd] || 0) + Math.max(0, (P.ms(v.end_time) - P.ms(v.start_time)) / 3600000); } });
      var list2 = Object.keys(days).sort().reverse();
      return '<section class="pv-pick" aria-label="' + esc("When you were at " + k.name) + '"><div class="pv-ph"><b tabindex="-1">' + esc(k.name) + '</b><button type="button" class="pp-btn sm" data-unpick aria-label="Close">×</button></div>' +
        (list2.length ? '<p class="mt">' + list2.length + (list2.length === 1 ? " day" : " days") + ", first " + esc(dm(list2[list2.length - 1])) + '</p><ul class="pv-days">' + list2.slice(0, 40).map(function (dd) { return '<li><button type="button" class="lnk" data-day="' + dd + '">' + esc(dm(dd)) + "</button><span>" + (days[dd] == null ? "" : hrs(days[dd])) + '</span><button type="button" class="lnk" data-life="' + dd + '" aria-label="' + esc("Show " + dm(dd) + " on the Life timeline") + '">on Life</button></li>'; }).join("") + "</ul>" + (list2.length > 40 ? '<p class="mt">and ' + (list2.length - 40) + " earlier days</p>" : "") : '<p class="mt">No stays recorded here.</p>') + "</section>";
    }

    /* ---------- the map: made once ---------- */
    var G = {};
    function makeMap() {
      var mapEl = el.querySelector(".pv-map"); if (!mapEl || !L) return;
      var map = S.map = L.map(mapEl, { scrollWheelZoom: true, wheelPxPerZoomLevel: 90, wheelDebounceTime: 20, zoomSnap: 0.25, zoomDelta: 0.5, boxZoom: true, doubleClickZoom: true, keyboard: true, keyboardPanDelta: 120, touchZoom: true, dragging: true, tap: false, zoomControl: true });
      var base = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/" + (o.theme === "dark" ? "World_Dark_Gray" : "World_Light_Gray");
      L.tileLayer(base + "_Base/MapServer/tile/{z}/{y}/{x}", { maxNativeZoom: 16, maxZoom: 19, attribution: "Tiles &copy; Esri, HERE, Garmin, &copy; OpenStreetMap contributors" }).addTo(map);
      var lp = map.createPane("pvLabels"); lp.style.zIndex = 350; lp.style.pointerEvents = "none";
      L.tileLayer(base + "_Reference/MapServer/tile/{z}/{y}/{x}", { maxNativeZoom: 16, maxZoom: 19, pane: "pvLabels", opacity: 0.85 }).addTo(map);
      map.setView([30, 10], 2, { animate: false });   // a first view, so layers can be added before the range is fitted
      var tp = map.createPane("pvTop"); tp.style.zIndex = 640;   // liked and want-to-go stars stay on top
      ["heat", "path", "lived", "been", "pins", "trips", "stars"].forEach(function (k) { G[k] = L.layerGroup().addTo(map); });
      var Ctl = L.Control.extend({ options: { position: "topleft" }, onAdd: function () {
        var box = L.DomUtil.create("div", "pv-mctl");
        box.innerHTML = '<button type="button" class="pv-fit" data-mfit aria-label="Fit the map to this range">Fit</button><button type="button" class="pv-fit" data-mfull aria-label="Full screen map" aria-pressed="false">⤢ Full screen</button>';
        L.DomEvent.disableClickPropagation(box); L.DomEvent.disableScrollPropagation(box);
        box.querySelector("[data-mfit]").addEventListener("click", function () { fit(true); });
        box.querySelector("[data-mfull]").addEventListener("click", toggleFull);
        return box; } });
      map.addControl(new Ctl());
      map.on("zoomend", function () { drawTrips(); });
      if (window.ResizeObserver) { S.ro = new ResizeObserver(function () { if (!S.map) return; S.map.invalidateSize({ pan: false }); if (!S.fitted && S.map.getSize().y > 0) { drawLayers(); fit(false); } }); S.ro.observe(mapEl); }
    }
    function toggleFull() {
      var on = !(document.fullscreenElement === mapw || mapw.classList.contains("full"));
      if (on) { if (mapw.requestFullscreen) mapw.requestFullscreen().catch(function () { mapw.classList.add("full"); }); else mapw.classList.add("full"); }
      else { if (document.fullscreenElement) document.exitFullscreen(); mapw.classList.remove("full"); }
      setTimeout(function () { if (S.map) S.map.invalidateSize(); var b = el.querySelector("[data-mfull]"); if (b) b.setAttribute("aria-pressed", String(!!(document.fullscreenElement || mapw.classList.contains("full")))); }, 120);
    }
    var onFs = function () { if (!document.fullscreenElement) mapw.classList.remove("full"); setTimeout(function () { if (S.map) S.map.invalidateSize(); }, 60); };
    var onKey = function (e) { if (e.key === "Escape" && mapw.classList.contains("full")) { mapw.classList.remove("full"); setTimeout(function () { if (S.map) S.map.invalidateSize(); }, 60); } };
    document.addEventListener("fullscreenchange", onFs); document.addEventListener("keydown", onKey);
    function points() {
      var d = S.d, pts = [];
      if (S.layers.been || S.layers.heat) d.vis.forEach(function (v) { pts.push([+v.lat, +v.lng]); });
      d.pings.forEach(function (q) { pts.push([+q.lat, +q.lng]); });
      if (S.layers.trips) d.trips.forEach(function (t) { if (t.lat != null) pts.push([t.lat, t.lng]); });
      if (S.layers.lived && S.step === "all") d.lived.forEach(function (c) { var g = S.coords[c.place || c.title]; if (g) pts.push([g.lat, g.lng]); });
      if (!pts.length) S.rows.forEach(function (r) { if (r.lat != null) pts.push([r.lat, r.lng]); });
      return pts;
    }
    function fit(ease) {
      var map = S.map; if (!map) return; var pts = points();
      var sz = map.getSize(); if (!sz.x || !sz.y) { S.fitted = false; return; }   // not laid out yet: the resize observer fits it
      S.fitted = true;
      if (pts.length) map.fitBounds(L.latLngBounds(pts).pad(0.08), { maxZoom: S.step === "day" ? 15 : 14, animate: !!ease, duration: 0.5 });
      else map.setView([52.52, 13.405], 11, { animate: false });
    }
    function drawLayers() {
      var map = S.map, d = S.d; if (!map) return;
      Object.keys(G).forEach(function (k) { G[k].clearLayers(); });
      var msz = map.getSize();   // the heat layer needs a laid-out map (it throws at height 0); the resize observer draws it later
      // V2.9.1: it also redraws on its own (zoom, move, a hidden tab); a canvas without a size is skipped instead of throwing
      // IndexSizeError ("getImageData … source width is 0")
      if (typeof L !== "undefined" && L.HeatLayer && !L.HeatLayer.prototype._ppSafe) { var hr0 = L.HeatLayer.prototype._redraw; L.HeatLayer.prototype._redraw = function () { var c = this._canvas; if (!this._map || !c || !c.width || !c.height) { this._frame = null; return; } return hr0.apply(this, arguments); }; L.HeatLayer.prototype._ppSafe = true; }
      if (S.layers.heat && d.vis.length && typeof L.heatLayer === "function" && msz.x > 0 && msz.y > 0) try {
        var hp = d.vis.map(function (v) { var h = Math.max(0.2, Math.min(12, (P.ms(v.end_time) - P.ms(v.start_time)) / 3600000)); return [+v.lat, +v.lng, Math.min(1, 0.3 + h / 8)]; });
        G.heat.addLayer(L.heatLayer(hp, { radius: 24, blur: 18, maxZoom: 13, minOpacity: 0.35, max: 1, gradient: o.theme === "dark" ? { 0.25: "#3B6FD8", 0.5: "#26B07A", 0.75: "#F2B233", 1: "#FF5A3C" } : { 0.25: "#2F5FCC", 0.5: "#1E9E6A", 0.75: "#E09A12", 1: "#D2301A" } }));
      } catch (e) { /* drawn on the next redraw */ }
      if (d.pings.length > 1) G.path.addLayer(L.polyline(d.pings.map(function (q) { return [+q.lat, +q.lng]; }), { color: "#7C6FA6", weight: 2, opacity: 0.6, interactive: false }));
      S.rows.forEach(function (r, i) {
        if (r.lat == null) return;
        if (r.kind === "been") {
          var m = L.circleMarker([r.lat, r.lng], { radius: Math.max(5, Math.min(16, 4 + Math.sqrt(r.visits) * 1.5)), color: o.theme === "dark" ? "#141414" : "#fff", weight: 2, fillColor: CCOL[r.cat || ""], fillOpacity: 0.9 });
          m.bindTooltip(esc(r.name) + " · " + r.visits + (r.visits === 1 ? " visit" : " visits")); m.on("click", function () { pickRow(i, false); }); G.been.addLayer(m); r.m = m;
        }
        if (r.kind !== "been" || r.liked) {
          var st = L.marker([r.lat, r.lng], { pane: "pvTop", zIndexOffset: 1000, icon: L.divIcon({ className: "pv-star k-" + (r.kind === "want" ? "want" : "liked"), html: r.kind === "want" ? "☆" : "★", iconSize: [20, 20], iconAnchor: [10, 10] }), title: r.name, keyboard: false });
          st.bindTooltip(esc(r.name)); st.on("click", function () { pickRow(i, false); }); G.stars.addLayer(st); if (!r.m) r.m = st;
        }
      });
      (loc.places || []).forEach(function (p) { var k = p.category || (/^(home|zuhause)$/i.test(p.name) ? "home" : null); if (k !== "home" && k !== "work" && k !== "sport") return; G.pins.addLayer(L.marker([p.lat, p.lng], { icon: L.divIcon({ className: "pv-pin k-" + k, html: k === "home" ? "⌂" : k === "sport" ? "♦" : "▣", iconSize: [22, 22], iconAnchor: [11, 11] }), title: p.name, keyboard: false, interactive: false })); });
      if (S.layers.lived) { geocodeLived(d); d.lived.forEach(function (c) { var g = S.coords[c.place || c.title]; if (!g) return; G.lived.addLayer(L.marker([g.lat, g.lng], { icon: L.divIcon({ className: "pv-lived", html: "▢", iconSize: [20, 20], iconAnchor: [10, 10] }), title: c.title, keyboard: false }).bindTooltip(esc(c.title + " · " + String(c.start_date).slice(0, 4) + "–" + (c.end_date ? String(c.end_date).slice(0, 4) : "now")))); }); }
      drawTrips();
      if (S.fitKey !== rangeKey()) { var first = S.fitKey == null; S.fitKey = rangeKey(); fit(!first); }   // the range changed: fit once
    }
    /* trips: one marker per trip city; nearby ones cluster at the current zoom (click a cluster to zoom in) */
    function drawTrips() {
      if (!S.map || !G.trips) return; G.trips.clearLayers(); if (!S.layers.trips || !S.map._loaded) return;   // no view yet: drawn again on the first zoomend
      var map = S.map, cl = [];
      S.d.trips.forEach(function (t, i) { if (t.lat == null) return; var p = map.latLngToLayerPoint([t.lat, t.lng]), c = null; for (var k = 0; k < cl.length; k++) if (cl[k].p.distanceTo(p) < 34) { c = cl[k]; break; } if (!c) { c = { p: p, list: [] }; cl.push(c); } c.list.push(i); });
      cl.forEach(function (c) {
        var ts = c.list.map(function (i) { return S.d.trips[i]; }), one = ts.length === 1, t0 = ts[0];
        var m = L.marker([t0.lat, t0.lng], { icon: L.divIcon({ className: "pv-trip-m" + (one ? "" : " many"), html: one ? "◆" : "◆<b>" + ts.length + "</b>", iconSize: one ? [18, 18] : [30, 20], iconAnchor: one ? [9, 9] : [15, 10] }), title: one ? t0.title : ts.length + " trips", keyboard: false });
        m.bindTooltip(esc(one ? t0.title : ts.map(function (t) { return t.city || "Away"; }).join(", ")));
        m.on("click", function () { if (one) pickTrip(c.list[0]); else map.flyToBounds(L.latLngBounds(ts.map(function (t) { return [t.lat, t.lng]; })).pad(0.3), { duration: 0.5, maxZoom: 12 }); });
        G.trips.addLayer(m);
      });
    }
    function geocodeLived(d) {
      if (!o.geocode) return;
      d.lived.forEach(function (c) { var key = c.place || c.title; if (S.coords[key] !== undefined) return; S.coords[key] = null; Promise.resolve(o.geocode(key)).then(function (g) { if (g) { S.coords[key] = g; if (S.map) drawLayers(); } }); });
    }
    function pickRow(i, fly) {
      var r = S.rows[i]; if (!r) return; S.pick = { name: r.name, lat: r.lat, lng: r.lng }; S.hi = r.name; sideRender();
      var li = side.querySelector(".pv-list li.on"); if (li && li.scrollIntoView) li.scrollIntoView({ block: "nearest" });
      if (fly) { var pk = side.querySelector(".pv-pick b"); if (pk) pk.focus({ preventScroll: true }); }
      if (fly && S.map && r.lat != null) S.map.flyTo([r.lat, r.lng], Math.max(S.map.getZoom(), 15), { duration: 0.6 });
      if (r.m && r.m.openTooltip) r.m.openTooltip();
    }
    function pickTrip(i) {
      var t = S.d.trips[i]; if (!t) return; S.pick = { name: t.title, lat: t.lat, lng: t.lng, trip: t }; S.hi = null; sideRender();
      var pk = side.querySelector(".pv-pick b"); if (pk) pk.focus({ preventScroll: true });
      if (S.map && t.lat != null) S.map.flyTo([t.lat, t.lng], Math.max(S.map.getZoom(), 11), { duration: 0.6 });
    }
    function setStep(st, at) { S.step = st; S.at = at || S.at; if (S.at > today) S.at = today; if (st !== "all" && S.at < dataStart) S.at = today; S.pick = null; render(); }
    function setPos(i) { var pos = positions(); i = Math.max(0, Math.min(pos.length - 1, i)); S.at = pos[i]; S.pick = null; render(); var sl = el.querySelector(".pv-slider"); if (sl) sl.focus({ preventScroll: true }); }
    el.addEventListener("click", function (e) {
      var t = e.target.closest("button"); if (!t || !el.contains(t)) return; var d = t.dataset;
      if (d.step) { setStep(d.step, S.step === d.step ? S.at : today); return; }   // a new step starts at today; the same step stays where it is
      if (d.move) { setPos(posIndex(positions()) + +d.move); return; }
      if (d.layer2) { S.layers[d.layer2] = !S.layers[d.layer2]; render(); return; }
      if (d.sort) { S.sort = d.sort; S.rows = listRows(S.d); sideRender(); return; }
      if (d.by) { S.by = d.by; render(); return; }
      if (d.pi != null) { pickRow(+d.pi, true); return; }
      if (d.trip != null) { pickTrip(+d.trip); mapw.scrollIntoView({ block: "nearest", behavior: "smooth" }); return; }
      if (d.unpick != null) { S.pick = null; S.hi = null; sideRender(); return; }
      if (d.upload && window.ppTimelineUpload) { window.ppTimelineUpload(); return; }
      if (d.life && o.onLife) { o.onLife(d.life); return; }
      if (d.likei != null && o.onLike) { var r = S.rows[+d.likei]; if (r) { t.disabled = true; Promise.resolve(o.onLike({ name: r.name, lat: r.lat, lng: r.lng })).then(function () { (loc.places || (loc.places = [])).push({ name: r.name === "Unknown place" ? "A place I like" : r.name, lat: r.lat, lng: r.lng, liked: true, status: "liked" }); render(); }, function () { t.disabled = false; }); } return; }
      if (d.day && DAYRX.test(d.day) && o.onDay) { o.onDay(d.day); return; }
    });
    el.addEventListener("input", function (e) { if (e.target.matches(".pv-slider")) { var pos = positions(); S.at = pos[+e.target.value] || S.at; var w = el.querySelector(".pv-when"); if (w) w.textContent = label(); clearTimeout(S.slT); S.slT = setTimeout(function () { S.pick = null; render(); var sl = el.querySelector(".pv-slider"); if (sl) sl.focus({ preventScroll: true }); }, 140); } });
    el.addEventListener("change", function (e) { if (e.target.matches("[data-cat]")) { S.cat = e.target.value; render(); } });
    makeMap(); render();
    /* from [ Open on map ] on a place I lived: the whole range, centred on that city */
    if (o.focus && o.focus.kind === "residence" && o.geocode) Promise.resolve(o.geocode(o.focus.place || o.focus.title)).then(function (g) { if (!g) return; setTimeout(function () { if (S.map) { S.fitted = true; S.map.setView([g.lat, g.lng], 11, { animate: false }); } }, 150); });
    return { destroy: function () { document.removeEventListener("fullscreenchange", onFs); document.removeEventListener("keydown", onKey); if (S.ro) S.ro.disconnect(); if (S.map) try { S.map.remove(); } catch (e) { /* gone */ } el.innerHTML = ""; },
      state: function () { return { step: S.step, at: S.at, range: range(), label: label(), places: S.rows ? S.rows.length : 0, trips: S.d ? S.d.trips.length : 0, zoom: S.map ? S.map.getZoom() : null, fitKey: S.fitKey }; },
      set: function (st, at) { setStep(st || S.step, at); } };
  };
})();
