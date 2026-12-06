/* PPSpirit: mood, life force and "what lifts you", in ONE place. The Spirit page, Home and the connector all load
   this file, so the numbers always agree. Pure functions: no database, no DOM. Rows come in as the tables store them.

   MOOD (one day): two dimensions.
     amplitude  -2 low · -1 somewhat low · 0 neutral · +1 good · +2 very good  (shown as low / neutral / good)
     emotion    one main, one optional second: happy, calm, sad, angry, anxious, tired, overwhelmed
   Since V2.2 the day mood is PPMood.day (_shared/mood.js), the same function the Day page, the Year grid and the
   connector use: the owner's own word (day_moods, then the check-in) always wins; without it, personal cards read from
   conversation lead, then note sentiment, then sleep and stress. Anything not from the owner is "guessed" and shown
   with a dashed outline until corrected. No source → no mood.

   LIFE FORCE (0–100): a battery filled by experiences that happened, each a boost that halves every half_life days
   (21 by default), summed and capped at 100. Planned experiences count only once they happen.
     boost  travel: 25 + 5 per day away, at most 60 · concert 18 · event 14 · nice thing 9 · inspiration 6
            size multiplies: small × 0.6, medium × 1, big × 1.5 (travel is scaled by its length instead)
     value(day) = min(100, Σ boost × 0.5 ^ (days since it ended ÷ half_life))
   With nothing new the battery drains: after three half-lives (about 9 weeks) a boost is down to an eighth.
   No experiences ever logged → no value (blank, not 0). Boosts and the half-life are settings (spirit_settings). */
(function (g) {
  var S = {};
  S.EMOTIONS = ["happy", "calm", "sad", "angry", "anxious", "tired", "overwhelmed"];
  S.AMP_WORD = { "-2": "low", "-1": "low", "0": "neutral", "1": "good", "2": "good" };
  S.AMP_LONG = { "-2": "low", "-1": "somewhat low", "0": "neutral", "1": "good", "2": "very good" };
  S.TYPES = ["travel", "concert", "event", "nice", "inspiration"];
  S.TYPE_NAME = { travel: "travel", concert: "concert", event: "event", nice: "nice thing", inspiration: "inspiration" };
  S.DEFAULTS = { half_life_days: 21, boosts: { travel_base: 25, travel_per_day: 5, travel_max: 60, concert: 18, event: 14, nice: 9, inspiration: 6, small: 0.6, medium: 1, big: 1.5 } };
  /* note mood tags (My words) → emotion and a lean on the amplitude */
  S.TAG = { joyful: ["happy", 1], grateful: ["happy", 1], proud: ["happy", 1], hopeful: ["happy", 1], motivated: ["happy", 1], calm: ["calm", 1], reflective: ["calm", 0], neutral: [null, 0],
    tired: ["tired", -1], anxious: ["anxious", -1], stressed: ["overwhelmed", -1], frustrated: ["angry", -1], angry: ["angry", -1], sad: ["sad", -1] };

  var day = function (d) { return d ? String(d).slice(0, 10) : null; };
  var days = function (a, b) { return Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 864e5); };
  var add = function (d, n) { var x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  var clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
  var isEmo = function (e) { return S.EMOTIONS.indexOf(e) >= 0; };
  S.days = days; S.add = add;
  S.word = function (a) { return a == null ? null : S.AMP_WORD[String(clamp(Math.round(a), -2, 2))]; };
  S.fromCheckin = function (m) { return m == null || isNaN(+m) ? null : clamp(Math.round(+m) - 3, -2, 2); };

  /* index raw rows by day: { moods, checkins, summaries, journal } → { day: { mood, checkin, cards: [personal], notes: [] } } */
  S.index = function (raw) {
    var by = {}, at = function (d) { return by[d] || (by[d] = { mood: null, checkin: null, checkins: [], cards: [], practical: [], notes: [], health: null }); };
    (raw.moods || []).forEach(function (m) { if (!m.archived_at && m.date) at(day(m.date)).mood = m; });
    (raw.checkins || []).forEach(function (c) { if (c.archived_at || !c.date) return; var o = at(day(c.date)); o.checkins.push(c); if (c.source === "claude") return; if (!o.checkin || (c.source === "me" && o.checkin.source !== "me")) o.checkin = c; });
    (raw.summaries || []).forEach(function (s) { if (s.archived_at || !s.date) return; (s.cards || []).forEach(function (c) { (c.kind === "personal" ? at(day(s.date)).cards : at(day(s.date)).practical).push(c); }); });
    (raw.journal || []).forEach(function (j) { if (!j.archived_at && j.date && (j.note_type || j.noteType || "reflection") === "reflection") at(day(j.date)).notes.push(j); });
    (raw.health || []).forEach(function (h) { if (!h.archived_at && h.date && (h.sleep_score != null || h.stress_avg != null)) at(day(h.date)).health = h; });
    return by;
  };

  /* one day's mood from its indexed sources, or null: PPMood.day, reshaped for Spirit */
  S.mood = function (o) {
    if (!o) return null;
    var M = g.PPMood; if (!M) throw new Error("PPMood (_shared/mood.js) must load before spirit.js");
    var m = M.day({ own: o.mood, checkins: o.checkins || (o.checkin ? [o.checkin] : []), cards: o.cards, sentiments: [].concat.apply([], (o.notes || []).map(function (j) { return j.sentiment || []; })),
      sleepScore: o.health ? o.health.sleep_score : null, stressAvg: o.health ? o.health.stress_avg : null });
    if (!m) return null;
    var set = !!(o.mood && o.mood.amplitude != null), emoYou = !!(m.emotions[0] && m.emotions[0].by === "you");
    var out = { amplitude: m.amplitude, emotion: m.emotion, emotion2: m.emotion2,
      ampStatus: m.amplitude == null ? null : m.fromYou ? (set ? o.mood.status || "confirmed" : "confirmed") : "guessed",
      emoStatus: m.emotion ? (emoYou ? (o.mood && o.mood.emotion === m.emotion ? o.mood.status || "confirmed" : "confirmed") : "guessed") : null,
      source: m.fromYou ? (set ? "you" : "check-in") : m.bodyOnly ? "sleep and stress" : "summary and notes",
      checkin: o.checkin && o.checkin.mood != null ? +o.checkin.mood : null,
      score: m.score, label: m.label, basisText: m.basisText, bodyOnly: m.bodyOnly, emotions: m.emotions, inputs: m.inputs };
    var touched = !!(o.mood && (o.mood.amplitude != null || o.mood.emotion));
    if (touched) out.source = "you";
    // a day you corrected is yours (solid), even when only the emotion was set; its label still says how the level was worked out
    out.guessed = out.emoStatus === "guessed" || (out.ampStatus === "guessed" && !touched);
    out.word = m.word;
    return out;
  };
  S.moods = function (raw) { var by = S.index(raw), out = {}; Object.keys(by).forEach(function (d) { var m = S.mood(by[d]); if (m) out[d] = m; }); return out; };

  var count = function (arr) { var c = {}; arr.forEach(function (x) { if (x) c[x] = (c[x] || 0) + 1; }); return c; };
  var mean = function (arr) { return arr.length ? arr.reduce(function (a, b) { return a + b; }, 0) / arr.length : null; };
  /* the week ending on a day: { days: [7 × {date, mood}], avg, word, emotion, words, trend } */
  S.week = function (moods, today) {
    var list = [], prev = [];
    for (var i = 6; i >= 0; i--) { var d = add(today, -i); list.push({ date: d, mood: moods[d] || null }); }
    for (var k = 13; k >= 7; k--) { var p = moods[add(today, -k)]; if (p && p.amplitude != null) prev.push(p.amplitude); }
    var amps = list.filter(function (x) { return x.mood && x.mood.amplitude != null; }).map(function (x) { return x.mood.amplitude; });
    var emos = count(list.map(function (x) { return x.mood && x.mood.emotion; })), ks = Object.keys(emos).sort(function (a, b) { return emos[b] - emos[a]; });
    var avg = mean(amps), pavg = mean(prev), known = list.filter(function (x) { return x.mood; }).length;
    var words = null;
    if (known) {
      var main = ks[0], rest = ks.slice(1).filter(function (e) { return emos[e] >= 1; }).slice(0, 2);
      var num = ["no", "one", "two", "three", "four", "five", "six", "seven"];
      words = main ? (emos[main] >= Math.ceil(known / 2) ? "mostly " + main : main + " at times") : (S.word(avg) || "") + " days";
      if (rest.length) words += ", " + rest.map(function (e) { return num[emos[e]] + " " + e + (emos[e] > 1 ? " days" : " day"); }).join(", ");
    }
    return { days: list, known: known, avg: avg == null ? null : Math.round(avg * 10) / 10, word: S.word(avg), emotion: ks[0] || null, words: words,
      trend: avg == null || pavg == null ? null : avg - pavg > 0.3 ? "up" : pavg - avg > 0.3 ? "down" : "steady" };
  };

  /* ---------- life force ---------- */
  S.settings = function (row) {
    var b = Object.assign({}, S.DEFAULTS.boosts, (row && row.boosts) || {});
    return { half_life_days: row && row.half_life_days ? +row.half_life_days : S.DEFAULTS.half_life_days, boosts: b };
  };
  S.ended = function (e) { return day(e.end_date) || day(e.date); };
  S.boost = function (e, set) {
    var b = (set || S.settings()).boosts, mult = b[e.size || "medium"] || 1;
    if (e.type === "travel") { var n = e.end_date ? Math.max(1, days(day(e.date), day(e.end_date)) + 1) : 1; return Math.min(b.travel_max, b.travel_base + b.travel_per_day * n); }
    return (b[e.type] || 0) * mult;
  };
  S.happened = function (e, d) { return !e.archived_at && e.status !== "planned" && day(e.date) <= d; };
  S.lifeForce = function (exps, d, set) {
    set = set || S.settings(); var hl = set.half_life_days, parts = [], sum = 0, any = false;
    (exps || []).forEach(function (e) {
      if (e.archived_at) return; any = true;
      if (!S.happened(e, d)) return;
      var end = S.ended(e) > d ? d : S.ended(e), age = Math.max(0, days(end, d)), v = S.boost(e, set) * Math.pow(0.5, age / hl);
      sum += v; parts.push({ id: e.id, title: e.title, type: e.type, date: day(e.date), age: age, now: Math.round(v * 10) / 10, full: Math.round(S.boost(e, set) * 10) / 10 });
    });
    if (!any) return null;
    parts.sort(function (a, b) { return b.now - a.now; });
    var last = (exps || []).filter(function (e) { return S.happened(e, d); }).map(S.ended).filter(function (x) { return x <= d; }).sort().pop() || null;
    return { value: Math.round(Math.min(100, sum)), parts: parts, sinceLast: last ? days(last, d) : null };
  };
  S.lifeSeries = function (exps, today, n, set) { var out = []; for (var i = n - 1; i >= 0; i--) { var d = add(today, -i), v = S.lifeForce(exps, d, set); out.push({ date: d, value: v ? v.value : null }); } return out; };
  S.lifeTrend = function (exps, today, set) {
    var a = S.lifeForce(exps, today, set), b = S.lifeForce(exps, add(today, -14), set);
    return !a || !b ? null : a.value - b.value > 4 ? "up" : b.value - a.value > 4 ? "down" : "steady";
  };
  /* "Life force 62: the concert and the talk are fading; nothing new for 18 days." */
  S.explain = function (lf) {
    if (!lf) return "No life force yet: nothing has been logged as an experience.";
    var top = lf.parts.filter(function (p) { return p.now >= 1; }).slice(0, 2).map(function (p) { return p.title; });
    var fresh = lf.parts.some(function (p) { return p.age <= 7 && p.now >= 1; });
    var head = "Life force " + lf.value;
    if (!top.length) return head + ": nothing is lifting it right now" + (lf.sinceLast != null ? "; the last experience was " + lf.sinceLast + " days ago." : ".");
    return head + ": " + (top.length > 1 ? top[0] + " and " + top[1] : top[0]) + (fresh ? (top.length > 1 ? " are" : " is") + " still fresh" : (top.length > 1 ? " are" : " is") + " fading") +
      (lf.sinceLast != null && lf.sinceLast > 7 ? "; nothing new for " + lf.sinceLast + " days." : ".");
  };

  /* ---------- what lifts you: a pattern, not a cause ---------- */
  S.MIN_EXAMPLES = 5;
  S.lifts = function (moods, exps, closeIds, names) {
    var all = Object.keys(moods).map(function (d) { return moods[d].amplitude; }).filter(function (a) { return a != null; }), base = mean(all);
    if (base == null) return { base: null, types: [], people: [] };
    var after = function (d0) { var v = []; for (var i = 1; i <= 3; i++) { var m = moods[add(d0, i)]; if (m && m.amplitude != null) v.push(m.amplitude); } return mean(v); };
    var group = function (keyOf) {
      var g = {};
      (exps || []).forEach(function (e) { if (!S.happened(e, "9999-12-31")) return; var a = after(S.ended(e)); if (a == null) return; keyOf(e).forEach(function (k) { (g[k] = g[k] || []).push(a); }); });
      return Object.keys(g).map(function (k) { return { key: k, n: g[k].length, avg: Math.round(mean(g[k]) * 100) / 100, diff: Math.round((mean(g[k]) - base) * 100) / 100 }; });
    };
    var types = group(function (e) { return [e.type]; }).filter(function (x) { return x.n >= S.MIN_EXAMPLES; }).sort(function (a, b) { return b.diff - a.diff; });
    var close = closeIds || [];
    var people = group(function (e) { return (e.people || []).filter(function (id) { return close.indexOf(id) >= 0; }); })
      .filter(function (x) { return x.n >= S.MIN_EXAMPLES; }).map(function (x) { x.name = (names || {})[x.key] || ""; return x; }).sort(function (a, b) { return b.diff - a.diff; });
    return { base: Math.round(base * 100) / 100, types: types, people: people, hidden: group(function (e) { return [e.type]; }).filter(function (x) { return x.n < S.MIN_EXAMPLES; }).length };
  };

  /* ---------- V2.7: the Spirit curve (the Spirit row's main line on the Life timeline) ----------
     One value per day, from -1 (as low as a big hard moment) to +1 (as high as a big high one), 0 = the baseline.
     MOMENTS: Spirit milestones and chapters the owner gave a direction (high or low) and a strength (1–3).
       a point     a short raised-cosine bump around its day, 12 days wide per strength, then back on the baseline
       a stretch   (milestone with until, or a chapter) eases in over 5 days, holds its full depth for its whole length,
                   then eases back gradually over 30 days per strength
       V2.9.3 SHAPE of a stretch (milestones.shape / life_chapters.shape, with an optional peak day between start and end):
         flat      (null, the default) as above
         fading    deepest (or highest) at its peak, then easing back to the baseline by its end ("it got better each
                   year"); without a peak it is deepest at its start. With a peak it goes down from its start to the peak.
         building  rising from its start to its peak (default: its end), holding to the end, then the usual tail.
         Every join is a raised cosine (the ease-in starts at least 5 days before the peak), so the line has no steps.
         An ongoing stretch: fading with a peak goes down to the peak, then lifts slowly from there; building rises to its
         peak and holds (no slow lift); flat (and fading without a peak) lift slowly from the start, as before.
       ongoing     (milestone ongoing, or a chapter without an end) holds up to today and lifts only slowly: its depth
                   is strength/3 × 1 / (1 + years since it began / 4)
       Lows and highs combine as (the highest high) + (the lowest low), so overlapping lows never deepen each other and a
       hard time running into another stays one continuous line.
     DAILY MOOD (PPMood.day via S.moods: the owner's word, then the reading from conversation, then sleep and stress):
       amplitude / 2, a weighted average over the 7 days around a day (weights 1 2 3 4 3 2 1, the day itself counts
       most, so one hard day inside a good run still dips clearly); days without a mood are skipped, never 0.
     BLEND (V2.9.1): n = the days of those 7 (up to today) that have a mood, slots = the days counted;
       w = min(1, 2 × n / slots). Where w is 0 (no mood near: most of the past) the moments shape the line exactly as
       above; from half the days logged the mood sets it; in between the two are mixed, so there is no jump.
         value = (1 − w) × moments + w × (mood + pull)
     PULL (V2.9.1, replaces the V2.7 bound): where daily mood exists it leads. A stretch (dated or ongoing) only adds a
       gentle pull towards its side, never a floor or a ceiling:
         pull = Σ stretch value(d) × 0.25 × 0.5 ^ (days since the stretch began ÷ 182)
       taken as (the strongest high pull) + (the strongest low pull): at most a quarter of the stretch's depth, halving
       every six months. So a run of good days lifts the line above the baseline and a hard day still shows as hard.
       A long low stretch stays visible as a soft shaded band behind the line (S.lowBands) and its markers.
     WORD: S.curveWord(value, recent) where recent = S.recentMood (the mean amplitude of the last 7 logged days within
       three weeks). The word never contradicts the mood: recent ≥ +0.3 → never "below", recent ≤ −0.3 → never "above"
       (it says "near your baseline" instead).
     The Spirit page, get_spirit_stat and the Life map all call this. */
  S.CURVE = { pointDays: 12, easeIn: 5, tailDays: 30, liftYears: 4, pull: 0.25, pullHalfLifeDays: 182, guard: 0.3, guardDays: 21, guardCount: 7 };
  var dateOf = function (r) { if (r.date) return day(r.date); if (r.start_date) return day(r.start_date); if (r.year) return r.year + "-" + (r.month ? (r.month < 10 ? "0" : "") + r.month : "01") + "-01"; return null; };
  /* V2.9.3: a stretch's shape: flat (also for null or anything unknown), fading or building */
  S.SHAPES = ["flat", "fading", "building"];
  S.shape = function (x) { return x === "fading" || x === "building" ? x : "flat"; };
  var ease = function (x) { return 0.5 * (1 - Math.cos(Math.PI * Math.max(0, Math.min(1, x)))); };   // 0 → 1, no corners
  /* the moments in milestones and chapters (rows as stored, or as metro/the page shape them) */
  S.moments = function (milestones, chapters) {
    var out = [];
    (milestones || []).forEach(function (m) {
      if (m.archived_at || (m.direction !== "high" && m.direction !== "low")) return; var d = dateOf(m); if (!d) return;
      out.push({ id: m.id, title: m.title, start: d, end: m.ongoing ? null : day(m.until) || null, ongoing: !!m.ongoing, stretch: !!(m.ongoing || m.until), dir: m.direction === "high" ? 1 : -1, amp: +m.strength || 2, shape: S.shape(m.shape), peak: day(m.peak) });
    });
    (chapters || []).forEach(function (c) {
      if (c.archived_at || (c.direction !== "high" && c.direction !== "low")) return; var d = day(c.start_date || c.start); if (!d) return;
      var e = day(c.end_date || c.end); out.push({ id: c.id, title: c.title, start: d, end: e || null, ongoing: !e, stretch: true, dir: c.direction === "high" ? 1 : -1, amp: +c.strength || 2, shape: S.shape(c.shape), peak: day(c.peak) });
    });
    return out;
  };
  /* one moment's value on day d (signed) */
  S.momentAt = function (m, d, today) {
    var C = S.CURVE, A = m.dir * m.amp / 3, rel = days(m.start, d);
    if (!m.stretch) { var hw = C.pointDays * m.amp, dd = Math.abs(rel); return dd < hw ? A * 0.5 * (1 + Math.cos(Math.PI * dd / hw)) : 0; }
    // V2.9.3: rise from r0 to the peak P, hold to H, then ease back over F days (flat: P = 0, H = the end, F = the tail)
    var shape = S.shape(m.shape), len = m.ongoing ? null : days(m.start, m.end), pk = shape !== "flat" && m.peak ? days(m.start, m.peak) : null;
    if (pk != null) { if (pk < 0) pk = 0; if (len != null && pk > len) pk = len; }
    var P = shape === "building" ? (pk != null ? pk : len != null ? len : 0) : shape === "fading" ? (pk || 0) : 0, r0 = Math.min(0, P - C.easeIn);
    if (rel >= 0 && m.ongoing && d > today) return 0;
    if (rel <= r0) return 0;
    if (rel < P) return A * ease((rel - r0) / (P - r0));
    if (m.ongoing) return shape === "building" ? A : A / (1 + (rel - P) / 365.25 / C.liftYears);
    var H = shape === "fading" ? P : len, F = shape === "fading" ? Math.max(len - P, C.easeIn) : C.tailDays * m.amp;
    if (rel <= H) return A;
    var after = rel - H; return after < F ? A * (1 - ease(after / F)) : 0;
  };
  /* the moments alone on day d: { hi, lo, v } */
  S.momentsAt = function (moments, d, today) {
    var hi = 0, lo = 0; (moments || []).forEach(function (m) { var v = S.momentAt(m, d, today); if (v > hi) hi = v; if (v < lo) lo = v; });
    return { hi: hi, lo: lo, v: Math.max(-1, Math.min(1, hi + lo)) };
  };
  /* V2.9.1: the gentle pull of the stretches on a mood day (signed): a quarter of each stretch's value, halving every
     six months since it began; the strongest high plus the strongest low, like the moments themselves */
  S.pullAt = function (stretches, d, today) {
    var C = S.CURVE, hi = 0, lo = 0;
    (stretches || []).forEach(function (m) {
      var v = S.momentAt(m, d, today); if (!v) return;
      v *= C.pull * Math.pow(0.5, Math.max(0, days(m.start, d)) / C.pullHalfLifeDays);
      if (v > hi) hi = v; if (v < lo) lo = v;
    });
    return hi + lo;
  };
  /* the curve from..to (dates): [{ date, value, moments, mood (that day's amplitude / 2, or null), w }] */
  S.curve = function (o) {
    var moods = o.moods || {}, mo = o.moments || [], st = mo.filter(function (m) { return m.stretch; }), today = o.today, out = [], amp = function (d) { var m = moods[d]; return m && m.amplitude != null ? m.amplitude / 2 : null; };
    var to = o.to && o.to < today ? o.to : today;
    for (var d = o.from; d <= to; d = add(d, 1)) {
      var ms = S.momentsAt(mo, d, today), sum = 0, wt = 0, n = 0, slots = 0;
      for (var k = -3; k <= 3; k++) { var dk = add(d, k); if (dk > today) continue; slots++; var a = amp(dk); if (a != null) { var wk = 4 - Math.abs(k); sum += a * wk; wt += wk; n++; } }
      var w = slots ? Math.min(1, 2 * n / slots) : 0, v = ms.v;
      if (n) v = Math.max(-1, Math.min(1, (1 - w) * ms.v + w * (sum / wt + S.pullAt(st, d, today))));   // mood leads; stretches only pull
      out.push({ date: d, value: Math.round(v * 1000) / 1000, moments: Math.round(ms.v * 1000) / 1000, mood: amp(d), w: Math.round(w * 100) / 100 });
    }
    return out;
  };
  /* V2.9.1: the low stretches (dated or ongoing) that touch from..to, for the soft shaded band behind the curve.
     [{ start, end, ongoing }] clipped to the range; overlapping ones are merged. No values, no words. */
  S.lowBands = function (moments, from, to) {
    var list = (moments || []).filter(function (m) { return m.stretch && m.dir < 0; }).map(function (m) {
      var e = m.ongoing || !m.end ? to : m.end; return { start: m.start < from ? from : m.start, end: e > to ? to : e, ongoing: !!m.ongoing || !m.end };
    }).filter(function (b) { return b.start <= b.end && b.end >= from && b.start <= to; }).sort(function (a, b) { return a.start < b.start ? -1 : 1; });
    var out = []; list.forEach(function (b) { var p = out[out.length - 1]; if (p && b.start <= p.end) { if (b.end > p.end) p.end = b.end; p.ongoing = p.ongoing || b.ongoing; } else out.push(b); });
    return out;
  };
  /* V2.9.1: the mean amplitude (-2..+2) of the last 7 logged mood days within three weeks up to today, or null */
  S.recentMood = function (moods, today) {
    var C = S.CURVE, v = [];
    for (var i = 0; i < C.guardDays && v.length < C.guardCount; i++) { var m = (moods || {})[add(today, -i)]; if (m && m.amplitude != null) v.push(m.amplitude); }
    return mean(v);
  };
  /* a calm word for a curve value (no scores, no "improving": just where the line is). V2.9.1: with recent (S.recentMood)
     the word never contradicts the logged days: good recent days are never "below", hard ones never "above". */
  S.curveWord = function (v, recent) {
    if (v == null) return null;
    var w = v <= -0.15 ? "below your baseline" : v >= 0.15 ? "above your baseline" : "near your baseline";
    if (recent != null && ((recent >= S.CURVE.guard && v <= -0.15) || (recent <= -S.CURVE.guard && v >= 0.15))) w = "near your baseline";
    return w;
  };
  S.CURVE_LEGEND = "Spirit: daily mood where logged, otherwise your high and low moments.";

  /* ---------- the stat ---------- */
  S.stat = function (raw, today) {
    var moods = S.moods(raw), w = S.week(moods, today), set = S.settings(raw.settings), lf = S.lifeForce(raw.experiences, today, set);
    var cv = S.curve({ moods: moods, moments: S.moments(raw.milestones, raw.chapters), from: add(today, -6), to: today, today: today });
    var now = cv.length ? cv[cv.length - 1] : null, wk = cv.length ? cv.reduce(function (a, b) { return a + b.value; }, 0) / cv.length : null;
    return { mood: { avg: w.avg, word: w.word, emotion: w.emotion, words: w.words, trend: w.trend, known_days: w.known },
      life_force: lf ? { value: lf.value, trend: S.lifeTrend(raw.experiences, today, set), since_last: lf.sinceLast, explain: S.explain(lf) } : null,
      curve: now ? { today: now.value, week_avg: Math.round(wk * 1000) / 1000, word: S.curveWord(now.value, S.recentMood(moods, today)), from_mood: now.w, legend: S.CURVE_LEGEND } : null, as_of: today };
  };
  /* one or two gentle sentences, no journal text */
  S.say = function (st) {
    var m = st.mood, l = st.life_force, a;
    if (!m.known_days) a = "There's no mood for the past week yet";
    else a = "Your week felt " + (m.word || "mixed") + (m.words ? ", " + m.words : "") + (m.trend === "up" ? ", a little lighter than the week before" : m.trend === "down" ? ", a little heavier than the week before" : "");
    var b = l ? "Life force is at " + l.value + (l.trend === "up" ? " and rising" : l.trend === "down" ? " and slowly fading" : "") + (l.since_last != null && l.since_last > 14 ? "; nothing new for " + l.since_last + " days, so something you enjoy would refill it." : ".") : "Life force starts once you log an experience.";
    return a + ". " + b;
  };

  g.PPSpirit = S;
  if (typeof module !== "undefined" && module.exports) module.exports = S;
})(typeof globalThis !== "undefined" ? globalThis : this);
