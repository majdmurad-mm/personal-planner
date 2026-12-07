/* PPPeopleScore: the connection score and the bands of the People constellation, in ONE place.
   The People page (people/*.js) and the connector (planner-mcp) both load this file, so the map, the table,
   explain_connection and get_people_stat always agree. Pure functions: no database, no DOM.

   THE FORMULA (also written down in DECISIONS.md, "People redesign")
   score (0–100) = 0.50 × tie + 0.25 × tone + 0.25 × contact

   tie (0–100), the kind and depth of the bond: 60 % the circle the owner placed them in (1 → 100, 2 → 75, 3 → 50,
       4 → 28, 5 → 15) and 40 % their tie type (strong 95 · steady 70 · faint 42 · strained 22 · conflict 8; steady
       when not set). Never placed in a circle: counted as Wider (28), so nobody starts close without a reason.
   tone (0–100), how things sound lately, from every mention: notes and day summaries that name or link the person,
       and the situation notes on their panel (those count 1.5×). Each mention is positive (+1), neutral (0) or
       strained (−1): words in the sentences that name the person, else the note's own mood tags (±0.5).
       Recent mentions weigh more: weight = e^(−age in days / 45). tone = 50 + 50 × weighted mean × confidence,
       confidence = min(1, total weight / 1.2), so one old remark barely moves it. No mentions: 50 (neutral).
   contact (0–100), recency and frequency: the last contact or mention, whichever is later.
       recency = 100 × e^(−days / τ), τ = 2 × their rhythm (at least 14 days) or 60 days without one;
       frequency = 100 × min(1, distinct days with a mention or contact in the last 90 days / 8).
       contact = 0.7 × recency + 0.3 × frequency. Never any contact or mention on record: 30 (unknown leans quiet).

   BANDS: inner ≥ 66 · close ≥ 53 · good ≥ 45 · wider below 45. With no signals at all, everyone lands in the band of
   their circle (circle 1 → 69, 2 → 56, 3 → 49, 4 → 42, 5 → 38, all 3+ points clear of a line); notes and contact
   then move them from there.
   MOVEMENT (settle): a pin always wins. Otherwise a person moves at most one band at a time and only when the score
   is 3 points past the line (no flicker). Inward moves happen at once; outward moves wait until they have been in
   their band for 21 days, so someone who is not mentioned drifts out slowly, a band at a time, never suddenly.
   The first time a person is scored they keep the band they had (their old circle); they are only placed by the
   score if they had none. */
(function (g) {
  var S = {};
  S.VERSION = 1;
  S.W = { tie: 0.5, tone: 0.25, contact: 0.25 };
  S.BANDS = [null, { n: 1, key: "inner", name: "Inner" }, { n: 2, key: "close", name: "Close" }, { n: 3, key: "good", name: "Good" }, { n: 4, key: "wider", name: "Wider" }];
  S.CUT = { 1: 66, 2: 53, 3: 45 };          // lowest score for bands 1, 2, 3 (below 45 is band 4)
  S.MARGIN = 3; S.OUT_WAIT = 21; S.ARROW_DAYS = 30; S.HALF = 45;
  S.TIE = { strong: 95, ok: 70, weak: 42, strained: 22, conflict: 8 };
  S.TIE_NAME = { strong: "strong", ok: "steady", weak: "faint", strained: "strained", conflict: "conflict" };
  S.CIRCLE_TIE = { 1: 100, 2: 75, 3: 50, 4: 28, 5: 15 }; S.UNKNOWN_CONTACT = 30;
  S.QUIET = { 1: 30, 2: 60 };               // days without a mention before an inner / close person needs attention

  var POS = ("great good lovely love loved loving happy glad grateful thankful thanks fun laughed laugh enjoyed enjoy nice warm kind " +
    "supportive support helped helpful close closer proud wonderful amazing celebrated celebrate reconnected caught-up hug hugged " +
    "trust trusted fine better calm peaceful sweet care cared caring generous inspiring inspired excited beautiful best " +
    "schön toll super gut lieb freude dankbar gefreut").split(" ");
  var NEG = ("argued argument fight fought angry upset annoyed hurt hurtful ignored ignoring distant cold tense tension conflict " +
    "rude disappointed disappointing frustrated frustrating blame blamed shouted yelled awkward strained sad worried worry " +
    "stress stressed stressful difficult hard toxic lied lie betrayed jealous resent resentful cancelled ghosted silent silence " +
    "drama rift falling-out apart avoid avoided avoiding sorry problem problems issue issues " +
    "streit sauer wütend enttäuscht schwierig traurig").split(" ");
  var POS_TAG = { motivated: 1, grateful: 1, joyful: 1, calm: 1, hopeful: 1, proud: 1 }, NEG_TAG = { tired: 0, anxious: 1, stressed: 1, frustrated: 1, sad: 1, angry: 1 };
  var POS_MOOD = /^(good|great|positive|warm|close|happy|better)$/i, NEG_MOOD = /^(bad|tense|strained|negative|cold|hard|difficult|worse)$/i;

  var day = function (d) { return d ? String(d).slice(0, 10) : null; };
  var days = function (a, b) { return Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 864e5); };
  var add = function (d, n) { var x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  var clamp = function (v) { return Math.max(0, Math.min(100, Math.round(v))); };
  S.days = days; S.add = add;

  S.bandOf = function (score) { return score == null ? null : score >= S.CUT[1] ? 1 : score >= S.CUT[2] ? 2 : score >= S.CUT[3] ? 3 : 4; };
  S.bandName = function (b) { return S.BANDS[b] ? S.BANDS[b].name : ""; };
  S.toneWord = function (t) { return t == null ? "neutral" : t >= 60 ? "positive" : t <= 40 ? "strained" : "neutral"; };

  /* Words → +1 / 0 / −1. Only the sentences that name the person count when there are any. */
  S.toneOfText = function (text, names) {
    var low = String(text || "").toLowerCase(), sents = low.split(/(?<=[.!?\n])\s+/), ns = (names || []).filter(Boolean);
    var hit = ns.length ? sents.filter(function (s) { return ns.some(function (n) { return s.indexOf(n) !== -1; }); }) : [];
    var words = (hit.length ? hit.join(" ") : low).replace(/[^a-zäöüß\s-]/g, " ").split(/\s+/);
    var p = 0, n = 0, neg = false;
    words.forEach(function (w) {
      if (w === "not" || w === "no" || w === "never" || w === "nicht" || w === "kein" || w === "keine") { neg = true; return; }
      if (POS.indexOf(w) !== -1) { if (neg) n++; else p++; } else if (NEG.indexOf(w) !== -1) { if (neg) p += 0.5; else n++; }
      neg = false;
    });
    return p > n ? 1 : n > p ? -1 : 0;
  };
  S.toneOfTags = function (tags) {
    var p = 0, n = 0; (tags || []).forEach(function (t) { if (POS_TAG[t]) p++; if (NEG_TAG[t]) n++; });
    return p > n ? 0.5 : n > p ? -0.5 : 0;
  };

  /* Which people each note names: links first, then the full name, then a first name (3+ letters) that only one person has, as a whole word. */
  S.nameKeys = function (people) {
    var first = {};
    (people || []).forEach(function (p) { var f = String(p.name || "").trim().toLowerCase().split(/\s+/)[0]; if (f && f.length >= 3) first[f] = (first[f] || 0) + 1; });
    var out = {};
    (people || []).forEach(function (p) {
      var full = String(p.name || "").trim().toLowerCase(), f = full.split(/\s+/)[0], k = [];
      if (full.length >= 3) k.push(full);
      if (f && f !== full && first[f] === 1) k.push(f);
      out[p.id] = k;
    });
    return out;
  };
  var wordIn = function (low, n) { var i = low.indexOf(n); while (i !== -1) { var a = low.charAt(i - 1), b = low.charAt(i + n.length); if (!/[a-zäöüß]/.test(a) && !/[a-zäöüß]/.test(b)) return true; i = low.indexOf(n, i + 1); } return false; };

  /* Every mention per person: { date, tone, w (weight factor), kind }. notes: journal rows (date, title, text,
     linked_objects | linkedObjects, sentiment, archived_at). situations: person_situations rows. */
  /* V2.9.6: named scoreMentions (was mentions, which V2.9.2's panel list below overwrote, so tone stopped counting). */
  S.scoreMentions = function (people, notes, situations) {
    var keys = S.nameKeys(people), by = {};
    (people || []).forEach(function (p) { by[p.id] = []; });
    (notes || []).forEach(function (j) {
      if (j.archived_at || j.archivedAt) return;
      var low = ((j.title || "") + "\n" + (j.text || "")).toLowerCase(), links = (j.linked_objects || j.linkedObjects || []).filter(function (o) { return o && o.kind === "person"; }).map(function (o) { return o.id; });
      (people || []).forEach(function (p) {
        var ks = keys[p.id] || [], named = ks.some(function (k) { return wordIn(low, k); });
        if (!named && links.indexOf(p.id) === -1) return;
        var t = S.toneOfText(low, ks); if (t === 0) t = S.toneOfTags(j.sentiment);
        by[p.id].push({ date: day(j.date), tone: t, w: 1, kind: "note" });
      });
    });
    (situations || []).forEach(function (s) {
      if (s.archived_at || !by[s.person_id]) return;
      var t = s.mood && POS_MOOD.test(s.mood) ? 1 : s.mood && NEG_MOOD.test(s.mood) ? -1 : S.toneOfText(s.text, []);
      by[s.person_id].push({ date: day(s.noted_on || s.created_at), tone: t, w: 1.5, kind: "situation" });
    });
    return by;
  };

  /* One person's score on a given day. p: people row (snake_case or the page's camelCase). ms: their mentions. */
  S.compute = function (p, ms, today) {
    ms = (ms || []).filter(function (m) { return m.date && m.date <= today; });
    var q = p.quality, circle = p.circle, qv = S.TIE[q] != null ? S.TIE[q] : S.TIE.ok, cv = S.CIRCLE_TIE[circle] != null ? S.CIRCLE_TIE[circle] : S.CIRCLE_TIE[4];
    var tieV = Math.round(0.6 * cv + 0.4 * qv);
    var tieType = S.TIE_NAME[q] || "steady (not set)";
    var sw = 0, st = 0, pos = 0, neu = 0, neg = 0;
    ms.forEach(function (m) { var w = m.w * Math.exp(-days(m.date, today) / S.HALF); sw += w; st += w * m.tone; if (days(m.date, today) <= 90) { if (m.tone > 0) pos++; else if (m.tone < 0) neg++; else neu++; } });
    var tone = sw ? clamp(50 + 50 * (st / sw) * Math.min(1, sw / 1.2)) : 50;
    var lc = day(p.last_contact_at || p.lastContactAt), lm = ms.reduce(function (a, m) { return !a || m.date > a ? m.date : a; }, null);
    var last = lc && (!lm || lc > lm) ? lc : lm, rhythm = p.rhythm_days || p.rhythmDays || null, tau = rhythm ? Math.max(14, rhythm * 2) : 60;
    var dset = {}; ms.forEach(function (m) { if (days(m.date, today) <= 90) dset[m.date] = 1; }); if (lc && lc <= today && days(lc, today) <= 90) dset[lc] = 1;
    var nDays = Object.keys(dset).length, since = last && last <= today ? days(last, today) : null;
    var contact = since == null ? S.UNKNOWN_CONTACT : clamp(0.7 * 100 * Math.exp(-since / tau) + 0.3 * 100 * Math.min(1, nDays / 8));
    var score = clamp(S.W.tie * tieV + S.W.tone * tone + S.W.contact * contact);
    return { score: score, band: S.bandOf(score), parts: { tie: tieV, tone: tone, contact: contact },
      tieType: tieType, toneWord: S.toneWord(tone), mentions90: pos + neu + neg, pos: pos, neu: neu, neg: neg,
      lastSeen: last && last <= today ? last : null, daysSince: since, lastMention: lm, v: S.VERSION };
  };

  /* Where the person sits after today's score. prev: { band, band_since, band_pin }. */
  S.settle = function (prev, score, today) {
    var b = prev.band || null, since = prev.band_since || null, pin = prev.band_pin || null;
    if (pin) return { band: pin, since: b === pin ? (since || today) : today, moved: b !== pin ? { from: b, to: pin, reason: "pin" } : null, pinned: true };
    if (!b) { var f = S.bandOf(score); return { band: f, since: today, moved: f ? { from: null, to: f, reason: "first" } : null }; }
    if (!since) return { band: b, since: today, moved: null };
    if (b > 1 && score >= S.CUT[b - 1] + S.MARGIN) return { band: b - 1, since: today, moved: { from: b, to: b - 1, reason: "score" } };
    if (b < 4 && score < S.CUT[b] - S.MARGIN && days(since, today) >= S.OUT_WAIT) return { band: b + 1, since: today, moved: { from: b, to: b + 1, reason: "score" } };
    return { band: b, since: since, moved: null };
  };

  /* "in" / "out" / null: the arrow next to someone who changed band in the last 30 days. history: their rows. */
  S.arrow = function (history, today) {
    var h = (history || []).filter(function (x) { return !x.archived_at && x.from_band && x.to_band && x.reason !== "first" && days(day(x.changed_on), today) <= S.ARROW_DAYS; })
      .sort(function (a, b) { return String(b.changed_on).localeCompare(String(a.changed_on)); })[0];
    return h ? (h.to_band < h.from_band ? "in" : h.to_band > h.from_band ? "out" : null) : null;
  };

  /* Everyone at once: { id: result } plus the band each sits in (pin wins). */
  S.all = function (people, notes, situations, today) {
    var ms = S.scoreMentions(people, notes, situations), out = {};
    (people || []).forEach(function (p) { var r = S.compute(p, ms[p.id], today); r.pin = p.band_pin || p.bandPin || null; r.effBand = r.pin || p.band || r.band; out[p.id] = r; });
    return out;
  };

  /* The sentence explain_connection gives (and the page shows under the score). */
  S.explain = function (p, r) {
    var b = p.band_pin || p.bandPin || p.band || r.band, bits = [];
    bits.push("tone " + r.toneWord + (r.mentions90 ? " from " + r.mentions90 + " mention" + (r.mentions90 > 1 ? "s" : "") + " in 90 days" : " (no recent mentions)"));
    bits.push(r.daysSince == null ? "no contact on record" : r.daysSince === 0 ? "in touch today" : "last in touch or mentioned " + r.daysSince + " day" + (r.daysSince > 1 ? "s" : "") + " ago");
    bits.push(/not set/.test(r.tieType) ? "no tie type set" : "a " + r.tieType + " tie");
    var e = S.effective ? S.effective(p, r) : null, own = e && e.manual ? "your score " + e.score + " (calculated " + r.score + ")" : "a score of " + r.score;
    var head = (p.band_pin || p.bandPin) ? "Pinned to " + S.bandName(b) + " by you (" + (e && e.manual ? own : "the score alone says " + S.bandName(r.band) + ", " + r.score) + ")" : "In " + S.bandName(b) + " with " + own;
    return head + ": " + bits.join(", ") + ".";
  };

  /* The People stat: the close circle (inner and close bands), positive / neutral / strained, with a trend over 30 days. */
  S.stat = function (people, notes, situations, today) {
    var live = (people || []).filter(function (p) { return !(p.archived_at || p.archivedAt) && !(p.in_memory || p.inMemory) && p.quality !== "cut_off"; });
    var now = S.all(live, notes, situations, today), then = S.all(live, notes, situations, add(today, -30));
    var close = live.filter(function (p) { var b = now[p.id].effBand; return b === 1 || b === 2; });
    if (!close.length) return { value: null, word: null, n: 0, pos: 0, neu: 0, neg: 0, trend: null, as_of: today };
    var avg = function (R) { return close.reduce(function (a, p) { return a + R[p.id].parts.tone; }, 0) / close.length; };
    var a = avg(now), b = avg(then), c = { positive: 0, neutral: 0, strained: 0 };
    close.forEach(function (p) { c[now[p.id].toneWord]++; });
    var word = c.strained > close.length * 0.25 ? "strained" : a >= 57 ? "positive" : a <= 43 ? "strained" : "neutral";
    return { value: Math.round(a), word: word, n: close.length, pos: c.positive, neu: c.neutral, neg: c.strained,
      trend: a - b > 3 ? "up" : b - a > 3 ? "down" : "steady", as_of: today };
  };
  /* One or two spoken sentences, no names and no notes. */
  S.say = function (st) {
    if (!st || !st.n) return "Nobody is in your inner or close circle yet.";
    var t = { up: "warmer than a month ago", down: "cooler than a month ago", steady: "about the same as a month ago" }[st.trend];
    return "Your close circle of " + st.n + " feels " + (st.word === "positive" ? "mostly positive" : st.word === "strained" ? "strained" : "mostly neutral") + ", " + t + "." +
      (st.neg ? " " + st.neg + (st.neg > 1 ? " ties sound" : " tie sounds") + " strained lately." : "");
  };

  /* ---------- CLOSENESS (Data pass, 4 Dec): the owner's own number decides the band ----------
     closeness 0–100 → band: inner 85+ · close 65–84 · good 40–64 · wider 15–39 · outer below 15. It also sets the
     position inside the band (higher = nearer the centre) and the brightness. circle (1–5) is kept and follows it.
     Backfilled from circle (1 → 90, 2 → 75, 3 → 55, 4 → 30, 5 → 10), marked "from circle". A circle given alone moves
     closeness to the middle of that band. quality only styles the tie line. The computed connection score above stays
     as one input to the suggestions; it never moves anyone by itself. */
  S.CLOSE = [null, { n: 1, key: "inner", name: "Inner", min: 85, max: 100, mid: 92 }, { n: 2, key: "close", name: "Close", min: 65, max: 84, mid: 75 },
    { n: 3, key: "good", name: "Good", min: 40, max: 64, mid: 52 }, { n: 4, key: "wider", name: "Wider", min: 15, max: 39, mid: 27 }, { n: 5, key: "outer", name: "Outer", min: 0, max: 14, mid: 7 }];
  S.FROM_CIRCLE = { 1: 90, 2: 75, 3: 55, 4: 30, 5: 10 };
  S.closeBand = function (c) { return c == null ? null : c >= 85 ? 1 : c >= 65 ? 2 : c >= 40 ? 3 : c >= 15 ? 4 : 5; };
  S.closeName = function (b) { return S.CLOSE[b] ? S.CLOSE[b].name : ""; };
  S.bandMid = function (b) { return S.CLOSE[b] ? S.CLOSE[b].mid : null; };
  /* where in its band a closeness sits: 0 at the band's outer edge … 1 at its inner edge */
  S.inBand = function (c) { var b = S.closeBand(c); if (!b) return 0.5; var B = S.CLOSE[b]; return B.max === B.min ? 0.5 : (c - B.min) / (B.max - B.min); };
  S.TONES = ["positive", "neutral", "strained", "conflict"];
  /* V2.1: the score the planner uses. The owner's own number (closeness set by you, by voice or via Claude) wins over the
     calculated score; a number carried over from the old circle is a starting value, not a choice; with no number at
     all the calculated score decides. The band follows that score unless a band pin says otherwise.
     p: people row (closeness, closeness_source | closenessSource, band_pin | bandPin); r: S.compute(...) */
  S.MANUAL_SOURCES = { owner: 1, claude: 1, voice: 1 };
  S.effective = function (p, r) {
    var c = p.closeness != null ? +p.closeness : null, src = p.closeness_source || p.closenessSource || null, pin = p.band_pin || p.bandPin || null;
    var manual = c != null && !!S.MANUAL_SOURCES[src], score = c != null ? c : r ? r.score : null;
    var band = pin || (c != null ? S.closeBand(c) : src === "calculated" && r ? S.closeBand(r.score) : null);   // never set at all: not placed yet, as before
    return { score: score, manual: manual, source: c == null ? "calculated" : manual ? "set_by_you" : src || "set", calculated: r ? r.score : null, band: band, pinned: !!pin };
  };

  /* THE SUGGESTION (one function, documented here and in DECISIONS.md "Data pass"). It only ever proposes; the owner
     applies or dismisses it on People › Needs attention. Inputs: the person (closeness, rhythm_days, last_contact_at,
     closeness_dismissed) and their moments (date, tone, is_contact). Rules, first match wins:
       1. Lower by 10 when the last 30 days hold a conflict moment, or two or more strained ones.
       2. Lower by 10 when closeness is 65+ and there has been no contact or moment for 3 × their rhythm (or 180 days
          without a rhythm).
       3. Raise by 10 when closeness is under 65 and the last 30 days hold four or more positive moments or contacts.
     Never below 0 or above 100. Nothing is suggested for someone without a closeness, or when the owner dismissed
     the same suggestion (same direction, same starting number) in the last 30 days.
     Returns { dir: "lower" | "raise", from, to, why } or null. */
  S.suggestCloseness = function (p, moments, today) {
    var c = p && p.closeness; if (c == null) return null;
    var ms = (moments || []).filter(function (m) { return m && m.date && !m.archived_at && m.status !== "dismissed" && m.status !== "unmatched"; });
    var recent = ms.filter(function (m) { var d = days(day(m.date), today); return d >= 0 && d <= 30; });
    var conflict = recent.filter(function (m) { return m.tone === "conflict"; }).length, strained = recent.filter(function (m) { return m.tone === "strained"; }).length;
    var positive = recent.filter(function (m) { return m.tone === "positive" || m.is_contact; }).length;
    var last = [day(p.last_contact_at)].concat(ms.map(function (m) { return day(m.date); })).filter(Boolean).sort().pop() || null;
    var quiet = last ? days(last, today) : null, limit = p.rhythm_days ? 3 * p.rhythm_days : 180;
    var out = null;
    if (conflict >= 1 || strained >= 2) out = { dir: "lower", why: conflict ? "a conflict in the last 30 days" : strained + " strained moments in the last 30 days" };
    else if (c >= 65 && quiet != null && quiet > limit) out = { dir: "lower", why: "no contact for " + quiet + " days" };
    else if (c < 65 && positive >= 4) out = { dir: "raise", why: positive + " good moments or contacts in the last 30 days" };
    if (!out) return null;
    out.from = c; out.to = out.dir === "lower" ? Math.max(0, c - 10) : Math.min(100, c + 10);
    if (out.to === out.from) return null;
    var dm = p.closeness_dismissed; if (dm && dm.dir === out.dir && dm.from === c && dm.on && days(day(dm.on), today) <= 30) return null;
    return out;
  };

  /* ---------- MENTIONS (V2.9.2): one list per person, the page and get_person_context build it the same way ----------
     Read-time only: nothing is written. Three sources, newest first:
       1. person moments (kind 'moment', matched, not archived): date, the line, the tone. Day-summary moments link to
          that Day page.
       2. day-summary cards that name the person but have no stored moment that day (summaries saved before moments
          existed, or a name only in the card's words): the card's people list (full name, alias, or a first name
          only one person has) and the card's title and text (full name, alias, or a capitalised first name only one
          person has). Shown with the card's title (or the line given for them), never the card's full text.
          A stored moment for that person on that day always wins, so nothing shows twice.
       3. notes that link or name them, never journal entries (note type 'reflection'): the journal is not shown here.
     summaries: [{ id, date, cards: [{ title, summary|text, people: [{ name, line, tone }] }], archived_at }]
     people: every active person [{ id, name, aliases }] (to know which first names are unique)
     notes: [{ id, date, title, text, note_type, people: [ids] }] */
  function low(x) { return String(x == null ? "" : x).trim().toLowerCase(); }
  function bareName(n) { return String(n || "").replace(/^\s*[\[(][^\])]*[\])]\s*/, "").trim(); }
  function nick(n) { var m = /^\s*[\[(]([^\])]+)[\])]/.exec(String(n || "")); return m ? m[1].trim() : ""; }
  function reEsc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
  S.nameIndex = function (people) {
    var firsts = {}, act = (people || []).filter(function (p) { return p && !p.archived_at && !p.archivedAt && p.name; });
    act.forEach(function (p) { var f = low(bareName(p.name).split(/\s+/)[0]); if (f.length >= 3) firsts[f] = (firsts[f] || 0) + 1; var k = low(nick(p.name)); if (k.length >= 3 && k !== f) firsts[k] = (firsts[k] || 0) + 1; });
    return { people: act, firsts: firsts };
  };
  /* who a name in a card's people list means: full name, alias or nickname (one person), else a first name only one has */
  S.resolveName = function (name, idx) {
    var r = low(name); if (!r) return null;
    var full = idx.people.filter(function (p) { return low(p.name) === r || low(bareName(p.name)) === r || low(nick(p.name)) === r || (p.aliases || []).some(function (a) { return low(a) === r; }); });
    if (full.length === 1) return full[0]; if (full.length > 1) return null;
    if (r.split(/\s+/).length !== 1 || idx.firsts[r] !== 1) return null;
    return idx.people.filter(function (p) { return low(bareName(p.name).split(/\s+/)[0]) === r || low(nick(p.name)) === r; })[0] || null;
  };
  /* does this text name the person? full name or alias (any case), or a capitalised first name/nickname only one person has */
  S.namesIn = function (text, p, idx) {
    var t = String(text || ""); if (!t) return false;
    var full = bareName(p.name), terms = (/\s/.test(full) ? [full] : []).concat(p.aliases || []).filter(function (x) { return x && String(x).trim().length >= 3; });
    if (terms.some(function (x) { return new RegExp("(^|[^\\p{L}])" + reEsc(String(x).trim()) + "($|[^\\p{L}])", "iu").test(t); })) return true;
    var first = bareName(p.name).split(/\s+/)[0], k = nick(p.name);
    return [first, k].some(function (w) {
      if (!w || w.length < 3 || idx.firsts[low(w)] !== 1) return false;
      var W = w.charAt(0).toUpperCase() + w.slice(1);
      return new RegExp("(^|[^\\p{L}])" + reEsc(W) + "($|[^\\p{L}])", "u").test(t);
    });
  };
  S.mentions = function (p, src) {
    src = src || {}; var idx = src.idx || S.nameIndex(src.people || []), out = [], momentDays = {};
    (src.moments || []).forEach(function (m) {
      if (!m || m.archived_at || m.person_id !== p.id || (m.status && m.status !== "matched") || (m.kind || "moment") !== "moment") return;
      var d = day(m.date); momentDays[d] = 1;
      out.push({ kind: "moment", id: m.id, date: d, line: String(m.summary || ""), tone: m.tone || "neutral", contact: !!m.is_contact, source: m.source || null, day: d, summaryId: m.source === "day_summary" || m.source === "backfill" ? m.source_id || null : null });
    });
    (src.summaries || []).forEach(function (s) {
      if (!s || s.archived_at) return; var d = day(s.date); if (!d || momentDays[d]) return;
      var cards = s.cards || [];
      for (var i = 0; i < cards.length; i++) {
        var c = cards[i] || {}, hit = null;
        (c.people || []).forEach(function (x) { if (hit) return; var w = S.resolveName(x.name || x.person, idx); if (w && w.id === p.id) hit = { line: x.line || c.title, tone: x.tone || "neutral", via: "card" }; });
        if (!hit && S.namesIn(String(c.title || "") + " \n " + String(c.summary || c.text || ""), p, idx)) hit = { line: c.title || "Mentioned in the day's summary", tone: null, via: "text" };
        if (hit) { out.push({ kind: "summary", id: s.id + ":" + i, date: d, line: String(hit.line || "").slice(0, 300), tone: hit.tone, source: "day_summary", via: hit.via, day: d, summaryId: s.id }); momentDays[d] = 1; break; }
      }
    });
    (src.notes || []).forEach(function (n) {
      if (!n || n.archived_at || (n.note_type || n.noteType || n.type || "reflection") === "reflection") return;   // no type = a reflection, as on the page
      var linked = (n.people || []).indexOf(p.id) >= 0 || (n.linked_objects || []).some(function (o) { return o && o.kind === "person" && o.id === p.id; });
      if (!linked && !S.namesIn(String(n.title || "") + " \n " + String(n.text || ""), p, idx)) return;
      var line = String(n.title || "").trim() || String(n.text || "").replace(/\s+/g, " ").trim();
      out.push({ kind: "note", id: n.id, date: day(n.date), line: line.length > 140 ? line.slice(0, 138) + "…" : line, tone: null, source: "note", day: day(n.date) });
    });
    out.sort(function (a, b) { return a.date === b.date ? (a.kind === b.kind ? 0 : a.kind === "note" ? 1 : -1) : (a.date < b.date ? 1 : -1); });
    return src.limit ? out.slice(0, src.limit) : out;
  };

  g.PPPeopleScore = S;
  if (typeof module !== "undefined" && module.exports) module.exports = S;
})(typeof globalThis !== "undefined" ? globalThis : this);
