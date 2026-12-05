/* PPPlacesView: Time and Place › Places (Planner V2.4). Where the owner has been, and the places they like.
   - a map: a heat layer of where the time went (Leaflet.heat, weighted by hours), the most visited places, places I
     like (★) and want to go to (☆), Home and Work; layer switches [Been] [Liked] [Want to go]
   - a date range: this week, this month, this year, all
   - time per saved place (Home, Work, …) per week or month
   - the places list, by visits or by rating, with a category filter; ☆ marks a been place as liked
   - the trips away (the same trips as the Life map's stations), each opening its first day
   Clicking a place opens its last visit's Day page (with its map card). Data comes from the page (raw.location); the
   module only draws. Tiles: the keyless Esri canvas the other maps use. No coordinates are logged. */
(function () {
  var V = window.PPPlacesView = {};
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var CATS = [["", "All categories"], ["cafe", "Café"], ["restaurant", "Restaurant"], ["bar", "Bar"], ["club", "Club"], ["cinema", "Cinema"], ["park", "Park"], ["shop", "Shop"], ["viewpoint", "Viewpoint"], ["other", "Other"]];
  var CAT = {}; CATS.forEach(function (c) { CAT[c[0]] = c[1]; });
  var hrs = function (h) { return h < 1 ? Math.round(h * 60) + " min" : String(Math.round(h * 10) / 10).replace(".", ",") + " h"; };
  var dm = function (d) { return new Date(d + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }); };

  V.mount = function (el, o) {
    var P = window.PPPlaces, L = window.L, loc = o.location || {}, today = o.today;
    var S = { range: "month", layers: { been: true, liked: true, want: true }, sort: "visits", cat: "", by: "week", map: null, heat: null, marks: null };
    function from() { if (S.range === "all") return null; if (S.range === "week") { var x = new Date(today + "T12:00:00Z"); return P.addDays(today, -((x.getUTCDay() + 6) % 7)); } if (S.range === "month") return today.slice(0, 8) + "01"; return today.slice(0, 5) + "01-01"; }
    function data() {
      var f = from(), vis = (loc.visits || []).filter(function (v) { var d = P.date(v.start_time); return !f || d >= f; });
      var known = P.known(vis, loc.places || [], loc.names || [], { min: S.range === "week" ? 0 : 1 });
      var liked = (loc.places || []).filter(function (p) { return p.liked && p.status !== "want_to_go" && (!S.cat || p.category === S.cat); });
      var want = (loc.places || []).filter(function (p) { return p.status === "want_to_go" && (!S.cat || p.category === S.cat); });
      var D = P.days({ visits: loc.visits || [], pings: loc.pings || [], places: loc.places || [] });
      var trips = P.tripsAway(D.days, loc.names || []).filter(function (t) { return !f || t.end >= f; }).reverse();
      return { vis: vis, known: known, liked: liked, want: want, trips: trips, time: P.timeAt(vis, loc.places || [], S.by, {}) };
    }
    function seg(name, opts, cur) { return '<span class="pv-seg" role="group" aria-label="' + esc(name) + '">' + opts.map(function (x) { return '<button type="button" class="pp-btn sm" data-' + name + '="' + x[0] + '" aria-pressed="' + (cur === x[0]) + '">' + esc(x[1]) + "</button>"; }).join("") + "</span>"; }
    function render() {
      var d = data(), noData = !(loc.visits || []).length && !(loc.pings || []).length;
      var lastVisit = function (k) { var best = null; d.vis.forEach(function (v) { if (P.dist(k.lat, k.lng, +v.lat, +v.lng) <= P.NAME_RADIUS) { var dd = P.date(v.start_time); if (!best || dd > best) best = dd; } }); return best || k.last; };
      var rows = [];
      if (S.layers.been) d.known.forEach(function (k) { rows.push({ kind: "been", name: k.name, visits: k.visits, hours: k.hours, last: lastVisit(k), liked: k.liked, lat: k.lat, lng: k.lng }); });
      if (S.layers.liked) d.liked.forEach(function (p) { if (!rows.some(function (r) { return r.name === p.name; })) rows.push({ kind: "liked", name: p.name, rating: p.rating, cat: p.category, note: p.notes, lat: p.lat, lng: p.lng, liked: true }); else rows.forEach(function (r) { if (r.name === p.name) { r.rating = p.rating; r.cat = p.category; } }); });
      if (S.layers.want) d.want.forEach(function (p) { rows.push({ kind: "want", name: p.name, cat: p.category, note: p.notes, lat: p.lat, lng: p.lng }); });
      if (S.cat) rows = rows.filter(function (r) { return r.cat === S.cat || (r.kind === "been" && !r.cat && false); });
      rows.sort(function (a, b) { return S.sort === "rating" ? (b.rating || 0) - (a.rating || 0) || (b.visits || 0) - (a.visits || 0) : (b.visits || 0) - (a.visits || 0) || (b.rating || 0) - (a.rating || 0); });
      var periods = []; d.time.forEach(function (r) { Object.keys(r.periods).forEach(function (k) { if (periods.indexOf(k) < 0) periods.push(k); }); }); periods.sort(); periods = periods.slice(-6);
      el.innerHTML = '<div class="pv">' +
        '<div class="pv-bar">' + seg("range", [["week", "This week"], ["month", "This month"], ["year", "This year"], ["all", "All"]], S.range) +
          '<span class="pv-seg" role="group" aria-label="Layers">' + [["been", "Been"], ["liked", "Liked"], ["want", "Want to go"]].map(function (x) { return '<button type="button" class="pp-btn sm" data-layer2="' + x[0] + '" aria-pressed="' + !!S.layers[x[0]] + '">' + (x[0] === "liked" ? "★ " : x[0] === "want" ? "☆ " : "") + x[1] + "</button>"; }).join("") + "</span>" +
          '<label class="pv-cat">Category <select data-cat>' + CATS.map(function (c) { return '<option value="' + c[0] + '"' + (S.cat === c[0] ? " selected" : "") + ">" + c[1] + "</option>"; }).join("") + "</select></label></div>" +
        (noData ? '<p class="none">No location history yet. The Google Timeline import and the phone (OwnTracks) fill this view.</p>' : "") +
        '<div class="pv-main"><div class="pv-mapw"><div class="pv-map" role="region" aria-label="Map of where you have been"></div><p class="pp-legend"><span><i class="lg heat"></i>where the time went</span><span>● been (sized by visits)</span><span class="lk">★ liked</span><span>☆ want to go</span></p></div>' +
        '<div class="pv-side"><div class="pv-lh"><b>Places</b> ' + seg("sort", [["visits", "By visits"], ["rating", "By rating"]], S.sort) + "</div>" +
          (rows.length ? '<ol class="pv-list">' + rows.slice(0, 60).map(function (r, i) {
            var meta = r.kind === "been" ? r.visits + (r.visits === 1 ? " visit" : " visits") + " · " + hrs(r.hours) + (r.last ? " · last " + dm(r.last) : "") : r.kind === "liked" ? (r.cat ? CAT[r.cat] + " · " : "") + "liked" + (r.rating ? " · " + "★".repeat(r.rating) : "") : (r.cat ? CAT[r.cat] + " · " : "") + "want to go";
            return '<li class="k-' + r.kind + '"><button type="button" class="pv-pl" data-pi="' + i + '" aria-label="' + esc(r.name + ", " + meta + (r.last ? ". Open the day of the last visit" : "")) + '"><span class="nm">' + (r.liked ? "★ " : r.kind === "want" ? "☆ " : "") + esc(r.name) + '</span><span class="mt">' + esc(meta) + "</span></button>" +
              (r.kind === "been" && !r.liked && o.onLike ? '<button type="button" class="pv-like" data-likei="' + i + '" aria-label="' + esc("Save " + r.name + " as a place you like") + '" title="Save as a place you like">☆</button>' : "") + "</li>";
          }).join("") + "</ol>" : '<p class="none">No places for this range and layer.</p>') + "</div></div>" +
        '<div class="pv-cols"><section class="pp-frame pv-time"><span class="pp-frame-l">Time at saved places</span>' + seg("by", [["week", "Per week"], ["month", "Per month"]], S.by) +
          (d.time.length ? '<div class="pv-tw"><table><thead><tr><th scope="col">Place</th>' + periods.map(function (k) { return '<th scope="col">' + esc(k.replace("-W", " w")) + "</th>"; }).join("") + '<th scope="col">Total</th></tr></thead><tbody>' +
            d.time.slice(0, 8).map(function (r) { return '<tr><th scope="row">' + esc(r.place) + "</th>" + periods.map(function (k) { return "<td>" + (r.periods[k] != null ? hrs(r.periods[k]) : "—") + "</td>"; }).join("") + "<td><b>" + hrs(r.total) + "</b></td></tr>"; }).join("") + "</tbody></table></div>" : '<p class="none">Save a place (Home, Work, a café) to see time spent there.</p>') + "</section>" +
        '<section class="pp-frame pv-trips"><span class="pp-frame-l">Trips away</span>' + (d.trips.length ? '<ul class="pv-tl">' + d.trips.map(function (t) { return '<li><button type="button" class="pv-trip" data-day="' + t.start + '" aria-label="' + esc("Open " + t.title) + '"><b>' + esc(t.title) + "</b><span>" + t.days + (t.days === 1 ? " day" : " days") + (t.abroad ? " · abroad" : "") + "</span></button></li>"; }).join("") + "</ul>" : '<p class="none">No trips away in this range.</p>') + "</section></div></div>";
      S.rows = rows; drawMap(d, rows);
    }
    function drawMap(d, rows) {
      var mapEl = el.querySelector(".pv-map"); if (!mapEl || !L) return;
      if (S.map) { try { S.map.remove(); } catch (e) { /* gone */ } }
      var touch = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
      var map = S.map = L.map(mapEl, { scrollWheelZoom: false, dragging: !touch, tap: false, zoomSnap: 0.25 });
      var base = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/" + (o.theme === "dark" ? "World_Dark_Gray" : "World_Light_Gray");
      L.tileLayer(base + "_Base/MapServer/tile/{z}/{y}/{x}", { maxNativeZoom: 16, maxZoom: 19, attribution: "Tiles &copy; Esri, HERE, Garmin, &copy; OpenStreetMap contributors" }).addTo(map);
      var lp = map.createPane("pvLabels"); lp.style.zIndex = 350; lp.style.pointerEvents = "none";
      L.tileLayer(base + "_Reference/MapServer/tile/{z}/{y}/{x}", { maxNativeZoom: 16, maxZoom: 19, pane: "pvLabels", opacity: 0.85 }).addTo(map);
      if (touch) { mapEl.addEventListener("touchstart", function (e) { if (e.touches.length >= 2) map.dragging.enable(); else map.dragging.disable(); }, { passive: true }); }
      var pts = [];
      if (S.layers.been && typeof L.heatLayer === "function" && d.vis.length) { var hp = d.vis.map(function (v) { var h = Math.max(0.2, Math.min(12, (P.ms(v.end_time) - P.ms(v.start_time)) / 3600000)); return [+v.lat, +v.lng, Math.min(1, 0.15 + h / 10)]; }); L.heatLayer(hp, { radius: 18, blur: 16, maxZoom: 14 }).addTo(map); hp.forEach(function (x) { pts.push([x[0], x[1]]); }); }
      rows.forEach(function (r, i) {
        if (r.lat == null) return;
        var col = r.kind === "want" ? "#7C6FA6" : r.liked ? "#C2410C" : "#2F7D8C";
        var m = r.kind === "been" ? L.circleMarker([r.lat, r.lng], { radius: Math.max(4, Math.min(14, 3 + Math.sqrt(r.visits) * 1.6)), color: "#fff", weight: 1.5, fillColor: col, fillOpacity: 0.85 })
          : L.marker([r.lat, r.lng], { icon: L.divIcon({ className: "pv-star k-" + r.kind, html: r.kind === "want" ? "☆" : "★", iconSize: [20, 20], iconAnchor: [10, 10] }), title: r.name });
        m.bindTooltip(esc(r.name)).addTo(map); m.on("click", function () { openRow(i); });
        if (r.kind !== "been" || i < 30) pts.push([r.lat, r.lng]);
      });
      (loc.places || []).forEach(function (p) { if (/^(home|zuhause|work|office|büro)$/i.test(p.name)) L.marker([p.lat, p.lng], { icon: L.divIcon({ className: "pv-pin", html: /^(home|zuhause)$/i.test(p.name) ? "⌂" : "▣", iconSize: [22, 22], iconAnchor: [11, 11] }), title: p.name }).bindTooltip(esc(p.name)).addTo(map); });
      var fit = function () { if (pts.length) map.fitBounds(L.latLngBounds(pts).pad(0.1), { maxZoom: 15, animate: false }); else map.setView([52.52, 13.405], 11); };
      var FitC = L.Control.extend({ options: { position: "topleft" }, onAdd: function () { var b = L.DomUtil.create("button", "pv-fit"); b.type = "button"; b.textContent = "Fit"; b.setAttribute("aria-label", "Fit the map to these places"); L.DomEvent.disableClickPropagation(b); b.addEventListener("click", fit); return b; } });
      map.addControl(new FitC()); setTimeout(function () { if (S.map !== map || !mapEl.isConnected) return; map.invalidateSize(); fit(); }, 0); fit();
    }
    function openRow(i) { var r = S.rows[i]; if (!r) return; if (r.last && o.onDay) o.onDay(r.last); else if (S.map && r.lat != null) S.map.setView([r.lat, r.lng], 16); }
    el.addEventListener("click", function (e) {
      var t = e.target.closest("button"); if (!t) return; var d = t.dataset;
      if (d.range) { S.range = d.range; render(); return; }
      if (d.layer2) { S.layers[d.layer2] = !S.layers[d.layer2]; render(); return; }
      if (d.sort) { S.sort = d.sort; render(); return; }
      if (d.by) { S.by = d.by; render(); return; }
      if (d.pi != null) { openRow(+d.pi); return; }
      if (d.likei != null && o.onLike) { var r = S.rows[+d.likei]; if (r) { t.disabled = true; Promise.resolve(o.onLike({ name: r.name, lat: r.lat, lng: r.lng })).then(function () { (loc.places || (loc.places = [])).push({ name: r.name === "Unknown place" ? "A place I like" : r.name, lat: r.lat, lng: r.lng, liked: true, status: "liked" }); render(); }, function () { t.disabled = false; }); } return; }
      if (d.day && o.onDay) { o.onDay(d.day); return; }
    });
    el.addEventListener("change", function (e) { if (e.target.matches("[data-cat]")) { S.cat = e.target.value; render(); } });
    render();
    return { destroy: function () { if (S.map) try { S.map.remove(); } catch (e) { /* gone */ } el.innerHTML = ""; } };
  };
})();
