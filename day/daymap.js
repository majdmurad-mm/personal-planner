/* PPDayMap: the Day page's map card (Planner V2.4). Where the owner was that day: the path from the GPS points coloured
   by trip mode, the stays as numbered circles sized by how long, Home and Work as their own markers, fitted to the day
   (a day away frames that city). Beside it (below on phones) the stays and trips in order, the same as the timeline.
   Linked: highlight(pk) marks a stay ("s3") or trip ("t2") on the map and in the list; dot(ms) shows where the owner was
   at a time (from the points, else the stay). Leaflet is the page's own (window.L); tiles are the keyless Esri canvas the
   Places and map view already uses (light gray / dark gray), with the attribution. Coordinates come from the database
   at run time only: nothing is logged or put in a URL. Phones: one finger scrolls the page, two fingers pan and zoom. */
(function () {
  var M = window.PPDayMap = {};
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var dur = function (m) { m = Math.round(m); return m < 60 ? m + " min" : Math.floor(m / 60) + " h" + (m % 60 ? " " + ("0" + (m % 60)).slice(-2) : ""); };
  /* trip modes: a colour each and a small line icon (stroke SVG, no emoji). Colours work on both map grounds. */
  M.MODES = {
    walk: { c: "#2F8F6B", dash: "1 6", label: "walk", i: '<circle cx="12" cy="4.5" r="1.8"/><path d="M12 7.5l-2 5 3 2.5 1 5M10 12.5l-3 2M13 10l3 2.5M10.5 15l-2 5"/>' },
    bike: { c: "#2E7FB8", dash: "6 4 1 4", label: "bike", i: '<circle cx="6" cy="16" r="3.5"/><circle cx="18" cy="16" r="3.5"/><path d="M6 16l4-7h5l3 7M10 9l2 7h4M9 6h3"/>' },
    bus: { c: "#B0661A", dash: "7 5", label: "bus", i: '<rect x="5" y="4" width="14" height="13" rx="2.5"/><path d="M5 11h14M8 17v2.5M16 17v2.5"/><circle cx="8.5" cy="14" r=".6"/><circle cx="15.5" cy="14" r=".6"/>' },
    tram: { c: "#B0661A", dash: "7 5", label: "tram", i: '<rect x="6" y="6" width="12" height="11" rx="2.5"/><path d="M6 12h12M9 17l-2 3M15 17l2 3M9 3h6M12 3v3"/>' },
    subway: { c: "#3E5BA9", dash: null, label: "subway", i: '<rect x="6" y="3.5" width="12" height="14" rx="3"/><path d="M6 11h12M9 17.5l-2 3M15 17.5l2 3"/><circle cx="9" cy="14.2" r=".6"/><circle cx="15" cy="14.2" r=".6"/>' },
    train: { c: "#6A47A8", dash: null, label: "train", i: '<rect x="6" y="3.5" width="12" height="14" rx="2"/><path d="M6 8h12M6 12h12M8 20.5l2-3M16 20.5l-2-3"/>' },
    car: { c: "#8A5A3C", dash: null, label: "car", i: '<path d="M4 15l1.5-5.5A2 2 0 0 1 7.4 8h9.2a2 2 0 0 1 1.9 1.5L20 15v3H4z"/><circle cx="7.5" cy="15.5" r="1.2"/><circle cx="16.5" cy="15.5" r="1.2"/>' },
    flight: { c: "#4D6B80", dash: "10 6", label: "flight", i: '<path d="M3 13l18-6-6 14-3-6z"/><path d="M12 15l3-3"/>' },
    ferry: { c: "#2E7FB8", dash: "4 4", label: "ferry", i: '<path d="M4 15h16l-2 4H6zM7 15V10h10v5M12 10V6"/>' },
    move: { c: "#7A7468", dash: "3 5", label: "on the move", i: '<path d="M4 12h14M14 8l4 4-4 4"/>' }
  };
  M.mode = function (k) { return M.MODES[k] || M.MODES.move; };
  M.icon = function (k, size) { return '<svg class="mi" viewBox="0 0 24 24" width="' + (size || 14) + '" height="' + (size || 14) + '" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + M.mode(k).i + "</svg>"; };
  M.PLACE = { home: "#2F7D8C", work: "#B5762B", sport: "#2E8B57", other: "#7C6FA6", liked: "#C2410C" };
  M.kindOf = function (s) { return s.home ? "home" : s.work ? "work" : s.sport ? "sport" : "other"; };

  /* the list beside the map (also used without a map): stays and trips in time order */
  M.listHtml = function (day, o) {
    o = o || {}; var rows = [];
    day.stays.forEach(function (s, i) { rows.push({ t: s.startMs, h: '<li class="dm-st k-' + M.kindOf(s) + '" data-pk="s' + i + '" tabindex="0" role="button" aria-label="' + esc("Stay " + (i + 1) + ": " + s.name + ", " + s.from + " to " + s.to + ", " + dur(s.minutes)) + '"><b class="n">' + (i + 1) + '</b><span class="nm">' + esc(s.name) + (s.sport ? ' <span class="cat">sport' + (s.workout ? " · " + esc(s.workout) : "") + "</span>" : "") + (s.liked ? ' <span class="star" title="a place you like" aria-label="a place you like">★</span>' : "") + '</span><span class="tm">' + esc(s.from + "–" + s.to) + " · " + dur(s.minutes) + "</span>" +
      (!s.liked && o.canLike ? '<button type="button" class="like" data-like="' + i + '" aria-label="' + esc("Save " + s.name + " as a place you like") + '" title="Save as a place you like">☆</button>' : "") + "</li>" }); });
    day.trips.forEach(function (t, i) { var m = M.mode(t.mode); rows.push({ t: t.startMs, h: '<li class="dm-tr" data-pk="t' + i + '" tabindex="0" role="button" style="--mc:' + m.c + '" aria-label="' + esc("Trip by " + m.label + ", " + t.from + " to " + t.to + ", " + dur(t.minutes)) + '"><span class="ic">' + M.icon(t.mode, 16) + '</span><span class="nm">' + esc(m.label) + (t.distance_m ? " · " + String(Math.round(t.distance_m / 100) / 10).replace(".", ",") + " km" : "") + '</span><span class="tm">' + esc(t.from + "–" + t.to) + " · " + dur(t.minutes) + "</span></li>" }); });
    // V2.9.9: no location data for a stretch: said in its place in the list, never filled with the last known place
    (day.gaps || []).forEach(function (g) { rows.push({ t: Date.parse(g.start), h: '<li class="dm-gap"><span>No location data</span><small>' + esc(g.from + "–" + g.to + " · " + dur(g.minutes)) + "</small></li>" }); });
    rows.sort(function (a, b) { return a.t - b.t; });
    return '<ol class="dm-list" aria-label="Stays and trips in order">' + rows.map(function (r) { return r.h; }).join("") + "</ol>";
  };

  /* mount(el, { day, pings, places, theme, onPick(pk), onLike(i) }) → { highlight, dot, fit, destroy, key } */
  M.mount = function (el, o) {
    var L = window.L; o = o || {};
    if (!L) { el.innerHTML = '<p class="dm-none">The map could not load (no map library). The list shows the day.</p>'; return null; }
    var mapEl = document.createElement("div"); mapEl.className = "dm-map"; mapEl.setAttribute("role", "region"); mapEl.setAttribute("aria-label", "Map of the day: the path, the stays (numbered) and Home and Work");
    el.appendChild(mapEl);
    var touch = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
    var map = L.map(mapEl, { zoomControl: true, attributionControl: true, scrollWheelZoom: false, dragging: !touch, tap: false, zoomSnap: 0.25 });
    var base = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/" + (o.theme === "dark" ? "World_Dark_Gray" : "World_Light_Gray");
    L.tileLayer(base + "_Base/MapServer/tile/{z}/{y}/{x}", { maxNativeZoom: 16, maxZoom: 19, attribution: "Tiles &copy; Esri, HERE, Garmin, &copy; OpenStreetMap contributors" }).addTo(map);
    var lp = map.createPane("dmLabels"); lp.style.zIndex = 350; lp.style.pointerEvents = "none";   // place names above the tiles, under the path
    L.tileLayer(base + "_Reference/MapServer/tile/{z}/{y}/{x}", { maxNativeZoom: 16, maxZoom: 19, pane: "dmLabels", opacity: 0.85 }).addTo(map);
    // phones: one finger scrolls the page, two fingers pan and zoom
    var hint = null;
    if (touch) {
      hint = document.createElement("div"); hint.className = "dm-hint"; hint.textContent = "Use two fingers to move the map"; hint.hidden = true; mapEl.appendChild(hint);
      mapEl.addEventListener("touchstart", function (e) { if (e.touches.length >= 2) { map.dragging.enable(); hint.hidden = true; } else { map.dragging.disable(); hint.hidden = false; clearTimeout(hint._t); hint._t = setTimeout(function () { hint.hidden = true; }, 1200); } }, { passive: true });
      mapEl.addEventListener("touchend", function (e) { if (e.touches.length < 2) map.dragging.disable(); }, { passive: true });
    }
    var day = o.day, pings = (o.pings || []).map(function (p) { return { t: new Date(p.recorded_at).getTime(), lat: +p.lat, lng: +p.lng }; }).sort(function (a, b) { return a.t - b.t; });
    var feats = {}, bounds = [];
    // the path: points between each trip's start and end, coloured by its mode; a straight dashed line without points
    day.trips.forEach(function (t, i) {
      var m = M.mode(t.mode), seg = pings.filter(function (p) { return p.t >= t.startMs - 60000 && p.t <= t.endMs + 60000; }).map(function (p) { return [p.lat, p.lng]; });
      if (seg.length < 2 && t.a && t.b) seg = [[t.a.lat, t.a.lng], [t.b.lat, t.b.lng]];
      if (seg.length < 2) return;
      var halo = L.polyline(seg, { color: o.theme === "dark" ? "#16191D" : "#FBF9F4", weight: 7, opacity: 0.85, interactive: false }).addTo(map);
      var line = L.polyline(seg, { color: m.c, weight: 3.5, opacity: 0.95, dashArray: m.dash || null, lineCap: "round" }).addTo(map);
      line.bindTooltip(esc(m.label + " · " + t.from + "–" + t.to + " · " + dur(t.minutes)), { sticky: true });
      line.on("click", function () { if (o.onPick) o.onPick("t" + i); }); line.on("mouseover", function () { if (o.onHover) o.onHover("t" + i); });
      feats["t" + i] = { kind: "trip", layer: line, halo: halo, base: { weight: 3.5 } }; seg.forEach(function (x) { bounds.push(x); });
    });
    // the stays: numbered circles sized by how long
    day.stays.forEach(function (s, i) {
      var k = M.kindOf(s), r = Math.max(7, Math.min(22, 5 + Math.sqrt(Math.max(1, s.minutes)) * 0.9)), col = s.liked ? M.PLACE.liked : M.PLACE[k];
      var c = L.circleMarker([s.lat, s.lng], { radius: r, color: o.theme === "dark" ? "#16191D" : "#FFFFFF", weight: 2, fillColor: col, fillOpacity: 0.85 }).addTo(map);
      var lab = L.marker([s.lat, s.lng], { interactive: false, keyboard: false, icon: L.divIcon({ className: "dm-num", html: "<span>" + (i + 1) + "</span>", iconSize: [18, 18], iconAnchor: [9, 9] }) }).addTo(map);
      c.bindTooltip(esc((i + 1) + ". " + s.name + (s.liked ? " ★" : "") + " · " + s.from + "–" + s.to + " · " + dur(s.minutes)));
      c.on("click", function () { if (o.onPick) o.onPick("s" + i); }); c.on("mouseover", function () { if (o.onHover) o.onHover("s" + i); });
      feats["s" + i] = { kind: "stay", layer: c, lab: lab, base: { radius: r } }; bounds.push([s.lat, s.lng]);
    });
    // Home and Work as their own markers (when they are on this map)
    (o.places || []).forEach(function (p) {
      var k = p.category === "home" || /^(home|zuhause)$/i.test(p.name) ? "home" : p.category === "work" || (!p.category && /^(work|office|büro)$/i.test(p.name)) ? "work" : p.category === "sport" ? "sport" : null; if (!k) return;
      L.marker([p.lat, p.lng], { keyboard: false, icon: L.divIcon({ className: "dm-pin k-" + k, html: k === "home" ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11l8-6 8 6v8H4z"/></svg>' : k === "sport" ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10v4M6 8v8M18 8v8M21 10v4M6 12h12"/></svg>' : '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="8" width="14" height="11" rx="1.5"/><path d="M9 8V6h6v2"/></svg>', iconSize: [24, 24], iconAnchor: [12, 12] }), title: p.name }).bindTooltip(esc(p.name)).addTo(map);
    });
    pings.forEach(function (p) { if (!bounds.length) bounds.push([p.lat, p.lng]); });
    var dotM = null, sel = null;
    function fit() { if (bounds.length) map.fitBounds(L.latLngBounds(bounds).pad(0.12), { maxZoom: 16, animate: false }); }
    // the [ Fit day ] control
    var FitC = L.Control.extend({ options: { position: "topleft" }, onAdd: function () { var b = L.DomUtil.create("button", "dm-fit"); b.type = "button"; b.textContent = "Fit day"; b.setAttribute("aria-label", "Fit the map to the day"); L.DomEvent.disableClickPropagation(b); b.addEventListener("click", fit); return b; } });
    map.addControl(new FitC());
    var gone = false; setTimeout(function () { if (gone || !mapEl.isConnected) return; map.invalidateSize(); fit(); }, 0);
    fit();
    return {
      map: map, el: mapEl, fit: fit,
      highlight: function (pk) {
        if (sel && feats[sel]) { var f0 = feats[sel]; if (f0.kind === "stay") f0.layer.setStyle({ radius: f0.base.radius, weight: 2 }); else f0.layer.setStyle({ weight: f0.base.weight }); }
        sel = pk && feats[pk] ? pk : null; if (!sel) return;
        var f = feats[sel]; if (f.kind === "stay") { f.layer.setStyle({ radius: f.base.radius + 4, weight: 4 }); f.layer.bringToFront(); } else { f.layer.setStyle({ weight: 7 }); f.layer.bringToFront(); }
      },
      focus: function (pk) { var f = feats[pk]; if (!f) return; if (f.kind === "stay") map.panTo(f.layer.getLatLng()); else map.fitBounds(f.layer.getBounds().pad(0.3), { maxZoom: 16 }); },
      /* where the owner was at ms: the nearest point within 20 minutes, else the stay covering it */
      dot: function (ms) {
        var at = null;
        if (ms != null) {
          var best = null; pings.forEach(function (p) { var d = Math.abs(p.t - ms); if (d <= 20 * 60000 && (!best || d < best.d)) best = { d: d, p: p }; });
          if (best) at = [best.p.lat, best.p.lng]; else day.stays.forEach(function (s) { if (!at && ms >= s.startMs && ms <= s.endMs) at = [s.lat, s.lng]; });
        }
        if (!at) { if (dotM) { map.removeLayer(dotM); dotM = null; } return; }
        if (!dotM) dotM = L.circleMarker(at, { radius: 6, color: "#FFFFFF", weight: 2, fillColor: "#D9480F", fillOpacity: 1, interactive: false }).addTo(map); else dotM.setLatLng(at);
      },
      destroy: function () { gone = true; try { map.remove(); } catch (e) { /* gone */ } }
    };
  };
})();
