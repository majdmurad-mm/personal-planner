/* PPPlaces: where the owner was. Pure: rows in, stays / trips / days away out. No database, no DOM, no network.
   Used by the Day timeline (Places lane), the Life map (trips away from Berlin, monthly density), the Year matrix
   (Places view), Places and map, and the connector (get_day_places). Planner V2.3 (DECISIONS.md, "Location").

   SOURCES
     location_visits / location_trips: the Google Timeline import (and stays kept from live points before pruning).
     gps_pings: live points (app GPS, OwnTracks) and the imported points. A day that has imported visits uses them;
     any other day groups its pings into stays: 10+ minutes within 100 m. Gaps between stays are trips.
   NAMES, in order: a saved place within 150 m (Home, Work, Places and map) → a cached reverse-geocoded area
     (street or neighbourhood; the city is added when it is not the home city), its own ~100 m cell first, else the
     nearest cached name within 250 m (V2.7) → "Unknown place". The place-names edge function fills the cache
     server-side (OpenStreetMap reverse geocoding, cached in location_names, no coordinates in its logs).
   DAYS AWAY: "away" (the Year matrix's travelling) = a stay more than 50 km from Home that day; a trip is a run of away
     days with at least one day of 6+ hours that far, named by the city where most of the time was spent. "around" = a
     stay 2+ km from Home but not away; "home" = otherwise. Home is the home of that time: the last stay Google marked
     HOME / INFERRED_HOME, else the saved Home place (distances take the nearer of the two). A day without any location
     data is missing (never guessed).
   Times are Europe/Berlin. */
(function (g) {
  var P = {}, TZ = "Europe/Berlin";
  P.STAY_MIN = 10; P.STAY_RADIUS = 100; P.NAME_RADIUS = 150; P.NAME_NEAR = 250; P.MATCH_RADIUS = 75; P.AWAY_KM = 50; P.AWAY_HOURS = 6; P.AROUND_KM = 2;
  var dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
  var hmFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  P.MODES = {
    WALKING: { k: "walk", label: "walk", icon: "🚶" }, RUNNING: { k: "walk", label: "run", icon: "🏃" }, CYCLING: { k: "bike", label: "bike", icon: "🚲" },
    IN_SUBWAY: { k: "subway", label: "subway", icon: "🚇" }, IN_TRAIN: { k: "train", label: "train", icon: "🚆" }, IN_TRAM: { k: "tram", label: "tram", icon: "🚊" },
    IN_BUS: { k: "bus", label: "bus", icon: "🚌" }, IN_PASSENGER_VEHICLE: { k: "car", label: "car", icon: "🚗" }, IN_VEHICLE: { k: "car", label: "car", icon: "🚗" },
    FLYING: { k: "flight", label: "flight", icon: "✈️" }, IN_FERRY: { k: "ferry", label: "ferry", icon: "⛴️" }
  };
  P.mode = function (m) { return P.MODES[String(m || "").toUpperCase()] || { k: "move", label: "on the move", icon: "➜" }; };

  var rad = Math.PI / 180;
  P.dist = function (a1, o1, a2, o2) { if ([a1, o1, a2, o2].some(function (v) { return v == null || isNaN(v); })) return Infinity; var x = (o2 - o1) * rad * Math.cos(((+a1 + +a2) / 2) * rad), y = (a2 - a1) * rad; return Math.sqrt(x * x + y * y) * 6371000; };
  P.key = function (lat, lng) { return (+lat).toFixed(3) + "," + (+lng).toFixed(3); };
  P.ms = function (t) { return t instanceof Date ? t.getTime() : new Date(t).getTime(); };
  P.date = function (t) { return dayFmt.format(new Date(P.ms(t))); };
  P.hm = function (t) { return hmFmt.format(new Date(P.ms(t))); };
  P.addDays = function (d, n) { var x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  /* The UTC instant of Berlin midnight starting date d. */
  P.dayStart = function (d) {
    var guess = Date.parse(d + "T00:00:00Z");
    for (var off = -3; off <= 3; off++) { var t = guess - off * 3600000; if (P.date(t) === d && P.hm(t) === "00:00") return t; }
    return guess - 3600000;
  };
  P.minutesInto = function (t, d) { return (P.ms(t) - P.dayStart(d)) / 60000; };

  /* Saved places: the "Home" place (name Home / Zuhause), else null. */
  P.home = function (places) { return (places || []).filter(function (p) { return !p.archived_at && (p.category === "home" || /^(home|zuhause|zu hause)$/i.test(String(p.name || "").trim())); })[0] || null; };
  /* V2.5: a stay's category: the saved place's own (home, work, sport, café …) decides; Google's semantic_type is used
     only when no saved place is within 150 m (HOME / INFERRED_HOME → home, WORK / INFERRED_WORK → work). */
  P.CAT_WORD = { home: "home", work: "work", sport: "sport / workout", friends: "friends", shopping: "shopping", cafe: "café", restaurant: "restaurant", bar: "bar", club: "club", cinema: "cinema", park: "park", shop: "shop", viewpoint: "viewpoint", other: "other" };
  P.category = function (nm, semantic) {
    if (nm && nm.kind === "place") return nm.category || (/^(home|zuhause)$/i.test(nm.name) ? "home" : /^(work|office|büro)$/i.test(nm.name) ? "work" : null);
    if (/^(HOME|INFERRED_HOME)$/.test(semantic || "")) return "home";
    if (/^(WORK|INFERRED_WORK)$/.test(semantic || "")) return "work";
    return null;
  };

  /* Group points into stays (minMin+ minutes within radius m) and the trips between them. pts: [{recorded_at, lat, lng, source}] */
  P.group = function (pts, o) {
    o = o || {}; var minMs = (o.minMin || P.STAY_MIN) * 60000, R = o.radius || P.STAY_RADIUS;
    var s = (pts || []).filter(function (p) { return p && p.lat != null && p.lng != null; }).map(function (p) { return { t: P.ms(p.recorded_at), lat: +p.lat, lng: +p.lng, source: p.source || "gps" }; }).sort(function (a, b) { return a.t - b.t; });
    var stays = [], cur = null;
    var close = function () { if (cur && cur.end - cur.start >= minMs) stays.push(cur); cur = null; };
    s.forEach(function (p) {
      if (cur && P.dist(cur.lat, cur.lng, p.lat, p.lng) <= R) { cur.n++; cur.end = p.t; cur.lat += (p.lat - cur.lat) / cur.n; cur.lng += (p.lng - cur.lng) / cur.n; if (cur.sources.indexOf(p.source) < 0) cur.sources.push(p.source); return; }
      close(); cur = { start: p.t, end: p.t, lat: p.lat, lng: p.lng, n: 1, sources: [p.source] };
    });
    close();
    var trips = [];
    for (var i = 1; i < stays.length; i++) {
      var a = stays[i - 1], b = stays[i]; if (b.start <= a.end) continue;
      var d = 0, prev = null;
      s.forEach(function (p) { if (p.t < a.end || p.t > b.start) return; if (prev) d += P.dist(prev.lat, prev.lng, p.lat, p.lng); prev = p; });
      trips.push({ start: a.end, end: b.start, from: { lat: a.lat, lng: a.lng }, to: { lat: b.lat, lng: b.lng }, distance_m: Math.round(d || P.dist(a.lat, a.lng, b.lat, b.lng)), mode: null, source: a.sources[0] });
    }
    return { stays: stays.map(function (x) { return { start: x.start, end: x.end, lat: x.lat, lng: x.lng, points: x.n, source: x.sources.join(", ") }; }), trips: trips };
  };

  /* Name a spot. names: [location_names rows] (or a map key → row). */
  P.name = function (lat, lng, places, names, o) {
    o = o || {}; var best = null, bd = Infinity;
    (places || []).forEach(function (p) { if (p.archived_at || p.lat == null) return; var d = P.dist(lat, lng, p.lat, p.lng); if (d <= P.NAME_RADIUS && d < bd) { bd = d; best = p; } });
    if (best) return { name: best.name, kind: "place", place_id: best.id || null, liked: !!best.liked && best.status !== "want_to_go", want: best.status === "want_to_go", category: best.category || null };
    var map = names && !Array.isArray(names) ? names : null, k = P.key(lat, lng), n = map ? map[k] : (names || []).filter(function (r) { return r.key === k; })[0];
    // V2.7: no name for this ~100 m cell: the nearest cached name within 250 m (a street or venue next door)
    if (!n || !(n.name || n.area || n.city)) { var nb = null, nd = P.NAME_NEAR; (map ? Object.keys(map).map(function (x) { return map[x]; }) : (names || [])).forEach(function (r) { if (!r || r.lat == null || !(r.name || r.area || r.city)) return; var dd = P.dist(lat, lng, +r.lat, +r.lng); if (dd <= nd) { nd = dd; nb = r; } }); if (nb) n = nb; }
    if (n && (n.name || n.area || n.city)) {
      var homeCity = o.homeCity || "Berlin", local = n.name || n.area || n.city;
      var label = n.city && n.city !== homeCity && local !== n.city ? local + ", " + n.city : local;
      return { name: label, kind: "area", city: n.city || null, country: n.country || null, country_code: n.country_code || null };
    }
    return { name: "Unknown place", kind: "unknown", key: k };
  };
  P.namesMap = function (rows) { var m = {}; (rows || []).forEach(function (r) { m[r.key] = r; }); return m; };

  /* A Nominatim reverse (jsonv2, addressdetails) answer → a location_names row (without user_id). */
  P.fromNominatim = function (lat, lng, j) {
    var a = (j && j.address) || {};
    var street = a.road || a.pedestrian || a.footway || a.square || null, area = a.neighbourhood || a.quarter || a.suburb || a.city_district || a.village || a.hamlet || null;
    var city = a.city || a.town || a.village || a.municipality || a.county || a.state || null;
    return { key: P.key(lat, lng), lat: +(+lat).toFixed(3), lng: +(+lng).toFixed(3), name: street || area || (j && j.name) || null, area: area, city: city, country: a.country || null, country_code: a.country_code ? String(a.country_code).toUpperCase() : null };
  };
  /* V2.7: Photon (photon.komoot.io, OpenStreetMap data, no key) answers when Nominatim refuses a server (it blocks some
     cloud addresses with HTTP 403). The same row shape as fromNominatim. */
  P.photonReverseUrl = function (lat, lng) { return "https://photon.komoot.io/reverse?lang=en&lat=" + (+lat).toFixed(4) + "&lon=" + (+lng).toFixed(4); };
  P.fromPhoton = function (lat, lng, j) {
    var f = j && j.features && j.features[0], a = (f && f.properties) || {};
    var venue = a.osm_key && a.osm_key !== "place" && a.osm_key !== "highway" && a.osm_key !== "building" ? a.name : null;
    var street = a.street || (a.osm_key === "highway" ? a.name : null), area = a.district || a.locality || a.suburb || null, city = a.city || a.town || a.village || a.county || a.state || null;
    return { key: P.key(lat, lng), lat: +(+lat).toFixed(3), lng: +(+lng).toFixed(3), name: venue || street || area || null, area: area, city: city, country: a.country || null, country_code: a.countrycode ? String(a.countrycode).toUpperCase() : null };
  };
  P.reverseUrl = function (lat, lng) { return "https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&zoom=17&accept-language=en&lat=" + (+lat).toFixed(4) + "&lon=" + (+lng).toFixed(4); };

  var clipTo = function (x, a, b) { var s = Math.max(x.start, a), e = Math.min(x.end, b); return e > s ? { s: s, e: e } : null; };

  /* The places of one day. raw: { visits, trips, pings, places, names }. Window: from the previous evening (from)
     to the end of the day. Returns { stays, trips, source: "import" | "live" | null }. */
  P.day = function (d, raw, o) {
    o = o || {}; raw = raw || {};
    var a = o.from != null ? o.from : P.dayStart(d), b = P.dayStart(P.addDays(d, 1)), names = Array.isArray(raw.names) ? P.namesMap(raw.names) : (raw.names || {});
    var vis = (raw.visits || []).filter(function (v) { return !v.archived_at; }).map(function (v) { return { start: P.ms(v.start_time), end: P.ms(v.end_time), lat: +v.lat, lng: +v.lng, source: v.source || "import", semantic: v.semantic_type || null }; }).filter(function (v) { return clipTo(v, a, b); });
    var trp = (raw.trips || []).filter(function (t) { return !t.archived_at; }).map(function (t) { return { start: P.ms(t.start_time), end: P.ms(t.end_time), from: { lat: t.start_lat, lng: t.start_lng }, to: { lat: t.end_lat, lng: t.end_lng }, distance_m: t.distance_m, mode: t.mode, source: t.source || "import" }; }).filter(function (t) { return clipTo(t, a, b); });
    var src = vis.length ? "import" : null;
    if (!vis.length) {
      var pts = (raw.pings || []).filter(function (p) { var t = P.ms(p.recorded_at); return t >= a - 3600000 && t <= b; });
      var gr = P.group(pts); vis = gr.stays.filter(function (v) { return clipTo(v, a, b); }); trp = gr.trips.filter(function (t) { return clipTo(t, a, b); });
      if (vis.length || trp.length) src = "live";
    }
    var home = P.home(raw.places);
    var stays = vis.sort(function (x, y) { return x.start - y.start; }).map(function (v) {
      var c = clipTo(v, a, b), nm = P.name(v.lat, v.lng, raw.places, names, o);
      // times and length within this day's window (a stay that began days ago shows from the start of the window)
      return { startMs: v.start, endMs: v.end, start: new Date(c.s).toISOString(), end: new Date(c.e).toISOString(), from: P.hm(c.s), to: P.hm(c.e), startMin: Math.round((c.s - P.dayStart(d)) / 60000), endMin: Math.round((c.e - P.dayStart(d)) / 60000), minutes: Math.round((c.e - c.s) / 60000), total_minutes: Math.round((v.end - v.start) / 60000),
        lat: v.lat, lng: v.lng, name: nm.name, kind: nm.kind, place_id: nm.place_id || null, liked: !!nm.liked, category: P.category(nm, v.semantic), home: P.category(nm, v.semantic) === "home", work: P.category(nm, v.semantic) === "work", sport: P.category(nm, v.semantic) === "sport", key: P.key(v.lat, v.lng), source: v.source, km_from_home: home ? Math.round(P.dist(home.lat, home.lng, v.lat, v.lng) / 100) / 10 : null };
    });
    var trips = trp.sort(function (x, y) { return x.start - y.start; }).map(function (t) {
      var c = clipTo(t, a, b), m = P.mode(t.mode);
      return { start: new Date(c.s).toISOString(), end: new Date(c.e).toISOString(), from: P.hm(t.start), to: P.hm(t.end), startMin: Math.round((c.s - P.dayStart(d)) / 60000), endMin: Math.round((c.e - P.dayStart(d)) / 60000), minutes: Math.round((t.end - t.start) / 60000),
        mode: m.k, modeLabel: m.label, icon: m.icon, distance_m: t.distance_m == null ? null : Math.round(t.distance_m), source: t.source,
        a: t.from && t.from.lat != null ? { lat: +t.from.lat, lng: +t.from.lng } : null, b: t.to && t.to.lat != null ? { lat: +t.to.lat, lng: +t.to.lng } : null, startMs: t.start, endMs: t.end };
    });
    return { date: d, stays: stays, trips: trips, source: src };
  };

  /* Which spots of a day still need a reverse lookup (not near a saved place, not cached). */
  P.missing = function (stays, places, names) {
    var m = Array.isArray(names) ? P.namesMap(names) : (names || {}), out = {};
    (stays || []).forEach(function (s) { var n = P.name(s.lat, s.lng, places, m); if (n.kind === "unknown") out[n.key] = { lat: s.lat, lng: s.lng, key: n.key }; });
    return Object.keys(out).map(function (k) { return out[k]; });
  };

  /* Per-day state across a range: { "YYYY-MM-DD": { state: home|around|away, awayHours, maxKm, far: {lat,lng,hours} } }.
     raw: { visits, pings, places }. Pings are only used on days without visits. */
  P.days = function (raw, o) {
    o = o || {}; raw = raw || {};
    var home = P.home(raw.places); if (!home) return { home: null, days: {} };
    var segs = (raw.visits || []).filter(function (v) { return !v.archived_at; }).map(function (v) { return { start: P.ms(v.start_time), end: P.ms(v.end_time), lat: +v.lat, lng: +v.lng, home: /^(HOME|INFERRED_HOME)$/.test(v.semantic_type || "") }; });
    // Home moves: Google marks the stays at home (HOME, INFERRED_HOME). A day's home is the last such stay up to that
    // day (the first one before it), else the saved Home place. So a day at the old flat is "home", not "around".
    var homes = segs.filter(function (s) { return s.home; }).sort(function (a, b) { return a.start - b.start; });
    var homeAt = function (t) { var h = null; for (var i = 0; i < homes.length; i++) { if (homes[i].start <= t) h = homes[i]; else break; } h = h || homes[0]; return h ? { lat: h.lat, lng: h.lng } : home; };
    var visDays = {}; segs.forEach(function (s) { for (var d = P.date(s.start); d <= P.date(s.end); d = P.addDays(d, 1)) visDays[d] = 1; });
    var livePts = (raw.pings || []).filter(function (p) { return !visDays[P.date(p.recorded_at)] && p.source !== "import"; });
    segs = segs.concat(P.group(livePts).stays);
    var days = {};
    segs.forEach(function (s) {
      var hh = homeAt(s.start), km = Math.min(P.dist(hh.lat, hh.lng, s.lat, s.lng), P.dist(home.lat, home.lng, s.lat, s.lng)) / 1000;
      for (var d = P.date(s.start); d <= P.date(s.end); d = P.addDays(d, 1)) {
        var c = clipTo(s, P.dayStart(d), P.dayStart(P.addDays(d, 1))); if (!c) continue;
        var x = days[d] || (days[d] = { awayHours: 0, maxKm: 0, far: {} }), h = (c.e - c.s) / 3600000;
        if (km > x.maxKm) x.maxKm = km;
        if (km > P.AWAY_KM) { x.awayHours += h; var k = P.key(s.lat, s.lng); (x.far[k] || (x.far[k] = { lat: s.lat, lng: s.lng, hours: 0 })).hours += h; }
      }
    });
    Object.keys(days).forEach(function (d) {
      var x = days[d], best = null; Object.keys(x.far).forEach(function (k) { if (!best || x.far[k].hours > best.hours) best = x.far[k]; });
      // away = any stay more than 50 km from Home (the Year matrix's "travelling"); long = 6+ hours of it, which is
      // what makes a trip (the day you leave and the day you come back join it, see tripsAway)
      x.long = x.awayHours >= P.AWAY_HOURS;
      x.state = x.maxKm > P.AWAY_KM ? "away" : x.maxKm >= P.AROUND_KM ? "around" : "home";
      x.far = best; x.awayHours = Math.round(x.awayHours * 10) / 10; x.maxKm = Math.round(x.maxKm * 10) / 10;
    });
    return { home: home, days: days };
  };

  P.range = function (a, b) {
    var ya = a.slice(0, 4), yb = b.slice(0, 4), ma = MON[+a.slice(5, 7) - 1], mb = MON[+b.slice(5, 7) - 1], da = +a.slice(8, 10), db = +b.slice(8, 10);
    if (a === b) return da + " " + ma + " " + ya;
    if (ya !== yb) return da + " " + ma + " " + ya + " – " + db + " " + mb + " " + yb;
    if (ma !== mb) return da + " " + ma + " – " + db + " " + mb + " " + yb;
    return da + "–" + db + " " + ma + " " + ya;
  };

  /* A trip's stable id for milestones.legacy_id (a uuid column): built from its first day, so the same trip is found
     again on every visit and an archived (dismissed) one is never added twice. 2026-01-15 → 7a1b0000-0000-4000-8000-000020260115 */
  P.tripId = function (start) { return "7a1b0000-0000-4000-8000-" + ("000000000000" + String(start).replace(/-/g, "")).slice(-12); };
  /* Trips away: runs of consecutive away days. names: location_names rows or map (for the city). */
  P.tripsAway = function (dayMap, names, o) {
    o = o || {}; var m = Array.isArray(names) ? P.namesMap(names) : (names || {}), homeCC = o.homeCountry || "DE";
    var ds = Object.keys(dayMap || {}).filter(function (d) { return dayMap[d].state === "away"; }).sort(), out = [], run = null;
    var flush = function () {
      if (!run || !run.long) { run = null; return; }   // a run of day trips with no 6-hour day is not a trip
      var tally = {}, top = null;
      run.spots.forEach(function (s) { var n = m[P.key(s.lat, s.lng)], city = n ? (n.city || n.area || n.name) : null, k = city || P.key(s.lat, s.lng); var t = tally[k] || (tally[k] = { city: city, country: n ? n.country : null, cc: n ? n.country_code : null, hours: 0, lat: s.lat, lng: s.lng }); t.hours += s.hours; });
      Object.keys(tally).forEach(function (k) { if (!top || tally[k].hours > top.hours) top = tally[k]; });
      var days = Math.round((Date.parse(run.end) - Date.parse(run.start)) / 86400000) + 1, abroad = !!(top.cc && top.cc !== homeCC);
      var place = top.city ? (abroad && top.country && top.country !== top.city ? top.city + ", " + top.country : top.city) : null;
      out.push({ start: run.start, end: run.end, days: days, city: top.city, country: top.country, country_code: top.cc, abroad: abroad, lat: top.lat, lng: top.lng, key: P.key(top.lat, top.lng), named: !!place,
        title: (place || "Away from home") + ", " + P.range(run.start, run.end), importance: days >= 3 || abroad ? "medium" : "small", legacy_id: P.tripId(run.start) });
      run = null;
    };
    ds.forEach(function (d) {
      var x = dayMap[d];
      if (run && P.addDays(run.end, 1) === d) { run.end = d; run.long = run.long || x.long; if (x.far) run.spots.push(x.far); return; }
      flush(); run = { start: d, end: d, long: x.long, spots: x.far ? [x.far] : [] };
    });
    flush();
    return out;
  };

  /* V2.4: the places I've been: stays clustered within 150 m; a spot stopped at more than once is a known place, named
     like any stay (saved place, else the cached area). [{ key, lat, lng, name, kind, visits, first, last, hours, liked }],
     most visited first. Optional from/to (dates) limit the stays counted. */
  P.known = function (visits, places, names, o) {
    o = o || {}; var map = Array.isArray(names) ? P.namesMap(names) : (names || {}), cl = [], byPlace = {};
    var saved = (places || []).filter(function (p) { return !p.archived_at && p.lat != null && p.lng != null; });
    (visits || []).forEach(function (v) {
      if (v.archived_at) return; var d = P.date(v.start_time); if ((o.from && d < o.from) || (o.to && d > o.to)) return;
      var lat = +v.lat, lng = +v.lng, h = Math.max(0, (P.ms(v.end_time) - P.ms(v.start_time)) / 3600000), c = null;
      // V2.7: a stay within 75 m of a saved place belongs to that place (the nearest), wherever the other stays drift
      var sp = null, sd = P.MATCH_RADIUS; saved.forEach(function (p) { var dd = P.dist(lat, lng, +p.lat, +p.lng); if (dd <= sd) { sd = dd; sp = p; } });
      if (sp) { var pk = sp.id || sp.name; c = byPlace[pk]; if (!c) { c = byPlace[pk] = { lat: +sp.lat, lng: +sp.lng, n: 0, hours: 0, first: d, last: d, homeN: 0, homeLast: null, fixed: true }; cl.push(c); } }
      else for (var i = 0; i < cl.length; i++) if (!cl[i].fixed && P.dist(cl[i].lat, cl[i].lng, lat, lng) <= P.NAME_RADIUS) { c = cl[i]; break; }
      if (!c) { c = { lat: lat, lng: lng, n: 0, hours: 0, first: d, last: d, homeN: 0, homeLast: null }; cl.push(c); }
      c.n++; c.hours += h; if (d < c.first) c.first = d; if (d > c.last) c.last = d;
      if (/^(HOME|INFERRED_HOME)$/.test(v.semantic_type || "")) { c.homeN++; if (!c.homeLast || d > c.homeLast) c.homeLast = d; }
      if (!c.fixed) { c.lat += (lat - c.lat) / c.n; c.lng += (lng - c.lng) / c.n; }   // the middle of its visits names it (a saved place keeps its own point)
    });
    var MONS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], my = function (d) { return MONS[+d.slice(5, 7) - 1] + " " + d.slice(0, 4); };
    var rows = cl.map(function (c) {
      var nm = P.name(c.lat, c.lng, places, map, o), r = { key: P.key(c.lat, c.lng), lat: c.lat, lng: c.lng, name: nm.name, kind: nm.kind, place_id: nm.place_id || null, liked: !!nm.liked, visits: c.n, first: c.first, last: c.last, hours: c.hours, homeN: c.homeN, homeLast: c.homeLast };
      // V2.7: a home before the saved Home (Google marked most stays there as home): "Former home · <street>, until <month>"
      if (nm.kind !== "place" && c.homeN >= 5 && c.homeN >= c.n / 2) { r.formerHome = true; r.name = "Former home" + (nm.kind === "area" ? " · " + nm.name : "") + " (until " + my(c.homeLast) + ")"; r.kind = "home"; }
      return r;
    });
    // V2.7: two clusters that both fall in the same saved place (the stays drift around it) are one row, not two
    var bySaved = {}, out = [];
    rows.forEach(function (r) { var k = r.kind === "place" ? r.place_id || "n:" + r.name : null; if (!k) { out.push(r); return; } var m = bySaved[k]; if (!m) { bySaved[k] = r; out.push(r); return; }
      var t = m.visits + r.visits; m.lat = (m.lat * m.visits + r.lat * r.visits) / t; m.lng = (m.lng * m.visits + r.lng * r.visits) / t; m.visits = t; m.hours += r.hours; if (r.first < m.first) m.first = r.first; if (r.last > m.last) m.last = r.last; });
    return out.filter(function (r) { return r.visits > (o.min || 1); }).map(function (r) { r.hours = Math.round(r.hours * 10) / 10; delete r.homeN; delete r.homeLast; return r; }).sort(function (a, b) { return b.visits - a.visits || b.hours - a.hours; });
  };
  /* Hours per saved place per week or month: { rows: [{ place, periods: { "2026-W48" | "2026-11": hours } }] }. */
  P.timeAt = function (visits, places, by, o) {
    o = o || {}; var out = {};
    var per = function (d) { if (by === "month") return d.slice(0, 7); var x = new Date(d + "T12:00:00Z"), day = (x.getUTCDay() + 6) % 7; x.setUTCDate(x.getUTCDate() - day + 3); var y = x.getUTCFullYear(), w1 = new Date(Date.UTC(y, 0, 4)); return y + "-W" + ("0" + (1 + Math.round(((x - w1) / 86400000 - 3 + ((w1.getUTCDay() + 6) % 7)) / 7))).slice(-2); };
    (visits || []).forEach(function (v) {
      if (v.archived_at) return; var d = P.date(v.start_time); if ((o.from && d < o.from) || (o.to && d > o.to)) return;
      var nm = P.name(+v.lat, +v.lng, places, {}, o); if (nm.kind !== "place") return;
      var r = out[nm.name] || (out[nm.name] = { place: nm.name, liked: !!nm.liked, total: 0, periods: {} }), h = Math.max(0, (P.ms(v.end_time) - P.ms(v.start_time)) / 3600000), k = per(d);
      r.periods[k] = Math.round(((r.periods[k] || 0) + h) * 10) / 10; r.total += h;
    });
    return Object.keys(out).map(function (k) { out[k].total = Math.round(out[k].total * 10) / 10; return out[k]; }).sort(function (a, b) { return b.total - a.total; });
  };
  /* V2.4: the Home tile's place line for the week: "away: <city>, 2 nights" (or "away now: …") when this week had a
     trip, else "this week: mostly Berlin". null without data. */
  P.weekLine = function (loc, today, o) {
    o = o || {}; if (!loc) return null;
    var D = P.days(loc), days = D.days; if (!D.home) return null;
    var x = new Date(today + "T12:00:00Z"), mon = P.addDays(today, -((x.getUTCDay() + 6) % 7)), wk = {}, any = false;
    for (var d = mon; d <= today; d = P.addDays(d, 1)) if (days[d]) { wk[d] = days[d]; any = true; }
    if (!any) return null;
    var trips = P.tripsAway(wk, loc.names || [], o);
    if (trips.length) { var t = trips[trips.length - 1], nights = Math.max(0, t.days - 1), where = t.city || "away from home"; return (t.end >= today ? "away now: " : "away: ") + where + (nights ? ", " + nights + (nights === 1 ? " night" : " nights") : ""); }
    return "this week: mostly " + (o.homeCity || "Berlin");
  };
  /* Per month, how many distinct spots (about 100 m) had a stay: { "YYYY-MM": n }. */
  P.monthDensity = function (visits, pings) {
    var m = {}, add = function (t, lat, lng) { var k = P.date(t).slice(0, 7); (m[k] || (m[k] = {}))[P.key(lat, lng)] = 1; };
    (visits || []).forEach(function (v) { if (!v.archived_at) add(v.start_time, v.lat, v.lng); });
    if (pings && pings.length) P.group(pings.filter(function (p) { return p.source !== "import"; })).stays.forEach(function (s) { add(s.start, s.lat, s.lng); });
    var out = {}; Object.keys(m).forEach(function (k) { out[k] = Object.keys(m[k]).length; }); return out;
  };

  g.PPPlaces = P;
  if (typeof module !== "undefined" && module.exports) module.exports = P;
})(typeof globalThis !== "undefined" ? globalThis : this);
