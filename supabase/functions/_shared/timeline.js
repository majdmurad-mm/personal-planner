/* PPTimeline (Planner V2.8): read a Google Maps Timeline export and decide what is new. Pure functions: no database,
   no DOM, no network, so the Places page and the tests run the same code. Nothing here logs or returns coordinates
   except in the rows handed back to the caller for saving.

   FORMATS (any of them, plain or inside a zip):
     1. the on-device export from the Google Maps app (Android: { semanticSegments, rawSignals, userLocationProfile };
        iPhone: a list of segments with "geo:lat,lng" strings)
     2. Takeout "Semantic Location History" month files ({ timelineObjects: [placeVisit | activitySegment] })
     3. Takeout "Records.json" ({ locations: [{ latitudeE7, longitudeE7, timestamp }] })
     4. the CSV bundle the first import used (timeline_points.csv, timeline_visits.csv, timeline_trips.csv,
        timeline_frequent_places.csv)
   OUTPUT rows match the tables: points -> gps_pings, visits -> location_visits, trips -> location_trips,
   frequent -> HOME / WORK candidates for points_of_interest.

   ONLY NEW: an export always holds the whole history. A day the planner already has from an earlier import is
   skipped as a whole, except the last imported day and later (an export taken mid-day left that day half done):
   there, and on days that only have live (OwnTracks) data, rows are merged one by one. A point is the same when it has
   the same time and lies within 1 m; a visit or a trip is the same when it starts within 10 minutes of one already
   saved and (visits) lies within 100 m. Google lists some visits twice (same start, other place candidates): the most
   probable is kept. Re-uploading the same file adds nothing. */
(function (g) {
  "use strict";
  var T = {};
  var rad = Math.PI / 180;
  var dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" });
  T.day = function (t) { return dayFmt.format(new Date(t)); };
  T.dist = function (a1, o1, a2, o2) { var x = (o2 - o1) * rad * Math.cos(((a1 + a2) / 2) * rad), y = (a2 - a1) * rad; return Math.sqrt(x * x + y * y) * 6371000; };
  T.iso = function (t) { var ms = typeof t === "number" ? t : new Date(t).getTime(); return isNaN(ms) ? null : new Date(ms).toISOString(); };
  // "10.0001°, 10.0002°" | "geo:10.0001,10.0002" | "10.0001,10.0002" -> { lat, lng }
  T.latLng = function (s) {
    if (s == null) return null;
    if (typeof s === "object") { if (s.latLng) return T.latLng(s.latLng); if (s.LatLng) return T.latLng(s.LatLng); if (s.latitudeE7 != null) return { lat: s.latitudeE7 / 1e7, lng: s.longitudeE7 / 1e7 }; if (s.latE7 != null) return { lat: s.latE7 / 1e7, lng: s.lngE7 / 1e7 }; return null; }
    var m = /(-?\d+(?:\.\d+)?)°?\s*,\s*(-?\d+(?:\.\d+)?)°?/.exec(String(s).replace(/^geo:/, ""));
    if (!m) return null;
    var lat = +m[1], lng = +m[2];
    return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat: lat, lng: lng } : null;
  };
  var r6 = function (v) { return Math.round(v * 1e6) / 1e6; };
  var MODE = { WALKING: "WALKING", ON_FOOT: "WALKING", RUNNING: "RUNNING", CYCLING: "CYCLING", IN_BUS: "IN_BUS", IN_SUBWAY: "IN_SUBWAY", IN_TRAIN: "IN_TRAIN", IN_TRAM: "IN_TRAM", IN_PASSENGER_VEHICLE: "IN_PASSENGER_VEHICLE", IN_VEHICLE: "IN_PASSENGER_VEHICLE", DRIVING: "IN_PASSENGER_VEHICLE", FLYING: "FLYING", IN_FERRY: "IN_FERRY", MOTORCYCLING: "MOTORCYCLING", SKIING: "SKIING", SAILING: "SAILING" };
  var mode = function (m) { var k = String(m || "").toUpperCase().replace(/^IN_/, "IN_"); return MODE[k] || (k ? k.slice(0, 40) : null); };

  function empty() { return { points: [], visits: [], trips: [], frequent: [], formats: {} }; }
  function addVisit(o, start, end, ll, sem, pid, prob) {
    start = T.iso(start); end = T.iso(end); if (!start || !end || !ll || end < start) return;
    o.visits.push({ start_time: start, end_time: end, lat: r6(ll.lat), lng: r6(ll.lng), semantic_type: sem || null, google_place_id: pid || null, probability: prob == null || isNaN(+prob) ? null : +prob, source: "import" });
  }
  function addTrip(o, start, end, a, b, dist, m) {
    start = T.iso(start); end = T.iso(end); if (!start || !end || end < start) return;
    o.trips.push({ start_time: start, end_time: end, start_lat: a ? r6(a.lat) : null, start_lng: a ? r6(a.lng) : null, end_lat: b ? r6(b.lat) : null, end_lng: b ? r6(b.lng) : null, distance_m: dist == null || isNaN(+dist) ? null : Math.round(+dist), mode: mode(m), source: "import" });
  }
  function addPoint(o, t, ll) { t = T.iso(t); if (!t || !ll) return; o.points.push({ recorded_at: t, lat: r6(ll.lat), lng: r6(ll.lng), source: "import" }); }

  // 1. on-device export (Android object or iPhone list)
  function onDevice(j, o) {
    var segs = Array.isArray(j) ? j : (j.semanticSegments || []);
    segs.forEach(function (s) {
      if (!s || !s.startTime) return;
      var v = s.visit, a = s.activity;
      if (v && v.topCandidate) {
        var c = v.topCandidate; addVisit(o, s.startTime, s.endTime, T.latLng(c.placeLocation), c.semanticType, c.placeId || c.placeID, c.probability != null ? c.probability : v.probability);
      }
      if (a && (a.start || a.end)) addTrip(o, s.startTime, s.endTime, T.latLng(a.start), T.latLng(a.end), a.distanceMeters, a.topCandidate && a.topCandidate.type);
      (s.timelinePath || []).forEach(function (p) {
        var t = p.time || (p.durationMinutesOffsetFromStartTime != null ? new Date(new Date(s.startTime).getTime() + (+p.durationMinutesOffsetFromStartTime) * 60000) : null);
        addPoint(o, t, T.latLng(p.point));
      });
    });
    (Array.isArray(j) ? [] : (j.rawSignals || [])).forEach(function (r) { var p = r && r.position; if (p) addPoint(o, p.timestamp, T.latLng(p.LatLng || p.latLng)); });
    var prof = !Array.isArray(j) && j.userLocationProfile;
    ((prof && prof.frequentPlaces) || []).forEach(function (f) { var ll = T.latLng(f.placeLocation); if (ll) o.frequent.push({ lat: r6(ll.lat), lng: r6(ll.lng), label: f.label || null, google_place_id: f.placeId || null }); });
    o.formats.onDevice = (o.formats.onDevice || 0) + 1;
  }
  // 2. Takeout semantic month file
  function semantic(j, o) {
    (j.timelineObjects || []).forEach(function (x) {
      if (x.placeVisit) {
        var pv = x.placeVisit, l = pv.location || {}, d = pv.duration || {};
        addVisit(o, d.startTimestamp || +d.startTimestampMs, d.endTimestamp || +d.endTimestampMs, T.latLng(l), l.semanticType || null, l.placeId, pv.visitConfidence != null ? pv.visitConfidence / 100 : null);
      }
      if (x.activitySegment) {
        var as = x.activitySegment, du = as.duration || {};
        addTrip(o, du.startTimestamp || +du.startTimestampMs, du.endTimestamp || +du.endTimestampMs, T.latLng(as.startLocation), T.latLng(as.endLocation), as.distance, as.activityType);
        ((as.simplifiedRawPath && as.simplifiedRawPath.points) || []).forEach(function (p) { addPoint(o, p.timestamp || +p.timestampMs, T.latLng(p)); });
      }
    });
    o.formats.takeoutSemantic = (o.formats.takeoutSemantic || 0) + 1;
  }
  // 3. Takeout Records.json
  function records(j, o) {
    (j.locations || []).forEach(function (p) { addPoint(o, p.timestamp || +p.timestampMs, T.latLng(p)); });
    o.formats.takeoutRecords = (o.formats.takeoutRecords || 0) + 1;
  }
  // 4. the CSV bundle of the first import
  function csvRows(text) {
    var lines = String(text).trim().split(/\r?\n/), h = (lines.shift() || "").split(",");
    return lines.map(function (l) { var v = l.split(","), r = {}; h.forEach(function (k, i) { r[k] = v[i] === "" || v[i] === undefined ? null : v[i]; }); return r; });
  }
  function csv(name, text, o) {
    var rows = csvRows(text), n = name.toLowerCase();
    if (/points/.test(n)) rows.forEach(function (r) { addPoint(o, r.recorded_at, { lat: +r.lat, lng: +r.lng }); });
    else if (/visits/.test(n)) rows.forEach(function (r) { addVisit(o, r.start_time, r.end_time, { lat: +r.lat, lng: +r.lng }, r.semantic_type, r.google_place_id, r.probability); });
    else if (/trips/.test(n)) rows.forEach(function (r) { addTrip(o, r.start_time, r.end_time, r.start_lat != null ? { lat: +r.start_lat, lng: +r.start_lng } : null, r.end_lat != null ? { lat: +r.end_lat, lng: +r.end_lng } : null, r.distance_m, r.mode); });
    else if (/frequent/.test(n)) rows.forEach(function (r) { if (r.lat != null) o.frequent.push({ lat: +r.lat, lng: +r.lng, label: r.label || null }); });
    else return;
    o.formats.csv = (o.formats.csv || 0) + 1;
  }

  // files: [{ name, text }] -> one parsed history { points, visits, trips, frequent, formats, unknown }
  T.parse = function (files) {
    var o = empty(), unknown = 0;
    (files || []).forEach(function (f) {
      if (/\.csv$/i.test(f.name)) return csv(f.name, f.text, o);
      if (!/\.json$/i.test(f.name) && !/^\s*[[{]/.test(f.text || "")) return;
      var j; try { j = JSON.parse(f.text); } catch (e) { unknown++; return; }
      if (Array.isArray(j) && j.length && (j[0].startTime || j[0].visit || j[0].activity || j[0].timelinePath)) onDevice(j, o);
      else if (j && (j.semanticSegments || j.rawSignals || j.userLocationProfile)) onDevice(j, o);
      else if (j && j.timelineObjects) semantic(j, o);
      else if (j && j.locations) records(j, o);
      else unknown++;
    });
    // Google lists some visits twice (same start, other candidates): keep the most probable
    var vb = {}; o.visits.forEach(function (v) { var k = v.start_time, w = vb[k]; if (!w || (v.probability || 0) > (w.probability || 0)) vb[k] = v; });
    o.visits = Object.keys(vb).map(function (k) { return vb[k]; });
    var tb = {}; o.trips.forEach(function (t) { if (!tb[t.start_time]) tb[t.start_time] = t; }); o.trips = Object.keys(tb).map(function (k) { return tb[k]; });
    var pb = {}; o.points = o.points.filter(function (p) { var k = p.recorded_at + "|" + p.lat + "|" + p.lng; if (pb[k]) return false; pb[k] = 1; return true; });
    var byT = function (k) { return function (a, b) { return a[k] < b[k] ? -1 : a[k] > b[k] ? 1 : 0; }; };
    o.points.sort(byT("recorded_at")); o.visits.sort(byT("start_time")); o.trips.sort(byT("start_time"));
    o.unknown = unknown;
    return o;
  };
  // the days a parsed history covers (Berlin dates), first and last
  T.days = function (h) {
    var d = {};
    h.points.forEach(function (p) { d[T.day(p.recorded_at)] = 1; });
    h.visits.forEach(function (v) { d[T.day(v.start_time)] = 1; d[T.day(v.end_time)] = 1; });
    h.trips.forEach(function (t) { d[T.day(t.start_time)] = 1; });
    var list = Object.keys(d).sort();
    return { list: list, first: list[0] || null, last: list[list.length - 1] || null };
  };

  /* What to add. have = {
       importedDays: [dates that already have imported data (location_visits or gps_pings with source import)],
       visits: [{ start_time, lat, lng }] and trips: [{ start_time }] already saved on the merge days,
       points: [{ recorded_at, lat, lng }] already saved on the merge days }
     Returns { points, visits, trips, mergeDays, skippedDays, newDays, summary } */
  T.plan = function (h, have) {
    have = have || {};
    var imported = {}; (have.importedDays || []).forEach(function (d) { imported[d] = 1; });
    var lastImported = (have.importedDays || []).slice().sort().pop() || null;
    var span = T.days(h);
    var skip = {}, merge = {}, fresh = {};
    span.list.forEach(function (d) {
      if (imported[d] && (!lastImported || d < lastImported)) skip[d] = 1;
      else if (imported[d] || (have.liveDays || []).indexOf(d) >= 0) merge[d] = 1;
      else fresh[d] = 1;
    });
    var keepDay = function (d) { return !skip[d]; };
    // points: same time within 1 m = the same point
    var pt = {}; (have.points || []).forEach(function (p) { var k = new Date(p.recorded_at).getTime(); (pt[k] || (pt[k] = [])).push(p); });
    var dupP = 0;
    var points = h.points.filter(function (p) {
      if (!keepDay(T.day(p.recorded_at))) return false;
      var same = pt[new Date(p.recorded_at).getTime()];
      if (same && same.some(function (q) { return T.dist(p.lat, p.lng, +q.lat, +q.lng) <= 1; })) { dupP++; return false; }
      return true;
    });
    var near = function (list, x, withPlace) {
      var t = new Date(x.start_time).getTime();
      return list.some(function (y) { return Math.abs(new Date(y.start_time).getTime() - t) <= 10 * 60000 && (!withPlace || y.lat == null || T.dist(x.lat, x.lng, +y.lat, +y.lng) <= 100); });
    };
    var dupV = 0, dupT = 0;
    var visits = h.visits.filter(function (v) { if (!keepDay(T.day(v.start_time))) return false; if (near(have.visits || [], v, true)) { dupV++; return false; } return true; });
    var trips = h.trips.filter(function (t) { if (!keepDay(T.day(t.start_time))) return false; if (near(have.trips || [], t, false)) { dupT++; return false; } return true; });
    var added = {}; points.forEach(function (p) { added[T.day(p.recorded_at)] = 1; }); visits.forEach(function (v) { added[T.day(v.start_time)] = 1; }); trips.forEach(function (t) { added[T.day(t.start_time)] = 1; });
    var newDays = Object.keys(added).filter(function (d) { return fresh[d]; }).sort();
    return { points: points, visits: visits, trips: trips, newDays: newDays, mergeDays: Object.keys(merge).sort(), skippedDays: Object.keys(skip).length,
      duplicates: { points: dupP, visits: dupV, trips: dupT }, span: span };
  };
  T.mergeWindow = function (h, have) {   // the days whose saved rows the caller must read before T.plan
    var imported = {}; (have.importedDays || []).forEach(function (d) { imported[d] = 1; });
    var lastImported = (have.importedDays || []).slice().sort().pop() || null;
    return T.days(h).list.filter(function (d) { return !imported[d] || !lastImported || d >= lastImported; });
  };
  T.fmtDay = function (d) { return new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }); };
  // "Added 31 days (6 Nov – 5 Dec), 412 points, 3 new places, 1 new trip; skipped 640 days already there."
  T.summary = function (p, extra) {
    extra = extra || {};
    var n = p.newDays.length, parts = [];
    var rng = n ? " (" + T.fmtDay(p.newDays[0]) + (n > 1 ? " – " + T.fmtDay(p.newDays[n - 1]) : "") + ")" : "";
    parts.push(n ? "Added " + n + (n === 1 ? " day" : " days") + rng : "No new days");
    parts.push(p.points.length + (p.points.length === 1 ? " point" : " points"));
    if (p.visits.length) parts.push(p.visits.length + (p.visits.length === 1 ? " stay" : " stays"));
    if (extra.places != null) parts.push(extra.places + (extra.places === 1 ? " new place" : " new places"));
    if (extra.trips != null) parts.push(extra.trips + (extra.trips === 1 ? " new trip" : " new trips"));
    var s = parts.join(", ") + "; skipped " + p.skippedDays + (p.skippedDays === 1 ? " day" : " days") + " already there";
    var dups = p.duplicates.points + p.duplicates.visits + p.duplicates.trips;
    if (dups) s += " and " + dups + " rows already saved on the overlapping days";
    return s + ".";
  };
  g.PPTimeline = T;
  if (typeof module !== "undefined" && module.exports) module.exports = T;
})(typeof globalThis !== "undefined" ? globalThis : this);
