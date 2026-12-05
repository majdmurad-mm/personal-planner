/* PPMood.day: THE day mood. One function, used by the Day page, Spirit (its two-week graph, its week stat), the Year
   grid's Mood view and the connector (get_day, get_spirit_stat), so every place shows the same mood for a day.
   Pure: rows in, a mood out. No database, no DOM. Planner V2.2 (DECISIONS.md, "The day mood").

   INPUTS, in order of authority:
     1. The owner's own word: a day the owner set or corrected (day_moods), else the owner's check-in
        (health_checkins not from Claude: mood 1–5, else energy 1–5; emotion, emotion2).
        When it exists it ALWAYS wins: the score is that value alone.                      → "from your check-in"
     2. Read from conversation: personal summary cards' tone (−2…+2) and Claude's own check-ins (mood or energy 1–5).
     3. Note sentiment: the feeling tags on the day's notes (joyful 95 … angry 10).
     4. Body: last night's sleep score and the day's stress turned around (100 − stress).
   Without 1, the score is the weighted mean of what exists among 2–4: conversation × 3, notes × 2, body × 1.
   So a conversation reading leads, notes follow, and sleep and stress only steady it (or carry it alone).
                                                       → "from conversation + sleep and stress", "sleep and stress only" …
   SCALES (all 0–100): amplitude a (−2…+2) → 50 + 25a; 1–5 → (n − 1) ÷ 4 × 100; tone t → 50 + 25t.
   LABEL: 80+ Great · 65+ Good · 50+ Okay · 35+ Mixed · under 35 Low.
   AMPLITUDE (Spirit's −2…+2): the owner's own when set, else round((score − 50) ÷ 25).
   EMOTIONS: the owner's first ("you"), then those read from conversation (main × 2, second × 1), then note tags.
   No input at all → null (never a made-up mood). */
(function (g) {
  var M = {};
  M.EMOTIONS = ["happy", "calm", "sad", "angry", "anxious", "tired", "overwhelmed"];
  M.VALENCE = { joyful: 95, grateful: 90, motivated: 85, proud: 85, hopeful: 80, calm: 75, reflective: 60, neutral: 50, tired: 35, anxious: 25, stressed: 22, frustrated: 20, sad: 15, angry: 10 };
  M.TAG_EMOTION = { joyful: "happy", grateful: "happy", proud: "happy", hopeful: "happy", motivated: "happy", calm: "calm", reflective: "calm", tired: "tired", anxious: "anxious", stressed: "overwhelmed", frustrated: "angry", angry: "angry", sad: "sad" };
  M.WEIGHTS = { conversation: 3, notes: 2, body: 1 };
  var num = function (v) { return v == null || v === "" || isNaN(+v) ? null : +v; };
  var clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
  var mean = function (a) { return a.length ? a.reduce(function (s, v) { return s + v; }, 0) / a.length : null; };
  var five = function (n) { return (clamp(n, 1, 5) - 1) / 4 * 100; };
  var isEmo = function (e) { return M.EMOTIONS.indexOf(e) >= 0; };
  M.label = function (s) { return s == null ? null : s >= 80 ? "Great" : s >= 65 ? "Good" : s >= 50 ? "Okay" : s >= 35 ? "Mixed" : "Low"; };
  M.word = function (a) { return a == null ? null : a >= 1 ? "good" : a <= -1 ? "low" : "neutral"; };
  M.fromClaude = function (c) { return !!c && c.source === "claude"; };

  /* x: { own: day_moods row or null, checkins: [health_checkins rows of the day], cards: [personal cards of the day],
          sentiments: [note tags of the day], sleepScore, stressAvg } */
  M.day = function (x) {
    x = x || {};
    var own = x.own && !x.own.archived_at ? x.own : null, cks = (x.checkins || []).filter(function (c) { return c && !c.archived_at; });
    var mine = cks.filter(function (c) { return !M.fromClaude(c); }), theirs = cks.filter(M.fromClaude);
    var inputs = [], emo = [], seen = {};
    var addEmo = function (e, by, w) { if (!isEmo(e)) return; if (seen[e]) { seen[e].w += w; return; } seen[e] = { emotion: e, by: by, w: w }; emo.push(seen[e]); };

    // 1. the owner's own word
    var ownScore = null, ownKind = null, ownAmp = null;
    if (own && num(own.amplitude) != null) { ownAmp = clamp(Math.round(+own.amplitude), -2, 2); ownScore = 50 + 25 * ownAmp; ownKind = "set"; }
    else {
      var cm = mine.map(function (c) { return num(c.mood) != null ? five(+c.mood) : num(c.energy) != null ? five(+c.energy) : null; }).filter(function (v) { return v != null; });
      if (cm.length) { ownScore = mean(cm); ownKind = "checkin"; }
    }
    if (own) { addEmo(own.emotion, "you", 100); addEmo(own.emotion2, "you", 50); }
    mine.forEach(function (c) { addEmo(c.emotion, "you", 100); addEmo(c.emotion2, "you", 50); });

    // 2. read from conversation
    var conv = [];
    (x.cards || []).forEach(function (k) { if (num(k.tone) != null) conv.push(50 + 25 * clamp(+k.tone, -2, 2)); addEmo(k.emotion, "conversation", 2); addEmo(k.emotion2, "conversation", 1); });
    var nCards = (x.cards || []).filter(function (k) { return num(k.tone) != null; }).length;
    theirs.forEach(function (c) { var v = num(c.mood) != null ? five(+c.mood) : num(c.energy) != null ? five(+c.energy) : null; if (v != null) conv.push(v); addEmo(c.emotion, "conversation", 2); });
    // 3. notes
    var tags = (x.sentiments || []).filter(function (t) { return M.VALENCE[t] != null; });
    tags.forEach(function (t) { addEmo(M.TAG_EMOTION[t], "notes", 1); });
    // 4. body
    var body = [];
    if (num(x.sleepScore) != null) body.push(+x.sleepScore);
    if (num(x.stressAvg) != null) body.push(100 - +x.stressAvg);

    if (conv.length) inputs.push({ k: "conversation", name: "Read from conversation", v: Math.round(mean(conv)), w: M.WEIGHTS.conversation, t: nCards ? nCards + (nCards === 1 ? " personal card" : " personal cards") + " from Claude" : "how you sounded with Claude" });
    if (tags.length) inputs.push({ k: "notes", name: "Notes", v: Math.round(mean(tags.map(function (t) { return M.VALENCE[t]; }))), w: M.WEIGHTS.notes, t: tags.length + (tags.length === 1 ? " feeling tagged in your notes" : " feelings tagged in your notes") });
    if (body.length) inputs.push({ k: "body", name: "Sleep and stress", v: Math.round(mean(body)), w: M.WEIGHTS.body, t: [num(x.sleepScore) != null ? "sleep score " + Math.round(x.sleepScore) : null, num(x.stressAvg) != null ? "stress " + Math.round(x.stressAvg) : null].filter(Boolean).join(", ") });

    var score, basis, basisText, used;
    if (ownScore != null) {
      score = Math.round(ownScore); basis = "you"; basisText = ownKind === "set" ? "set by you" : "from your check-in";
      used = [{ k: "you", name: ownKind === "set" ? "Set by you" : "Your check-in", v: score, w: 1, t: ownKind === "set" ? "the mood you set for this day" : "your own check-in" }];
    } else if (inputs.length) {
      var w = inputs.reduce(function (s, p) { return s + p.w; }, 0);
      score = Math.round(inputs.reduce(function (s, p) { return s + p.v * p.w; }, 0) / w);
      var names = { conversation: "conversation", notes: "your notes", body: "sleep and stress" };
      basis = inputs.map(function (p) { return p.k; }).join("+");
      basisText = basis === "body" ? "sleep and stress only" : "from " + inputs.map(function (p) { return names[p.k]; }).join(" + ");
      used = inputs;
    } else if (!emo.length) return null;
    else { score = null; basis = "emotion"; basisText = emo[0].by === "you" ? "from your check-in" : "read from conversation"; used = []; }

    emo.sort(function (a, b) { var r = { you: 0, conversation: 1, notes: 2 }; return r[a.by] - r[b.by] || b.w - a.w || M.EMOTIONS.indexOf(a.emotion) - M.EMOTIONS.indexOf(b.emotion); });
    var amp = ownAmp != null ? ownAmp : score == null ? null : clamp(Math.round((score - 50) / 25), -2, 2);
    return {
      score: score, label: M.label(score), amplitude: amp, word: M.word(amp),
      emotions: emo.map(function (e) { return { emotion: e.emotion, by: e.by }; }),
      emotion: emo[0] ? emo[0].emotion : null, emotion2: emo[1] ? emo[1].emotion : null,
      basis: basis, basisText: basisText, fromYou: basis === "you", bodyOnly: basis === "body",
      inputs: used.map(function (p) { return { k: p.k, name: p.name, v: p.v, weight: p.w, t: p.t }; }),
      ignored: ownScore != null ? inputs.map(function (p) { return p.name; }) : []
    };
  };

  g.PPMood = M;
  if (typeof module !== "undefined" && module.exports) module.exports = M;
})(typeof globalThis !== "undefined" ? globalThis : this);
