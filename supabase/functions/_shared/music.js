/* PPMusic (Planner V2.8): music listening, in ONE place. The Music page (Spirit › Music), the Day page's music lane,
   Numbers and the connector's get_music all load this file, so the counts always agree. Pure functions: no database,
   no DOM, no network.

   A PLAY is one row of music_plays: played_at (when it ended, whole seconds, UTC), track_key, track_name,
   artist_names[], album_name, duration_ms, ms_played (history only), source api | history.
   COUNTING: a play counts when it ran 30 seconds or more (Spotify's own rule). Plays from the recently-played API carry
   no ms_played: they count (Spotify lists a track there only after it was played).
   TIME: hours of the day and weekdays are Berlin time.
   GENRES: from the artist rows (music_artists.genres); an artist with no genres yet counts as "unknown".
   Readings about the Spirit curve are shown gently: what was playing, never a claim about cause. */
(function (g) {
  "use strict";
  var M = {};
  var berlinDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" });
  var berlinParts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23" });
  M.MIN_MS = 30000;
  M.WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

  M.lower = function (s) { return String(s == null ? "" : s).trim().toLowerCase(); };
  M.artistKey = function (name) { return M.lower(name).replace(/\s+/g, " "); };
  M.trackKey = function (id, name, artist) { return id ? String(id) : (M.lower(name) + "|" + M.lower(artist)); };
  M.sec = function (t) { var ms = new Date(t).getTime(); return isNaN(ms) ? null : new Date(Math.floor(ms / 1000) * 1000).toISOString(); };
  M.day = function (t) { return berlinDay.format(new Date(t)); };
  M.clock = function (t) {   // { h: 0-23, m, wd: 0 (Mon) - 6 (Sun) } in Berlin
    var parts = {}; berlinParts.formatToParts(new Date(t)).forEach(function (p) { parts[p.type] = p.value; });
    return { h: +parts.hour % 24, m: +parts.minute, wd: M.WEEKDAYS.indexOf(String(parts.weekday).slice(0, 3)) };
  };
  M.counts = function (p) { return p && !p.archived_at && (p.ms_played == null || p.ms_played >= M.MIN_MS); };
  M.msOf = function (p) { return p.ms_played != null ? p.ms_played : (p.duration_ms || 0); };
  M.hours = function (ms) { return Math.round(ms / 360000) / 10; };
  M.startOf = function (p) { return new Date(new Date(p.played_at).getTime() - M.msOf(p)).toISOString(); };

  /* ---- from Spotify's answers to music_plays rows ---- */
  // one item of GET /me/player/recently-played
  M.fromRecent = function (it) {
    var t = it && it.track; if (!t || !it.played_at || t.type === "episode") return null;
    var artists = (t.artists || []).filter(function (a) { return a && a.name; });
    return { played_at: M.sec(it.played_at), track_key: M.trackKey(t.id, t.name, artists[0] && artists[0].name), track_id: t.id || null, track_name: t.name || "Unknown track",
      artist_names: artists.map(function (a) { return a.name; }), artist_ids: artists.map(function (a) { return a.id || ""; }),
      album_name: (t.album && t.album.name) || null, album_id: (t.album && t.album.id) || null, duration_ms: t.duration_ms || null, ms_played: null, skipped: null, source: "api" };
  };
  // one entry of the streaming history files: extended ("Streaming_History_Audio_*.json": ts, ms_played,
  // master_metadata_*, spotify_track_uri) or the short account data ("StreamingHistory_music_*.json": endTime UTC,
  // artistName, trackName, msPlayed). Podcasts, audiobooks and entries without a track are skipped (null).
  M.fromHistory = function (e) {
    if (!e || typeof e !== "object") return null;
    var name, artist, album = null, id = null, ended, ms, skipped = null;
    if (e.ts !== undefined || e.master_metadata_track_name !== undefined) {
      name = e.master_metadata_track_name; artist = e.master_metadata_album_artist_name; album = e.master_metadata_album_album_name || null;
      var uri = String(e.spotify_track_uri || ""); id = /^spotify:track:([A-Za-z0-9]+)$/.test(uri) ? uri.split(":")[2] : null;
      ended = e.ts; ms = e.ms_played; skipped = e.skipped == null ? null : !!e.skipped;
      if (e.episode_name || e.spotify_episode_uri || e.audiobook_title) return null;
    } else if (e.endTime !== undefined) {
      name = e.trackName; artist = e.artistName; ended = String(e.endTime).replace(" ", "T") + (String(e.endTime).length <= 16 ? ":00Z" : "Z"); ms = e.msPlayed;
    } else return null;
    if (!name || !artist || !ended) return null;
    var at = M.sec(ended); if (!at) return null;
    return { played_at: at, track_key: M.trackKey(id, name, artist), track_id: id, track_name: String(name), artist_names: [String(artist)], artist_ids: [],
      album_name: album, album_id: null, duration_ms: null, ms_played: ms == null ? null : Math.max(0, Math.round(+ms) || 0), skipped: skipped, source: "history" };
  };
  // every entry of a list of parsed files -> rows, deduplicated inside the upload itself
  M.historyRows = function (lists) {
    var seen = {}, out = [], skipped = 0;
    (lists || []).forEach(function (list) { (Array.isArray(list) ? list : []).forEach(function (e) {
      var r = M.fromHistory(e); if (!r) { skipped++; return; }
      var k = r.played_at + "|" + r.track_key; if (seen[k]) return; seen[k] = 1; out.push(r);
    }); });
    out.sort(function (a, b) { return a.played_at < b.played_at ? -1 : a.played_at > b.played_at ? 1 : 0; });
    return { rows: out, notMusic: skipped };
  };
  // only the plays the planner does not have yet: the same track ending within its own length (+1 min) of a play
  // already saved is the same play (the API and the history files stamp the same play a little differently)
  M.onlyNew = function (rows, existing) {
    var by = {};
    (existing || []).forEach(function (p) { (by[p.track_key] || (by[p.track_key] = [])).push(new Date(p.played_at).getTime()); });
    var fresh = [], dup = 0;
    rows.forEach(function (r) {
      var t = new Date(r.played_at).getTime(), win = (r.ms_played || r.duration_ms || 240000) + 60000, list = by[r.track_key] || [];
      if (list.some(function (x) { return Math.abs(x - t) <= win; })) { dup++; return; }
      fresh.push(r); (by[r.track_key] || (by[r.track_key] = [])).push(t);
    });
    return { fresh: fresh, duplicates: dup };
  };

  /* ---- periods ---- */
  M.addDays = function (d, n) { var x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  // week (Mon–today), month (1st–today), year (1 Jan–today), all, or a day / a from–to range
  M.period = function (name, today) {
    var wd = (new Date(today + "T12:00:00Z").getUTCDay() + 6) % 7;
    if (name === "week") return { from: M.addDays(today, -wd), to: today, label: "this week" };
    if (name === "month") return { from: today.slice(0, 8) + "01", to: today, label: "this month" };
    if (name === "year") return { from: today.slice(0, 5) + "01-01", to: today, label: "this year" };
    if (name === "last7") return { from: M.addDays(today, -6), to: today, label: "the last 7 days" };
    if (name === "last30") return { from: M.addDays(today, -29), to: today, label: "the last 30 days" };
    return { from: "0000-01-01", to: "9999-12-31", label: "all time" };
  };
  M.inPeriod = function (plays, p) { return (plays || []).filter(function (x) { if (!M.counts(x)) return false; var d = M.day(x.played_at); return d >= p.from && d <= p.to; }); };

  /* ---- readings ---- */
  M.top = function (plays, by, n) {
    var m = {};
    plays.forEach(function (p) {
      var keys = by === "artist" ? (p.artist_names || []).slice(0, 1) : by === "album" ? (p.album_name ? [p.album_name] : []) : [p.track_key];
      keys.forEach(function (k) {
        var key = by === "track" ? k : M.artistKey(k);
        var o = m[key] || (m[key] = { key: key, name: by === "track" ? p.track_name : k, artist: by === "track" ? (p.artist_names || [])[0] || "" : undefined, plays: 0, ms: 0, last: null });
        o.plays++; o.ms += M.msOf(p); if (!o.last || p.played_at > o.last) o.last = p.played_at;
      });
    });
    return Object.keys(m).map(function (k) { var o = m[k]; o.hours = M.hours(o.ms); return o; })
      .sort(function (a, b) { return b.plays - a.plays || b.ms - a.ms || (a.name < b.name ? -1 : 1); }).slice(0, n || 10);
  };
  M.summary = function (plays) { var ms = 0, d = {}; plays.forEach(function (p) { ms += M.msOf(p); d[M.day(p.played_at)] = 1; }); return { plays: plays.length, hours: M.hours(ms), days: Object.keys(d).length }; };
  M.whenListening = function (plays) {
    var hours = new Array(24).fill(0), days = new Array(7).fill(0);
    plays.forEach(function (p) { var c = M.clock(p.played_at); hours[c.h]++; if (c.wd >= 0) days[c.wd]++; });
    return { hours: hours, weekdays: days };
  };
  // genres per month: { months: ["2026-01", ...], genres: [{ name, total, byMonth: [..] }] } (top n, the rest = other)
  M.genresOverTime = function (plays, artists, n) {
    var gmap = {}; (artists || []).forEach(function (a) { gmap[a.artist_key || M.artistKey(a.name)] = a.genres || []; });
    var months = {}, tot = {};
    plays.forEach(function (p) {
      var mo = M.day(p.played_at).slice(0, 7), gs = gmap[M.artistKey((p.artist_names || [])[0])] || [];
      var gen = gs.length ? gs[0] : "unknown";
      (months[mo] || (months[mo] = {}))[gen] = (months[mo][gen] || 0) + 1; tot[gen] = (tot[gen] || 0) + 1;
    });
    var ml = Object.keys(months).sort(), top = Object.keys(tot).filter(function (x) { return x !== "unknown"; }).sort(function (a, b) { return tot[b] - tot[a]; }).slice(0, n || 6);
    var genres = top.map(function (gname) { return { name: gname, total: tot[gname], byMonth: ml.map(function (mo) { return months[mo][gname] || 0; }) }; });
    var other = ml.map(function (mo) { var s = 0; Object.keys(months[mo]).forEach(function (k) { if (top.indexOf(k) < 0) s += months[mo][k]; }); return s; });
    if (other.some(function (x) { return x; })) genres.push({ name: "other or unknown", total: other.reduce(function (a, b) { return a + b; }, 0), byMonth: other, rest: true });
    return { months: ml, genres: genres };
  };
  // the genres of the top artists of a set of plays (for "what did I listen to": doom, groove…)
  M.genreTop = function (plays, artists, n) {
    var gmap = {}; (artists || []).forEach(function (a) { gmap[a.artist_key || M.artistKey(a.name)] = a.genres || []; });
    var c = {}; plays.forEach(function (p) { (gmap[M.artistKey((p.artist_names || [])[0])] || []).slice(0, 2).forEach(function (x) { c[x] = (c[x] || 0) + 1; }); });
    return Object.keys(c).sort(function (a, b) { return c[b] - c[a]; }).slice(0, n || 5).map(function (k) { return { name: k, plays: c[k] }; });
  };
  // artists heard for the first time inside the period (their first counted play ever falls in it)
  M.discoveries = function (allPlays, p, n) {
    var first = {};
    (allPlays || []).forEach(function (x) { if (!M.counts(x)) return; var a = (x.artist_names || [])[0]; if (!a) return; var k = M.artistKey(a); if (!first[k] || x.played_at < first[k].at) first[k] = { at: x.played_at, name: a, track: x.track_name }; });
    var inP = Object.keys(first).map(function (k) { return first[k]; }).filter(function (f) { var d = M.day(f.at); return d >= p.from && d <= p.to; });
    var playsBy = {}; M.inPeriod(allPlays, p).forEach(function (x) { var k = M.artistKey((x.artist_names || [])[0]); playsBy[k] = (playsBy[k] || 0) + 1; });
    return inP.map(function (f) { return { name: f.name, first: f.at, firstTrack: f.track, plays: playsBy[M.artistKey(f.name)] || 0 }; })
      .sort(function (a, b) { return b.plays - a.plays || (a.first < b.first ? -1 : 1); }).slice(0, n || 12);
  };
  // one day: plays in order (start, end, track, artist) + the top artists, for the Day page's lane and card
  M.dayPlays = function (plays, day) {
    var list = (plays || []).filter(function (x) { return M.counts(x) && (M.day(x.played_at) === day || M.day(M.startOf(x)) === day); })
      .sort(function (a, b) { return a.played_at < b.played_at ? -1 : 1; });
    return { day: day, plays: list.map(function (x) { return { start: M.startOf(x), end: x.played_at, track: x.track_name, artist: (x.artist_names || [])[0] || "", album: x.album_name }; }),
      top: M.top(list, "artist", 5), summary: M.summary(list) };
  };
  // listening sessions of one day as [startHour, endHour] (gaps under 10 minutes joined), for a thin lane
  M.lane = function (dayInfo, day, dayStartMs) {
    var out = [];
    dayInfo.plays.forEach(function (x) {
      var s = (new Date(x.start).getTime() - dayStartMs) / 3600000, e = (new Date(x.end).getTime() - dayStartMs) / 3600000;
      s = Math.max(0, s); e = Math.min(24, e); if (e <= s) return;
      var last = out[out.length - 1];
      if (last && s - last[1] <= 10 / 60) last[1] = Math.max(last[1], e); else out.push([s, e]);
    });
    return out;
  };
  // one artist: plays per month, first and last play, top tracks, and the concerts (experiences that name the artist)
  // with the plays in the 30 days before and after each
  M.artist = function (plays, name, experiences) {
    var k = M.artistKey(name);
    var mine = (plays || []).filter(function (x) { return M.counts(x) && (x.artist_names || []).some(function (a) { return M.artistKey(a) === k; }); });
    var months = {}; mine.forEach(function (x) { var mo = M.day(x.played_at).slice(0, 7); months[mo] = (months[mo] || 0) + 1; });
    var shows = (experiences || []).filter(function (e) { return !e.archived_at && M.linksArtist(e, name); }).map(function (e) {
      var d0 = M.addDays(e.date, -30), d1 = M.addDays(e.end_date || e.date, 30);
      var around = mine.filter(function (x) { var d = M.day(x.played_at); return d >= d0 && d <= d1; });
      var before = around.filter(function (x) { return M.day(x.played_at) < e.date; }).length;
      return { id: e.id, title: e.title, date: e.date, end_date: e.end_date || null, type: e.type, playsBefore: before, playsAfter: around.length - before };
    });
    return { name: mine.length ? mine[0].artist_names.filter(function (a) { return M.artistKey(a) === k; })[0] : name, plays: mine.length, hours: M.hours(mine.reduce(function (s, x) { return s + M.msOf(x); }, 0)),
      first: mine.length ? mine.reduce(function (a, x) { return x.played_at < a ? x.played_at : a; }, mine[0].played_at) : null,
      last: mine.length ? mine.reduce(function (a, x) { return x.played_at > a ? x.played_at : a; }, mine[0].played_at) : null,
      months: Object.keys(months).sort().map(function (mo) { return { month: mo, plays: months[mo] }; }), tracks: M.top(mine, "track", 8), concerts: shows };
  };
  // an experience links to an artist when it lists the artist, or (a concert) when its title names the artist as a word
  M.linksArtist = function (e, name) {
    var k = M.artistKey(name); if (!k) return false;
    if ((e.artists || []).some(function (a) { return M.artistKey(a) === k; })) return true;
    if (e.type !== "concert") return false;
    var t = " " + M.lower(e.title).replace(/[^\p{L}\p{N}]+/gu, " ") + " ", w = " " + k.replace(/[^\p{L}\p{N}]+/gu, " ").trim() + " ";
    return w.trim().length >= 3 && t.indexOf(w) >= 0;
  };
  // the artists an experience links to, among the artists the owner has played
  M.experienceArtists = function (e, artistNames) {
    var seen = {}, out = [];
    (e.artists || []).forEach(function (a) { var k = M.artistKey(a); if (!seen[k]) { seen[k] = 1; out.push(a); } });
    if (e.type === "concert") (artistNames || []).forEach(function (a) { var k = M.artistKey(a); if (!seen[k] && M.linksArtist({ type: "concert", title: e.title, artists: [] }, a)) { seen[k] = 1; out.push(a); } });
    return out;
  };
  // the best and the hardest days by the Spirit curve value, with what played on them. Gentle: no cause is claimed.
  M.moodDays = function (plays, curveByDay, n) {
    var days = Object.keys(curveByDay || {}).filter(function (d) { return curveByDay[d] != null; });
    var byDay = {}; (plays || []).forEach(function (x) { if (!M.counts(x)) return; var d = M.day(x.played_at); (byDay[d] || (byDay[d] = [])).push(x); });
    var withMusic = days.filter(function (d) { return byDay[d] && byDay[d].length; });
    var pick = function (list) { var all = []; list.forEach(function (d) { all = all.concat(byDay[d]); }); return { days: list.length, artists: M.top(all, "artist", 5) }; };
    var sorted = withMusic.slice().sort(function (a, b) { return curveByDay[b] - curveByDay[a]; }), k = Math.min(n || 10, Math.floor(sorted.length / 3));
    if (k < 2) return null;
    return { best: pick(sorted.slice(0, k)), hardest: pick(sorted.slice(-k)) };
  };

  /* ---- spoken ---- */
  M.say = function (o) {
    if (!o) return "";
    if (o.kind === "day") {
      if (!o.summary.plays) return "No music logged on " + o.label + ".";
      return "On " + o.label + " you played " + o.summary.plays + (o.summary.plays === 1 ? " track" : " tracks") + " (" + o.summary.hours + " hours), mostly " + o.top.slice(0, 3).map(function (a) { return a.name; }).join(", ") + ".";
    }
    if (o.kind === "top") {
      if (!o.summary.plays) return "No music logged " + o.label + ".";
      return "Your top artist " + o.label + " is " + o.artists[0].name + " (" + o.artists[0].plays + " plays)" + (o.artists[1] ? ", then " + o.artists.slice(1, 3).map(function (a) { return a.name; }).join(" and ") : "") + "; top track " + o.tracks[0].name + " by " + o.tracks[0].artist + ".";
    }
    if (o.kind === "artist") {
      if (!o.plays) return "No plays of " + o.name + " yet.";
      return o.name + ": " + o.plays + " plays since " + M.day(o.first) + (o.concerts.length ? ", and " + o.concerts.length + (o.concerts.length === 1 ? " concert" : " concerts") : "") + ".";
    }
    return "";
  };

  g.PPMusic = M;
  if (typeof module !== "undefined" && module.exports) module.exports = M;
})(typeof globalThis !== "undefined" ? globalThis : this);
