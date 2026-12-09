/* PPPlaces: where the owner was. Pure: rows in, stays / trips / days away out. No database, no DOM, no network.
   Used by the Day timeline (Places lane), the Life map (trips away from Berlin, monthly density), the Year matrix
   (Places view), Places and map, and the connector (get_day_places). Planner V2.3 (DECISIONS.md, "Location").

   SOURCES
     location_visits / location_trips: the Google Timeline import (and stays kept from live points before pruning).
     gps_pings: live points (app GPS, OwnTracks) and the imported points. A day that has imported visits uses them;
     any other day groups its pings into stays: 10+ minutes within 100 m. Gaps between stays are trips.
     V2.9.6: a place now lasts until the next point (capped at 16 h), see P.group below; OwnTracks resends are one point.
     V2.9.1: on a day with imported visits, live points outside them are added too (never inside an imported stay or
     trip, so nothing is counted twice); source is then "import+live".
   NAMES, in order: a saved place within 150 m (Home, Work, Places and map) → a cached reverse-geocoded area
     (street or neighbourhood; the city is added when it is not the home city), its own ~100 m cell first, else the
     nearest cached name within 250 m (V2.7) → "Unknown place". The place-names edge function fills the cache
     server-side (OpenStreetMap reverse geocoding, cached in location_names, no coordinates in its logs).
   V2.9.1 PLACES LIST (P.known): a stay within 120 m of a saved home (category home, or "home" in its name) belongs to
     that home (other saved places: 75 m); clusters with the same name within 150 m are one row, and far-apart ones get
     their district as a qualifier ("Main Street (North)"); passing points (motorways, trunk roads, rail lines, tunnels:
     from the geocoder's class, or the name) are travel, not places, and are left out of the list unless asked for.
   V2.9.3 MERGED PLACES (place tool, action merge): a saved place can take in an auto place (a cluster of stays, e.g.
     the street outside an old flat) or another saved place. points_of_interest.merged_from keeps what it took in:
       { kind: "cluster", name, keys: [the ~100 m cells of its stays], visits, hours, at }
       { kind: "place", id, name, lat, lng, home, visits, hours, at }   (the absorbed place itself is archived)
     A stay in a cell of a merged cluster belongs to that saved place before any distance rule (also future stays there);
     an absorbed saved place keeps its old reach (120 m for a home, else 75 m; 150 m for naming) for the place that took
     it in. P.placeAt is the one rule for "which saved place is this stay at"; P.name, P.known and P.timeAt use it.
   DAYS AWAY: "away" (the Year matrix's travelling) = a stay more than 50 km from Home that day; a trip is a run of away
     days with at least one day of 6+ hours that far, named by the city where most of the time was spent. "around" = a
     stay 2+ km from Home but not away; "home" = otherwise. Home is the home of that time: the last stay Google marked
     HOME / INFERRED_HOME, else the saved Home place (distances take the nearer of the two). A day without any location
     data is missing (never guessed).
   Times are Europe/Berlin. */
(function (g) {
  var P = {}, TZ = "Europe/Berlin";
  P.STAY_MIN = 10; P.STAY_RADIUS = 100; P.NAME_RADIUS = 150; P.NAME_NEAR = 250; P.MATCH_RADIUS = 75; P.HOME_RADIUS = 120; P.SAME_NAME_M = 150; P.AWAY_KM = 50; P.AWAY_HOURS = 6; P.AROUND_KM = 2;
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

  /* Group points into stays and the trips between them. pts: [{recorded_at, lat, lng, source, last_seen_at?}]
     V2.9.6 (sparse live points, DECISIONS "OwnTracks stays"): OwnTracks in Significant mode only takes a new fix when
     the phone moves, and resends the last fix (same time) while it stays; the receiver keeps one row per fix and moves
     its last_seen_at forward on each resend. So a fix means "there until the next fix says otherwise":
       - consecutive fixes within 100 m are one cluster; it is confirmed up to its last fix or resend (last_seen_at);
       - a cluster lasts until the next cluster's first fix (a fix more than 100 m away starts a trip at its time), but
         never more than 16 hours (P.CAP_H) past its last confirmation: a dead phone does not make a stay last forever,
         and the time after the cap is unknown (o.unknown lists those gaps);
       - the last cluster runs until o.now (default: now), with the same cap;
       - a cluster lasting 10+ minutes is a stay; shorter ones (fixes taken on the move) belong to the trip.
     Imported points (source import) have no resends; the same rules apply (their days normally use imported stays). */
  /* V2.9.9 (DECISIONS "Honest location"): a phone that takes no new fix keeps resending its last one, also after it has
     moved (on 8 Dec a resent home fix read as "Home 00:00–19:19" while the owner was at the gym). So a resend no longer
     proves presence: a cluster of fixes is a stay from its first fix to its last fix, plus P.LIVE_GRACE_MIN (60 minutes)
     after the last fix when nothing follows sooner; the time after that is unknown, shown as "no location data". Two fixes
     at the same place more than the grace apart are two stays with unknown time between (the owner may have left). Pass
     o.capH to get the old rule back (until the next fix, at most capH hours after the last resend). */
  P.CAP_H = 16;
  P.LIVE_GRACE_MIN = 60;
  P.group = function (pts, o) {
    o = o || {}; var minMs = (o.minMin || P.STAY_MIN) * 60000, R = o.radius || P.STAY_RADIUS, oldRule = o.capH != null, cap = oldRule ? o.capH * 3600000 : (o.graceMin || P.LIVE_GRACE_MIN) * 60000, now = o.now != null ? P.ms(o.now) : Date.now();
    var s = (pts || []).filter(function (p) { return p && p.lat != null && p.lng != null && p.recorded_at; }).map(function (p) {
      var t = P.ms(p.recorded_at), seen = p.source !== "import" && p.last_seen_at ? P.ms(p.last_seen_at) : t;
      return { t: t, seen: isFinite(seen) && seen > t ? seen : t, lat: +p.lat, lng: +p.lng, source: p.source || "gps" };
    }).filter(function (p) { return isFinite(p.t); }).sort(function (a, b) { return a.t - b.t; });
    var cl = [], cur = null;
    s.forEach(function (p) {
      if (cur && P.dist(cur.lat, cur.lng, p.lat, p.lng) <= R && (oldRule || p.t - cur.last <= cap)) { cur.n++; cur.last = p.t; if (p.seen > cur.seen) cur.seen = p.seen; cur.lat += (p.lat - cur.lat) / cur.n; cur.lng += (p.lng - cur.lng) / cur.n; if (cur.sources.indexOf(p.source) < 0) cur.sources.push(p.source); cur.pts.push(p); return; }
      cur = { start: p.t, last: p.t, seen: p.seen, lat: p.lat, lng: p.lng, n: 1, sources: [p.source], pts: [p] }; cl.push(cur);
    });
    cl.forEach(function (c, i) {
      var conf = oldRule ? Math.max(c.last, c.seen) : c.last, lim = conf + cap, nx = cl[i + 1];
      if (nx) { c.end = Math.min(nx.start, lim); c.capped = nx.start > lim; }
      else { c.end = Math.min(Math.max(now, conf), lim); c.capped = now > lim; c.open = !c.capped; }
      c.confirmed = conf;
    });
    var stays = [], trips = [], unknown = [], prev = null, path = [];
    cl.forEach(function (c) {
      if (c.end - c.start >= minMs) {
        if (prev) {
          if (prev.capped) unknown.push({ start: prev.end, end: c.start });
          else {
            var d = 0, q = { lat: prev.lat, lng: prev.lng }; path.concat([{ lat: c.lat, lng: c.lng }]).forEach(function (x) { d += P.dist(q.lat, q.lng, x.lat, x.lng); q = x; });
            trips.push({ start: prev.end, end: Math.max(prev.end, c.start), from: { lat: prev.lat, lng: prev.lng }, to: { lat: c.lat, lng: c.lng }, distance_m: Math.round(d), mode: null, source: prev.sources[0] });
          }
        }
        stays.push(c); prev = c; path = [];
      } else if (prev) { c.pts.forEach(function (x) { path.push(x); }); if (c.capped) prev.capped = true; }
    });
    if (prev && prev.capped && !prev.open) unknown.push({ start: prev.end, end: null });
    return { stays: stays.map(function (x) { return { start: x.start, end: x.end, lat: x.lat, lng: x.lng, points: x.n, source: x.sources.join(", "), confirmed: x.confirmed, open: !!x.open }; }), trips: trips, unknown: unknown };
  };

  /* V2.9.6 (DECISIONS "Google export wins"): the spans an import covers: its stays and trips (source import, or any
     source that is not live). Live stays (grouped OwnTracks / app points, and location_visits kept from them, source
     live or owntracks-kept) only fill the time outside those spans (give or take 5 minutes); a live stay that overlaps
     an imported one is cut to the uncovered part, and a piece shorter than 10 minutes is dropped. */
  P.isLive = function (src) { var x = String(src || ""); return !/import/.test(x) && /live|owntracks|gps/.test(x); };
  P.importSpans = function (visits, trips) {
    var out = [];
    (visits || []).forEach(function (v) { if (!v || v.archived_at || P.isLive(v.source)) return; var a = P.ms(v.start_time != null ? v.start_time : v.start), b = P.ms(v.end_time != null ? v.end_time : v.end); if (b >= a) out.push({ start: a, end: b }); });
    (trips || []).forEach(function (t) { if (!t || t.archived_at || P.isLive(t.source)) return; var a = P.ms(t.start_time != null ? t.start_time : t.start), b = P.ms(t.end_time != null ? t.end_time : t.end); if (b >= a) out.push({ start: a, end: b }); });
    out.sort(function (x, y) { return x.start - y.start; });
    var m = []; out.forEach(function (x) { var l = m[m.length - 1]; if (l && x.start <= l.end + 600000) { if (x.end > l.end) l.end = x.end; } else m.push({ start: x.start, end: x.end }); });
    return m;
  };
  /* Cut [start, end] by the covered spans (padded 5 minutes): the uncovered pieces of 10+ minutes. */
  P.uncovered = function (start, end, spans, minMs) {
    var pieces = [{ s: start, e: end }], pad = 300000; minMs = minMs == null ? P.STAY_MIN * 60000 : minMs;
    (spans || []).forEach(function (c) {
      var a = c.start - pad, b = c.end + pad, next = [];
      pieces.forEach(function (x) { if (b <= x.s || a >= x.e) { next.push(x); return; } if (a > x.s) next.push({ s: x.s, e: a }); if (b < x.e) next.push({ s: b, e: x.e }); });
      pieces = next;
    });
    return pieces.filter(function (x) { return x.e - x.s >= minMs; });
  };
  /* Live stays outside the import, as visit rows { start_time, end_time, lat, lng, source: "live" } (ISO times).
     raw: { visits, trips, pings }; live location_visits rows count too, and are cut the same way. o.now as in P.group. */
  P.liveStays = function (raw, o) {
    raw = raw || {}; o = o || {};
    var spans = o.spans || P.importSpans(raw.visits, raw.trips), out = [];
    var add = function (a, b, lat, lng, extra) { P.uncovered(a, b, spans).forEach(function (x) { out.push(Object.assign({ start_time: new Date(x.s).toISOString(), end_time: new Date(x.e).toISOString(), lat: lat, lng: lng, source: "live" }, extra || {})); }); };
    (raw.visits || []).forEach(function (v) { if (!v || v.archived_at || !P.isLive(v.source)) return; add(P.ms(v.start_time), P.ms(v.end_time), +v.lat, +v.lng, { kept: true }); });
    var live = (raw.pings || []).filter(function (p) { return p && p.source !== "import"; });
    if (live.length) P.group(live, o).stays.forEach(function (st) { add(st.start, st.end, st.lat, st.lng, st.open ? { open: true } : null); });
    return out.sort(function (a, b) { return a.start_time < b.start_time ? -1 : 1; });
  };
  /* Every stay, one list: imported stays as they are, and the live stays outside them (P.liveStays). The Places list,
     visit counts, the partner-at-home rule, Saturdays and the Life timeline all read this. */
  P.allVisits = function (raw, o) {
    raw = raw || {};
    var imp = (raw.visits || []).filter(function (v) { return v && !v.archived_at && !P.isLive(v.source); });
    return imp.concat(P.liveStays(raw, o)).sort(function (a, b) { return P.ms(a.start_time) - P.ms(b.start_time); });
  };
  /* V2.9.6: live trips have no transport mode (only a Google import knows bus, train, U-Bahn or walk); never guessed. */
  P.UNKNOWN_MODE = { k: "unknown", label: "unknown", icon: "➜" };

  /* V2.9.3: what the live saved places took in (merged_from): { cells: { key: place }, alias: [{ lat, lng, home, place }] } */
  var mergeMemo = typeof WeakMap !== "undefined" ? new WeakMap() : null;
  P.merges = function (places) {
    var list = places || [], m = mergeMemo && mergeMemo.get(list);
    if (m && m.n === list.length) return m;
    m = { n: list.length, cells: {}, alias: [], any: false };
    list.forEach(function (p) {
      if (!p || p.archived_at || p.lat == null || !Array.isArray(p.merged_from)) return;
      p.merged_from.forEach(function (x) {
        if (!x) return;
        if (x.kind === "cluster") (x.keys || []).forEach(function (k) { if (!m.cells[k]) m.cells[k] = p; m.any = true; });
        else if (x.kind === "place" && x.lat != null && x.lng != null) { m.alias.push({ lat: +x.lat, lng: +x.lng, home: !!x.home, place: p }); m.any = true; }
      });
    });
    if (mergeMemo) mergeMemo.set(list, m);
    return m;
  };
  /* V2.9.3: the saved place a stay belongs to, or null: a merged cell first, else the nearest saved place (or absorbed
     one) within reach. reach "visit" (default): 120 m for a home, 75 m otherwise (the Places list); "name": 150 m. */
  P.placeAt = function (lat, lng, places, reach) {
    var mg = P.merges(places), c = mg.cells[P.key(lat, lng)]; if (c) return c;
    var best = null, bd = Infinity, lim = function (home) { return reach === "name" ? P.NAME_RADIUS : home ? P.HOME_RADIUS : P.MATCH_RADIUS; };
    (places || []).forEach(function (p) { if (!p || p.archived_at || p.lat == null || p.lng == null) return; var d = P.dist(lat, lng, +p.lat, +p.lng); if (d <= lim(P.isHomePlace(p)) && d < bd) { bd = d; best = p; } });
    mg.alias.forEach(function (a) { var d = P.dist(lat, lng, a.lat, a.lng); if (d <= lim(a.home) && d < bd) { bd = d; best = a.place; } });
    return best;
  };
  /* Name a spot. names: [location_names rows] (or a map key → row). */
  P.name = function (lat, lng, places, names, o) {
    o = o || {};
    var best = P.placeAt(lat, lng, places, "name");   // V2.9.3: merged cells and absorbed places count (P.placeAt)
    if (best) return { name: best.name, kind: "place", place_id: best.id || null, liked: !!best.liked && best.status !== "want_to_go", want: best.status === "want_to_go", category: best.category || null };
    var map = names && !Array.isArray(names) ? names : null, k = P.key(lat, lng), n = map ? map[k] : (names || []).filter(function (r) { return r.key === k; })[0];
    // V2.7: no name for this ~100 m cell: the nearest cached name within 250 m (a street or venue next door)
    if (!n || !(n.name || n.area || n.city)) { var nb = null, nd = P.NAME_NEAR; (map ? Object.keys(map).map(function (x) { return map[x]; }) : (names || [])).forEach(function (r) { if (!r || r.lat == null || !(r.name || r.area || r.city)) return; var dd = P.dist(lat, lng, +r.lat, +r.lng); if (dd <= nd) { nd = dd; nb = r; } }); if (nb) n = nb; }
    if (n && (n.name || n.area || n.city)) {
      var homeCity = o.homeCity || "Berlin", local = n.name || n.area || n.city;
      var label = n.city && n.city !== homeCity && local !== n.city ? local + ", " + n.city : local;
      return { name: label, kind: "area", area: n.area && n.area !== local ? n.area : null, city: n.city || null, country: n.country || null, country_code: n.country_code || null, transit: P.isTransit(n) };
    }
    return { name: "Unknown place", kind: "unknown", key: k };
  };
  /* V2.9.1: a home among the saved places (the owner's own, a former one, a family member's) */
  P.isHomePlace = function (p) { return !!p && (p.category === "home" || /\bhome\b|zuhause|\bflat\b|wohnung/i.test(String(p.name || ""))); };
  /* V2.9.1: a passing point, not a place you stay: a motorway, trunk road, rail line or tunnel. From the cached row's
     transit flag / osm_class when the geocoder gave one, else from the name ("A 100", "…tunnel", "Autobahn"). */
  P.TRANSIT_CLASS = /^(highway:(motorway|motorway_link|trunk|trunk_link)|railway:(rail|light_rail|subway|narrow_gauge|monorail)|tunnel:.*|bridge:.*)$/;
  P.isTransit = function (n) {
    if (!n) return false;
    if (n.transit === true) return true;
    if (n.osm_class && P.TRANSIT_CLASS.test(n.osm_class)) return true;
    var nm = String(n.name || "").trim();
    return /^(A|B|E|BAB)\s?\d{1,3}\b/.test(nm) || /tunnel$|tunnel\b|^autobahn|autobahn$|bundesautobahn|stadtautobahn|\bmotorway\b|\bexpressway\b|bahnstrecke|\brailway line\b/i.test(nm);
  };
  P.namesMap = function (rows) { var m = {}; (rows || []).forEach(function (r) { m[r.key] = r; }); return m; };

  /* A Nominatim reverse (jsonv2, addressdetails) answer → a location_names row (without user_id). */
  P.fromNominatim = function (lat, lng, j) {
    var a = (j && j.address) || {};
    var street = a.road || a.pedestrian || a.footway || a.square || null, area = a.neighbourhood || a.quarter || a.suburb || a.city_district || a.village || a.hamlet || null;
    var city = a.city || a.town || a.village || a.municipality || a.county || a.state || null;
    var cls = j && j.category ? j.category + ":" + (j.type || "") : null;
    return { key: P.key(lat, lng), lat: +(+lat).toFixed(3), lng: +(+lng).toFixed(3), name: street || area || (j && j.name) || null, area: area, city: city, country: a.country || null, country_code: a.country_code ? String(a.country_code).toUpperCase() : null, osm_class: cls, transit: !!(cls && P.TRANSIT_CLASS.test(cls)) };
  };
  /* V2.7: Photon (photon.komoot.io, OpenStreetMap data, no key) answers when Nominatim refuses a server (it blocks some
     cloud addresses with HTTP 403). The same row shape as fromNominatim. */
  P.photonReverseUrl = function (lat, lng) { return "https://photon.komoot.io/reverse?lang=en&lat=" + (+lat).toFixed(4) + "&lon=" + (+lng).toFixed(4); };
  P.fromPhoton = function (lat, lng, j) {
    var f = j && j.features && j.features[0], a = (f && f.properties) || {};
    var venue = a.osm_key && a.osm_key !== "place" && a.osm_key !== "highway" && a.osm_key !== "building" ? a.name : null;
    var street = a.street || (a.osm_key === "highway" ? a.name : null), area = a.district || a.locality || a.suburb || null, city = a.city || a.town || a.village || a.county || a.state || null;
    var cls = a.osm_key ? a.osm_key + ":" + (a.osm_value || "") : null;
    return { key: P.key(lat, lng), lat: +(+lat).toFixed(3), lng: +(+lng).toFixed(3), name: venue || street || area || null, area: area, city: city, country: a.country || null, country_code: a.countrycode ? String(a.countrycode).toUpperCase() : null, osm_class: cls, transit: !!(cls && P.TRANSIT_CLASS.test(cls)) };
  };
  /* V2.9.1: OpenStreetMap's Overpass API (no key) as the server-side fallback when Nominatim and Photon refuse the
     server: the named venues within 40 m, the named roads / rail lines / tunnels within 35 m, and the districts and city
     the spot lies in. A venue wins; else the nearest road. When the only thing there is a motorway, a trunk road, a rail
     line or a tunnel, the spot is a passing point (transit). */
  P.overpassQuery = function (lat, lng) {
    var p = (+lat).toFixed(5) + "," + (+lng).toFixed(5);
    return "[out:json][timeout:20];(nwr(around:40," + p + ")[name][~\"^(amenity|shop|leisure|tourism|office|craft|club|sport)$\"~\".\"];" +
      "way(around:35," + p + ")[highway][name];way(around:35," + p + ")[railway][name];way(around:35," + p + ")[tunnel][name];)->.near;.near out tags center 30;" +
      "is_in(" + p + ")->.a;area.a[boundary=administrative][admin_level~\"^(2|4|6|8|9|10)$\"];out tags;";
  };
  var NOISE = /^(information|artwork|bench|waste_basket|vending_machine|bicycle_parking|parking|parking_space|post_box|telephone|drinking_water|toilets|recycling|charging_station|atm|clock|fountain|shelter|loading_dock|motorcycle_parking|grit_bin|hunting_stand|picnic_table)$/;
  P.fromOverpass = function (lat, lng, j) {
    var els = (j && j.elements) || [], venues = [], roads = [], admin = {};
    var at = function (e) { return e.lat != null ? [e.lat, e.lon] : e.center ? [e.center.lat, e.center.lon] : null; };
    els.forEach(function (e) {
      var t = e.tags || {}; if (!t.name) return;
      if (e.type === "area") { if (t.admin_level) admin[t.admin_level] = t; return; }
      var c = at(e), d = c ? P.dist(+lat, +lng, c[0], c[1]) : 999;
      var kind = t.amenity || t.shop || t.leisure || t.tourism || t.office || t.craft || t.club || t.sport;
      if (kind && !NOISE.test(kind) && !t.highway) venues.push({ name: t.name, d: d, cls: (t.amenity ? "amenity:" : t.shop ? "shop:" : t.leisure ? "leisure:" : t.tourism ? "tourism:" : "venue:") + kind });
      else if (t.tunnel && t.tunnel !== "no") roads.push({ name: t.name, d: d, cls: "tunnel:" + (t.highway || t.railway || "yes") });
      else if (t.highway && !/^(proposed|construction|abandoned|platform|bus_stop)$/.test(t.highway)) roads.push({ name: t.name, d: d, cls: "highway:" + t.highway });
      else if (t.railway && !/^(proposed|construction|abandoned|razed|platform|station|halt|stop)$/.test(t.railway)) roads.push({ name: t.name, d: d, cls: "railway:" + t.railway });
    });
    venues.sort(function (a, b) { return a.d - b.d; });
    // a footpath or service road loses to a real street when both are close
    var rank = function (r) { return /^highway:(footway|path|service|steps|cycleway|track|pedestrian)$/.test(r.cls) ? 40 : 0; };
    roads.sort(function (a, b) { return (a.d + rank(a)) - (b.d + rank(b)); });
    var pick = venues[0] || roads[0] || null, a10 = admin["10"] || admin["9"], city = admin["8"] || admin["6"] || admin["4"], ctry = admin["2"];
    var allTransit = !venues.length && roads.length > 0 && roads.every(function (r) { return P.TRANSIT_CLASS.test(r.cls); });
    return { key: P.key(lat, lng), lat: +(+lat).toFixed(3), lng: +(+lng).toFixed(3), name: pick ? pick.name : (a10 ? a10.name : null), area: a10 ? a10.name : null,
      city: city ? (city["name:en"] || city.name) : null, country: ctry ? (ctry["name:en"] || ctry.name) : null, country_code: ctry && ctry["ISO3166-1"] ? String(ctry["ISO3166-1"]).toUpperCase() : null,
      osm_class: pick ? pick.cls : null, transit: allTransit };
  };
  P.reverseUrl = function (lat, lng) { return "https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&zoom=17&accept-language=en&lat=" + (+lat).toFixed(4) + "&lon=" + (+lng).toFixed(4); };

  var clipTo = function (x, a, b) { var s = Math.max(x.start, a), e = Math.min(x.end, b); return e > s ? { s: s, e: e } : null; };
  /* trips may be a moment long (a stay that ends where the next fix starts the next stay): kept when inside the window */
  var clipT = function (x, a, b) { var s = Math.max(x.start, a), e = Math.min(x.end, b); return e > s || (x.end === x.start && x.start >= a && x.start < b) ? { s: s, e: Math.max(s, e) } : null; };

  /* The places of one day. raw: { visits, trips, pings, places, names }. Window: from the previous evening (from)
     to the end of the day. Returns { stays, trips, source: "import" | "live" | null }. */
  P.day = function (d, raw, o) {
    o = o || {}; raw = raw || {};
    var a = o.from != null ? o.from : P.dayStart(d), b = P.dayStart(P.addDays(d, 1)), names = Array.isArray(raw.names) ? P.namesMap(raw.names) : (raw.names || {});
    // V2.9.6: imported stays and trips win for the time they cover; live ones (grouped points, kept live stays) fill the
    // rest, cut to the uncovered time (P.importSpans / P.uncovered). The stay that opens the day comes from the last
    // fix before it (callers pass that point too).
    var vis = (raw.visits || []).filter(function (v) { return !v.archived_at && !P.isLive(v.source); }).map(function (v) { return { start: P.ms(v.start_time), end: P.ms(v.end_time), lat: +v.lat, lng: +v.lng, source: v.source || "import", semantic: v.semantic_type || null }; }).filter(function (v) { return clipTo(v, a, b); });
    var trp = (raw.trips || []).filter(function (t) { return !t.archived_at && !P.isLive(t.source); }).map(function (t) { return { start: P.ms(t.start_time), end: P.ms(t.end_time), from: { lat: t.start_lat, lng: t.start_lng }, to: { lat: t.end_lat, lng: t.end_lng }, distance_m: t.distance_m, mode: t.mode, source: t.source || "import" }; }).filter(function (t) { return clipTo(t, a, b); });
    var spans = P.importSpans(raw.visits, raw.trips), src = vis.length || trp.length ? "import" : null;
    var livePts = (raw.pings || []).filter(function (p) { return p && p.source !== "import" && P.ms(p.recorded_at) <= b; });
    var lg = livePts.length ? P.group(livePts, { now: o.now, capH: o.capH }) : { stays: [], trips: [] };
    var addS = [], addT = [];
    lg.stays.forEach(function (v) { P.uncovered(v.start, v.end, spans).forEach(function (x) { var c = { start: x.s, end: x.e, lat: v.lat, lng: v.lng, source: "live", open: v.open && x.e === v.end }; if (clipTo(c, a, b)) addS.push(c); }); });
    (raw.visits || []).forEach(function (v) { if (v.archived_at || !P.isLive(v.source)) return; P.uncovered(P.ms(v.start_time), P.ms(v.end_time), spans).forEach(function (x) { var c = { start: x.s, end: x.e, lat: +v.lat, lng: +v.lng, source: "live" }; if (clipTo(c, a, b) && !addS.some(function (y) { return c.start < y.end && c.end > y.start; })) addS.push(c); }); });
    lg.trips.forEach(function (t) { if (clipT(t, a, b) && !spans.some(function (c) { return t.start < c.end && t.end > c.start; })) addT.push(Object.assign({}, t, { source: "live", live: true })); });
    if (addS.length || addT.length) { vis = vis.concat(addS); trp = trp.concat(addT); src = src ? "import+live" : "live"; }
    var home = P.home(raw.places);
    var stays = vis.sort(function (x, y) { return x.start - y.start; }).map(function (v) {
      var c = clipTo(v, a, b), nm = P.name(v.lat, v.lng, raw.places, names, o);
      // times and length within this day's window (a stay that began days ago shows from the start of the window)
      return { startMs: v.start, endMs: v.end, start: new Date(c.s).toISOString(), end: new Date(c.e).toISOString(), from: P.hm(c.s), to: P.hm(c.e), startMin: Math.round((c.s - P.dayStart(d)) / 60000), endMin: Math.round((c.e - P.dayStart(d)) / 60000), minutes: Math.round((c.e - c.s) / 60000), total_minutes: Math.round((v.end - v.start) / 60000),
        lat: v.lat, lng: v.lng, open: !!v.open, name: nm.name, kind: nm.kind, place_id: nm.place_id || null, liked: !!nm.liked, category: P.category(nm, v.semantic), home: P.category(nm, v.semantic) === "home", work: P.category(nm, v.semantic) === "work", sport: P.category(nm, v.semantic) === "sport", key: P.key(v.lat, v.lng), source: v.source, km_from_home: home ? Math.round(P.dist(home.lat, home.lng, v.lat, v.lng) / 100) / 10 : null };
    });
    var trips = trp.sort(function (x, y) { return x.start - y.start; }).map(function (t) {
      var c = clipT(t, a, b), m = t.live ? P.UNKNOWN_MODE : P.mode(t.mode);
      return { start: new Date(c.s).toISOString(), end: new Date(c.e).toISOString(), from: P.hm(t.start), to: P.hm(t.end), startMin: Math.round((c.s - P.dayStart(d)) / 60000), endMin: Math.round((c.e - P.dayStart(d)) / 60000), minutes: Math.round((t.end - t.start) / 60000),
        mode: m.k, modeLabel: m.label, icon: m.icon, distance_m: t.distance_m == null ? null : Math.round(t.distance_m), source: t.source,
        a: t.from && t.from.lat != null ? { lat: +t.from.lat, lng: +t.from.lng } : null, b: t.to && t.to.lat != null ? { lat: +t.to.lat, lng: +t.to.lng } : null, startMs: t.start, endMs: t.end };
    });
    return { date: d, stays: stays, trips: trips, source: src, gaps: P.gaps(d, stays, trips, { from: a, now: o.now }) };
  };
  /* V2.9.9: the stretches of a day (from its start, or o.from, until its end or now) that no stay or trip covers, 15
     minutes or longer: "no location data". [{ start, end (ISO), from, to (HH:MM), startMin, endMin, minutes }] */
  P.GAP_MIN = 15;
  P.gaps = function (d, stays, trips, o) {
    o = o || {}; var a = o.from != null ? P.ms(o.from) : P.dayStart(d), b = Math.min(P.dayStart(P.addDays(d, 1)), o.now != null ? P.ms(o.now) : Date.now());
    if (!(b > a)) return [];
    var spans = (stays || []).concat(trips || []).map(function (x) { return { start: P.ms(x.start), end: P.ms(x.end) }; });
    return P.uncovered(a, b, spans, P.GAP_MIN * 60000).map(function (x) {
      return { start: new Date(x.s).toISOString(), end: new Date(x.e).toISOString(), from: P.hm(x.s), to: x.e >= P.dayStart(P.addDays(d, 1)) ? "24:00" : P.hm(x.e), startMin: Math.round((x.s - P.dayStart(d)) / 60000), endMin: Math.round((x.e - P.dayStart(d)) / 60000), minutes: Math.round((x.e - x.s) / 60000) };
    });
  };

  /* Is time t (ms) inside one of the spans ({start,end} in ms), give or take 5 minutes? */
  P.covered = function (t, spans) { for (var i = 0; i < (spans || []).length; i++) if (t >= spans[i].start - 300000 && t <= spans[i].end + 300000) return true; return false; };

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
    // V2.9.6: every stay (P.allVisits: imported stays, and live stays only where no import covers the time)
    var segs = P.allVisits(raw, o).map(function (v) { return { start: P.ms(v.start_time), end: P.ms(v.end_time), lat: +v.lat, lng: +v.lng, home: /^(HOME|INFERRED_HOME)$/.test(v.semantic_type || "") }; });
    // Home moves: Google marks the stays at home (HOME, INFERRED_HOME). A day's home is the last such stay up to that
    // day (the first one before it), else the saved Home place. So a day at the old flat is "home", not "around".
    var homes = segs.filter(function (s) { return s.home; }).sort(function (a, b) { return a.start - b.start; });
    var homeAt = function (t) { var h = null; for (var i = 0; i < homes.length; i++) { if (homes[i].start <= t) h = homes[i]; else break; } h = h || homes[0]; return h ? { lat: h.lat, lng: h.lng } : home; };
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
    (visits || []).forEach(function (v) {
      if (v.archived_at) return; var d = P.date(v.start_time); if ((o.from && d < o.from) || (o.to && d > o.to)) return;
      var lat = +v.lat, lng = +v.lng, h = Math.max(0, (P.ms(v.end_time) - P.ms(v.start_time)) / 3600000), c = null;
      // V2.7: a stay within 75 m of a saved place belongs to that place (the nearest), wherever the other stays drift
      // V2.9.1: a saved home reaches 120 m (a flat's stays drift to the street corner), other saved places 75 m
      // V2.9.3: P.placeAt: a merged cluster's cells, and absorbed saved places, belong to the place that took them in
      var sp = P.placeAt(lat, lng, places);
      if (sp) { var pk = sp.id || sp.name; c = byPlace[pk]; if (!c) { c = byPlace[pk] = { lat: +sp.lat, lng: +sp.lng, n: 0, hours: 0, first: d, last: d, homeN: 0, homeLast: null, fixed: true, fixedPlace: sp }; cl.push(c); } }
      else for (var i = 0; i < cl.length; i++) if (!cl[i].fixed && P.dist(cl[i].lat, cl[i].lng, lat, lng) <= P.NAME_RADIUS) { c = cl[i]; break; }
      if (!c) { c = { lat: lat, lng: lng, n: 0, hours: 0, first: d, last: d, homeN: 0, homeLast: null }; cl.push(c); }
      c.n++; c.hours += h; if (d < c.first) c.first = d; if (d > c.last) c.last = d;
      if (o.keys) { var vk = P.key(lat, lng); (c.keys || (c.keys = {}))[vk] = ((c.keys || {})[vk] || 0) + 1; }   // V2.9.3: the cells of its stays (for a merge)
      if (/^(HOME|INFERRED_HOME)$/.test(v.semantic_type || "")) { c.homeN++; if (!c.homeLast || d > c.homeLast) c.homeLast = d; }
      if (!c.fixed) { c.lat += (lat - c.lat) / c.n; c.lng += (lng - c.lng) / c.n; }   // the middle of its visits names it (a saved place keeps its own point)
    });
    var MONS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], my = function (d) { return MONS[+d.slice(5, 7) - 1] + " " + d.slice(0, 4); };
    var rows = cl.map(function (c) {
      var nm = c.fixedPlace ? { name: c.fixedPlace.name, kind: "place", place_id: c.fixedPlace.id || null, liked: !!c.fixedPlace.liked && c.fixedPlace.status !== "want_to_go" } : P.name(c.lat, c.lng, places, map, o);
      var r = { key: P.key(c.lat, c.lng), lat: c.lat, lng: c.lng, name: nm.name, kind: nm.kind, place_id: nm.place_id || null, liked: !!nm.liked, visits: c.n, first: c.first, last: c.last, hours: c.hours, homeN: c.homeN, homeLast: c.homeLast, area: nm.area || null, city: nm.city || null };
      if (o.keys) r.keys = c.keys || {};
      if (nm.transit) r.travel = true;
      // V2.7: a home before the saved Home (Google marked most stays there as home): "Former home · <street>, until <month>"
      if (nm.kind !== "place" && c.homeN >= 5 && c.homeN >= c.n / 2) { r.formerHome = true; r.name = "Former home" + (nm.kind === "area" ? " · " + nm.name : "") + " (until " + my(c.homeLast) + ")"; r.kind = "home"; }
      return r;
    });
    // V2.7: two clusters that both fall in the same saved place (the stays drift around it) are one row, not two
    var bySaved = {}, out = [], addKeys = function (m, r) { if (!r.keys) return; m.keys = m.keys || {}; Object.keys(r.keys).forEach(function (k) { m.keys[k] = (m.keys[k] || 0) + r.keys[k]; }); };
    rows.forEach(function (r) { var k = r.kind === "place" ? r.place_id || "n:" + r.name : null; if (!k) { out.push(r); return; } var m = bySaved[k]; if (!m) { bySaved[k] = r; out.push(r); return; }
      var t = m.visits + r.visits; m.lat = (m.lat * m.visits + r.lat * r.visits) / t; m.lng = (m.lng * m.visits + r.lng * r.visits) / t; m.visits = t; m.hours += r.hours; if (r.first < m.first) m.first = r.first; if (r.last > m.last) m.last = r.last; addKeys(m, r); });
    // V2.9.1: the same name within 150 m is one row (a street's stays split into two clusters); far apart, the district
    // (or the city) tells them apart. Unknown places are never merged by name.
    var merged = [], byName = {};
    out.forEach(function (r) {
      if (r.kind === "unknown" || r.kind === "place") { merged.push(r); return; }
      var list = byName[r.name] || (byName[r.name] = []), m = null;
      for (var i = 0; i < list.length; i++) if (P.dist(list[i].lat, list[i].lng, r.lat, r.lng) <= P.SAME_NAME_M) { m = list[i]; break; }
      if (!m) { list.push(r); merged.push(r); return; }
      var t = m.visits + r.visits; m.lat = (m.lat * m.visits + r.lat * r.visits) / t; m.lng = (m.lng * m.visits + r.lng * r.visits) / t; m.visits = t; m.hours += r.hours; addKeys(m, r);
      if (r.first < m.first) m.first = r.first; if (r.last > m.last) m.last = r.last; m.travel = m.travel && r.travel; m.formerHome = m.formerHome || r.formerHome;
    });
    var kept = merged.filter(function (r) { return r.visits > (o.min || 1) && (o.withTravel || !r.travel); });
    Object.keys(byName).forEach(function (n) {
      var list = byName[n].filter(function (r) { return kept.indexOf(r) >= 0; }); if (list.length < 2) return;
      list.sort(function (a, b) { return b.visits - a.visits; });
      var tags = list.map(function (r) { return r.area || r.city || null; }), uniq = tags.filter(function (x, i) { return x && tags.indexOf(x) === i; });
      // same district too: two rows say which end of the street they are (north / south, east / west); more are numbered
      var dir = null;
      if (uniq.length !== list.length && list.length === 2) { var a0 = list[0], a1 = list[1], ns = Math.abs(a0.lat - a1.lat) * 111000, ew = Math.abs(a0.lng - a1.lng) * 111000 * Math.cos(a0.lat * Math.PI / 180);
        dir = ns >= ew ? (a0.lat > a1.lat ? ["north", "south"] : ["south", "north"]) : (a0.lng > a1.lng ? ["east", "west"] : ["west", "east"]); }
      list.forEach(function (r, i) { var q = tags[i] && uniq.length === list.length ? tags[i] : dir ? dir[i] : (i ? String(i + 1) : null); if (q && !r.formerHome) r.name = n + " (" + q + ")"; });
    });
    return kept.map(function (r) { r.hours = Math.round(r.hours * 10) / 10; delete r.homeN; delete r.homeLast; if (!o.withTravel) delete r.travel; return r; }).sort(function (a, b) { return b.visits - a.visits || b.hours - a.hours; });
  };
  /* V2.9.1 Family Saturdays: the Saturday evenings (16:00–24:00 Berlin, an hour or more) spent at one place this year.
     stays: [{ start_time|start, end_time|end, lat, lng }] (imported visits and stays from live points). A Saturday with a
     stay more than 50 km from the place is excused (a trip); one without any location data is unknown; neither breaks
     the streak. Returns { weeks: [{ date, state: "there" | "away" | "missed" | "unknown" | "future" }], total, streak }. */
  P.saturdays = function (stays, place, year, today) {
    var by = {}, out = [], total = 0;
    (stays || []).forEach(function (v) {
      if (v.archived_at || v.lat == null) return;
      var s = P.ms(v.start_time || v.start), e = P.ms(v.end_time || v.end); if (!(e > s)) return;
      for (var d = P.date(s); d <= P.date(e); d = P.addDays(d, 1)) {
        if (d.slice(0, 4) !== String(year) || new Date(d + "T12:00:00Z").getUTCDay() !== 6) continue;
        var b = by[d] || (by[d] = { data: true, there: 0, away: false }), dist = P.dist(+v.lat, +v.lng, +place.lat, +place.lng);
        if (dist > P.AWAY_KM * 1000) b.away = true;
        if (dist <= P.NAME_RADIUS) { var w0 = P.dayStart(d) + 16 * 3600000, w1 = P.dayStart(P.addDays(d, 1)); b.there += Math.max(0, Math.min(e, w1) - Math.max(s, w0)); }
      }
    });
    var first = year + "-01-01", x = new Date(first + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + ((6 - x.getUTCDay() + 7) % 7));
    for (var d = x.toISOString().slice(0, 10); d.slice(0, 4) === String(year); d = P.addDays(d, 7)) {
      var b = by[d], st = d > today ? "future" : b && b.there >= 3600000 ? "there" : b && b.away ? "away" : d === today ? "future" : b && b.data ? "missed" : "unknown";
      if (st === "there") total++; out.push({ date: d, state: st });
    }
    var streak = 0;
    for (var i = out.length - 1; i >= 0; i--) { var s2 = out[i].state; if (s2 === "future" || s2 === "away" || s2 === "unknown") continue; if (s2 === "there") streak++; else break; }
    return { weeks: out, total: total, streak: streak };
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
    P.allVisits({ visits: visits, pings: pings }).forEach(function (v) { add(v.start_time, v.lat, v.lng); });
    var out = {}; Object.keys(m).forEach(function (k) { out[k] = Object.keys(m[k]).length; }); return out;
  };

  g.PPPlaces = P;
  if (typeof module !== "undefined" && module.exports) module.exports = P;
})(typeof globalThis !== "undefined" ? globalThis : this);
