/* PPSpirit: mood, life force and "what lifts you", in ONE place. The Spirit page, Home and the connector all load
   this file, so the numbers always agree. Pure functions: no database, no DOM. Rows come in as the tables store them.

   MOOD (one day): two dimensions.
     amplitude  -2 low · -1 somewhat low · 0 neutral · +1 good · +2 very good  (shown as low / neutral / good)
     emotion    one main, one optional second: happy, calm, sad, angry, anxious, tired, overwhelmed
   Each is resolved on its own, from the first source that has it:
     1. a day the owner set or corrected (day_moods)                       confirmed
     2. the owner's check-in (health_checkins: mood 1–5 → −2..+2, emotion)  confirmed
     3. a guess from that day's personal summary cards (weight 2) and journal entries (weight 1):
        amplitude = weighted mean of the cards' tone and the notes' mood tags, rounded; emotion = the most weighted one.
        Guesses are marked "guessed" and shown with a dashed outline until corrected.
   No source → no mood. Nothing is ever guessed from nothing. Sleep and stress are context only, never part of mood.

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
    var by = {}, at = function (d) { return by[d] || (by[d] = { mood: null, checkin: null, cards: [], practical: [], notes: [] }); };
    (raw.moods || []).forEach(function (m) { if (!m.archived_at && m.date) at(day(m.date)).mood = m; });
    (raw.checkins || []).forEach(function (c) { if (c.archived_at || !c.date) return; var o = at(day(c.date)); if (!o.checkin || (c.source === "me" && o.checkin.source !== "me")) o.checkin = c; });
    (raw.summaries || []).forEach(function (s) { if (s.archived_at || !s.date) return; (s.cards || []).forEach(function (c) { (c.kind === "personal" ? at(day(s.date)).cards : at(day(s.date)).practical).push(c); }); });
    (raw.journal || []).forEach(function (j) { if (!j.archived_at && j.date && (j.note_type || j.noteType || "reflection") === "reflection") at(day(j.date)).notes.push(j); });
    return by;
  };

  /* one day's mood from its indexed sources, or null */
  S.mood = function (o) {
    if (!o) return null;
    var out = { amplitude: null, emotion: null, emotion2: null, ampStatus: null, emoStatus: null, source: null, checkin: null };
    var m = o.mood, c = o.checkin;
    if (c && c.mood != null) out.checkin = +c.mood;
    // 1. the owner's own setting
    if (m && m.amplitude != null) { out.amplitude = +m.amplitude; out.ampStatus = m.status || "confirmed"; out.source = "you"; }
    if (m && isEmo(m.emotion)) { out.emotion = m.emotion; out.emotion2 = isEmo(m.emotion2) ? m.emotion2 : null; out.emoStatus = m.status || "confirmed"; out.source = out.source || "you"; }
    // 2. the check-in
    if (out.amplitude == null && c && c.mood != null) { out.amplitude = S.fromCheckin(c.mood); out.ampStatus = "confirmed"; out.source = out.source || "check-in"; }
    if (!out.emotion && c && isEmo(c.emotion)) { out.emotion = c.emotion; out.emotion2 = isEmo(c.emotion2) ? c.emotion2 : null; out.emoStatus = "confirmed"; out.source = out.source || "check-in"; }
    // 3. a guess from personal cards (×2) and journal mood tags (×1)
    if (out.amplitude == null || !out.emotion) {
      var wa = 0, sa = 0, em = {};
      (o.cards || []).forEach(function (k) {
        if (k.tone != null && !isNaN(+k.tone)) { sa += 2 * clamp(+k.tone, -2, 2); wa += 2; }
        if (isEmo(k.emotion)) em[k.emotion] = (em[k.emotion] || 0) + 2;
        if (isEmo(k.emotion2)) em[k.emotion2] = (em[k.emotion2] || 0) + 1;
      });
      (o.notes || []).forEach(function (j) {
        var tags = j.sentiment || [], any = false, lean = 0;
        tags.forEach(function (t) { var x = S.TAG[t]; if (!x) return; any = true; lean += x[1]; if (x[0]) em[x[0]] = (em[x[0]] || 0) + 1; });
        if (any) { sa += clamp(lean, -2, 2); wa += 1; }
      });
      if (out.amplitude == null && wa) { out.amplitude = clamp(Math.round(sa / wa), -2, 2); out.ampStatus = "guessed"; out.source = out.source || "summary and notes"; }
      if (!out.emotion) {
        var ks = Object.keys(em).sort(function (a, b) { return em[b] - em[a] || S.EMOTIONS.indexOf(a) - S.EMOTIONS.indexOf(b); });
        if (ks.length) { out.emotion = ks[0]; out.emotion2 = ks[1] && em[ks[1]] >= em[ks[0]] / 2 ? ks[1] : null; out.emoStatus = "guessed"; out.source = out.source || "summary and notes"; }
      }
    }
    if (out.amplitude == null && !out.emotion) return null;
    out.guessed = out.ampStatus === "guessed" || out.emoStatus === "guessed";
    out.word = S.word(out.amplitude);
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

  /* ---------- the stat ---------- */
  S.stat = function (raw, today) {
    var moods = S.moods(raw), w = S.week(moods, today), set = S.settings(raw.settings), lf = S.lifeForce(raw.experiences, today, set);
    return { mood: { avg: w.avg, word: w.word, emotion: w.emotion, words: w.words, trend: w.trend, known_days: w.known },
      life_force: lf ? { value: lf.value, trend: S.lifeTrend(raw.experiences, today, set), since_last: lf.sinceLast, explain: S.explain(lf) } : null, as_of: today };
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
