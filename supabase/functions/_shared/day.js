/* One day, put together from the planner's own tables. Shared by the Day page (browser) and the connector
   (get_day / get_days), so both always say the same thing. Pure functions: rows in, a day out. Nothing is
   stored; a day is computed fresh every time. Missing values are null (shown as "—"), never 0.
   Day boundaries are Europe/Berlin. Sleep is stored on the morning you wake, so it belongs to that day.
   V2.2: the day is organised by pillar (Health, Money, Work, People, Spirit, Admin). Each pillar gets what we talked
   about that day (the cards Claude saved with save_day_summary) and its own data. Needs PPPillars (pillars.js) and
   PPMood (mood.js, the one day-mood function) loaded first. */
(function (g) {
  var TZ = "Europe/Berlin", D = {};
  var fmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
  var hmFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  D.berlinDate = function (ts) { try { return fmt.format(new Date(ts)); } catch (e) { return null; } };
  var clock = function (ts) { try { return ts ? hmFmt.format(new Date(ts)) : null; } catch (e) { return null; } };
  D.add = function (d, n) { var x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  D.range = function (from, to) { var out = []; for (var d = from; d <= to && out.length < 400; d = D.add(d, 1)) out.push(d); return out; };
  var num = function (v) { return v == null || v === "" || isNaN(+v) ? null : +v; };
  var hhmm = function (t) { return t ? String(t).slice(0, 5) : null; };
  var day10 = function (v) { return v ? String(v).slice(0, 10) : ""; };
  var short = function (s, n) { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, "") + "…" : s; };

  /* ---------- pillars ---------- */
  D.PILLARS = ["health", "money", "work", "people", "spirit", "admin"];   // the Day page's order; Time gets no card (the day is the time view)
  var PP = function () { return g.PPPillars; };
  D.pillarName = function (k) { var P = PP(); return P ? P.name(k) : k.charAt(0).toUpperCase() + k.slice(1); };
  D.pillarToken = function (k) { var P = PP(); return P ? P.token(k) : k; };
  /* a pillar value as saved on a card (old names too) → one of D.PILLARS, or null */
  var OLD = { planner: "admin", maintenance: "admin", growth: "spirit", skills: "work", learning: "work" };
  D.pillarKey = function (v) {
    var s = String(v == null ? "" : v).trim().toLowerCase(); if (!s) return null;
    if (OLD[s]) return OLD[s];
    var P = PP(), k = P ? P.parse(s) : s; k = OLD[k] || k;
    return D.PILLARS.indexOf(k) >= 0 ? k : null;
  };
  /* a task's or event's pillar: its own link, else its old area text; nothing → Admin (running life) */
  D.rowPillar = function (pillar, area) {
    var k = D.pillarKey(pillar) || D.pillarKey(Array.isArray(area) ? area[0] : area);
    return k || "admin";
  };
  /* which pillar a saved card belongs to: its own pillar (old names mapped); without one, a personal card goes to
     Spirit and a practical one to the pillar of the day's topics; a practical card with neither stays in the overview,
     under "Not filed" (so does a card saved under Time, which has no card on the Day page). */
  D.cardPillar = function (c, topics) {
    var k = D.pillarKey(c && c.pillar); if (k) return k;
    if (c && c.pillar && String(c.pillar).toLowerCase() === "time") return null;
    if (c && c.kind === "personal") return "spirit";
    return (topics || []).map(D.pillarKey).filter(Boolean)[0] || null;
  };
  /* V2.9.3: a summary card's colour pillar. The six above plus Time and Place ("time"). A card saved without one gets a
     guess from its kind and words (D.guessPillar), marked guessed; the one-time migration 20261225030600 stored the same
     guess on the old cards (pillar_guessed: true). */
  D.CARD_PILLARS = ["health", "money", "work", "people", "spirit", "admin", "time"];
  D.cardColourKey = function (v) { var s = String(v == null ? "" : v).trim().toLowerCase(); if (s === "time" || s === "place" || s === "places") return "time"; return D.pillarKey(s); };
  /* The guess: one word list per pillar. Each entry is a regex alternation used as \b(…)\b here and as \m(…)\M in the
     migration (the SQL is generated from this table by _Memory/tests/mcptest/mk_v293_day.cjs, so both guess the same).
     Plain ASCII words only. Personal cards: People when only people words appear, else Spirit. Practical cards: the
     first pillar in GUESS order (Work first, so a talk about building a page is Work, not that page's pillar) whose words appear, else the pillar named in the day's topics, else Work. */
  D.GUESS = [
    ["work", "work|job|career|projects?|clients?|meetings?|deadlines?|colleagues?|boss|office|code|coding|programming|prompts?|prompting|claude|planner|connector|pages?|redesign\\w*|website|deploy\\w*|release|feature|bugs?|study|studying|course|exam|thesis|university|lecture|interview"],
    ["health", "health|healthy|sleep\\w*|slept|nap|gym|workouts?|training|trained|exercis\\w*|run|ran|running|jog\\w*|walks?|steps|stretch\\w*|physio\\w*|doctor|dentist|clinic|hospital|injur\\w*|pain|knee|shoulder|back pain|sick|ill|illness|cold|flu|fever|medic\\w*|diet|meals?|food|protein|calories|weight|garmin|hevy|muscles?|recovery|body"],
    ["money", "money|euros?|eur|bank|banking|budget\\w*|spend|spending|spent|loan|loans|debt|debts|invest\\w*|savings?|saved money|salary|income|rent|tax|taxes|invoices?|payment|paid|pay|price|costs?|finance\\w*|insurance|bills?|subscription"],
    ["people", "friends?|family|mother|mum|mom|father|dad|parents?|brother|sister|siblings?|partner|girlfriend|boyfriend|wife|husband|cousin|uncle|aunt|grandma|grandpa|grandmother|grandfather|kids?|son|daughter|dinner with|lunch with|coffee with|birthday|wedding|relationship|people|visited"],
    ["admin", "admin|appointment|errands?|laundry|cleaning|cleaned|tidy|apartment|flat|landlord|repair\\w*|paperwork|forms?|documents?|visa|passport|post office|mail|emails?|shopping|groceries|car|moving|move house|cancel\\w*|household|chores?|registration|contract"],
    ["time", "travel\\w*|trips?|flights?|flew|train|holiday|vacation|journey|commute|abroad|airport|hotel|city trip|weekend away|places?|route"],
    ["spirit", "feel|feels|feeling|felt|mood|grateful|gratitude|journal\\w*|meditat\\w*|pray\\w*|faith|spirit\\w*|calm|anxious|anxiety|sad|happy|lonely|grief|loss|reflect\\w*|emotion\\w*|music|concert|inspir\\w*|peace"]
  ];
  /* a topic word that names a pillar (fixed here, the same list as the migration) */
  D.GUESS_TOPIC = { health: "health", money: "money", finance: "money", work: "work", career: "work", skills: "work", learning: "work", people: "people", spirit: "spirit", growth: "spirit", admin: "admin", planner: "admin", maintenance: "admin", time: "time", place: "time", places: "time", travel: "time" };
  var GUESS_RE = null;
  D.guessPillar = function (c, topics) {
    if (!GUESS_RE) GUESS_RE = D.GUESS.map(function (g) { return [g[0], new RegExp("\\b(" + g[1] + ")\\b", "i")]; });
    var t = (String((c && c.title) || "") + " " + String((c && (c.summary || c.text)) || "")).toLowerCase(), hit = {};
    GUESS_RE.forEach(function (g) { hit[g[0]] = g[1].test(t); });
    if (c && c.kind === "personal") return hit.people && !hit.spirit ? "people" : "spirit";
    for (var i = 0; i < D.GUESS.length; i++) if (hit[D.GUESS[i][0]]) return D.GUESS[i][0];
    return (topics || []).map(function (x) { return D.GUESS_TOPIC[String(x || "").trim().toLowerCase()] || null; }).filter(Boolean)[0] || "work";
  };
  /* a card's colour pillar and whether it was guessed: { pillar, guessed } */
  D.cardColour = function (c, topics) {
    var k = D.cardColourKey(c && c.pillar);
    if (k) return { pillar: k, guessed: !!(c && c.pillar_guessed) };
    return { pillar: D.guessPillar(c, topics), guessed: true };
  };
  /* "14:30", "9:05" → "09:05"; "18:45–19:20" (or "-", "to") → ["18:45", "19:20"]; anything else → null. Never made up. */
  D.cardClock = function (v) { var m = /^\s*(\d{1,2})[:.h](\d{2})\s*$/.exec(String(v == null ? "" : v)); if (!m || +m[1] > 23 || +m[2] > 59) return null; return ("0" + +m[1]).slice(-2) + ":" + m[2]; };
  D.cardTimes = function (time, timeEnd) {
    var s = String(time == null ? "" : time), parts = s.split(/\s*(?:–|—|-|to)\s*/);
    var a = D.cardClock(parts[0]), b = D.cardClock(timeEnd) || (parts.length === 2 ? D.cardClock(parts[1]) : null);
    if (!a) return { time: null, time_end: null };
    return { time: a, time_end: b && b !== a ? b : null };
  };
  /* sorted by time; cards without a time keep their saved order, after the timed ones */
  D.sortCards = function (cards) {
    return cards.map(function (c, i) { return { c: c, i: i }; }).sort(function (x, y) { var a = x.c.time, b = y.c.time; if (a && b) return a < b ? -1 : a > b ? 1 : x.i - y.i; if (a) return -1; if (b) return 1; return x.i - y.i; }).map(function (x) { return x.c; });
  };
  /* who a name on a card means: full name or alias, else a unique first name (as the connector's resolver). Never guessed. */
  D.findPerson = function (name, people) {
    var low = String(name || "").trim().toLowerCase(); if (!low) return null;
    var norm = function (x) { return String(x || "").trim().toLowerCase(); }, all = (people || []).filter(function (p) { return !p.archived_at; });
    var full = all.filter(function (p) { return norm(p.name) === low || (p.aliases || []).some(function (a) { return norm(a) === low; }); });
    if (full.length === 1) return full[0]; if (full.length > 1) return null;
    if (low.split(/\s+/).length > 1) return null;
    var first = all.filter(function (p) { return norm(p.name).split(/\s+/).indexOf(low) >= 0; });
    return first.length === 1 ? first[0] : null;
  };
  D.TONE = { "-2": "low", "-1": "somewhat low", "0": "neutral", "1": "good", "2": "very good" };
  D.PEOPLE_TONE = ["positive", "neutral", "strained", "conflict"];

  /* When was each task ticked? From the change log: the latest not-done → done change, as a Berlin date.
     Rows: { table_name, row_id, op, before, after, created_at, undone_at }. */
  D.tickDates = function (log) {
    var out = {}, at = {};
    (log || []).forEach(function (r) {
      if (r.table_name !== "actions" || r.op !== "update" || r.undone_at || !r.after) return;
      var was = !!(r.before && r.before.done), is = !!r.after.done; if (was === is) return;
      if (at[r.row_id] && at[r.row_id] > r.created_at) return;
      at[r.row_id] = r.created_at; out[r.row_id] = is ? D.berlinDate(r.created_at) : null;
    });
    Object.keys(out).forEach(function (k) { if (!out[k]) delete out[k]; });
    return out;
  };
  /* Who was contacted when? Each time a person's "last contact" changed: [{ date, id, name, kind }]. */
  D.contacts = function (log) {
    var seen = {}, out = [];
    (log || []).forEach(function (r) {
      if (r.table_name !== "people" || r.op !== "update" || r.undone_at || !r.after || !r.after.last_contact_at) return;
      if (r.before && r.before.last_contact_at === r.after.last_contact_at) return;
      var d = String(r.after.last_contact_at).slice(0, 10), k = r.row_id + "@" + d; if (seen[k]) return; seen[k] = 1;
      out.push({ date: d, id: r.row_id, name: r.after.name || "Someone", kind: r.after.last_contact_kind || "other" });
    });
    return out;
  };
  /* Project changes on a date, from the change log: [{ id, title, what }] (one line per project). */
  D.projectUpdates = function (log, date) {
    var by = {}, order = [];
    (log || []).forEach(function (r) {
      if (r.table_name !== "projects" || r.undone_at || D.berlinDate(r.created_at) !== date) return;
      var a = r.after || {}, b = r.before || {}, what;
      if (r.op === "insert") what = "started";
      else if (a.archived_at && !b.archived_at) what = "archived";
      else if (a.done && !b.done) what = "finished";
      else if (a.status && a.status !== b.status) what = "now " + a.status;
      else what = "updated";
      if (!by[r.row_id]) { by[r.row_id] = { id: r.row_id, title: a.title || b.title || "A project", what: what }; order.push(r.row_id); }
      else if (by[r.row_id].what === "updated") by[r.row_id].what = what;
    });
    return order.map(function (k) { return by[k]; });
  };

  /* Mood, 0–100: PPMood.day (_shared/mood.js), the one day mood used everywhere. Your own word wins; else what was read
     from conversation, your notes, then sleep and stress. Kept under this name for older callers. */
  D.VALENCE = { joyful: 95, grateful: 90, motivated: 85, proud: 85, hopeful: 80, calm: 75, reflective: 60, neutral: 50, tired: 35, anxious: 25, stressed: 22, frustrated: 20, sad: 15, angry: 10 };
  D.mood = function (x) {
    var M = g.PPMood; if (!M) throw new Error("PPMood (_shared/mood.js) must load before day.js is used");
    var m = M.day(x); if (!m) return null;
    m.parts = m.inputs.map(function (p) { return { k: p.name, v: p.v, t: p.t }; });
    m.basis = m.basisText;
    return m;
  };

  /* A workout's exercises with their top set (heaviest normal set; longest or most reps when there is no weight). */
  D.exercises = function (sets) {
    var by = {}, order = [];
    (sets || []).filter(function (s) { return !s.superseded_at && s.set_type !== "warmup"; }).forEach(function (s) {
      var k = s.exercise_index + "|" + s.exercise; if (!by[k]) { by[k] = { name: s.exercise, i: s.exercise_index, sets: 0, top: null }; order.push(k); }
      var e = by[k]; e.sets++;
      var w = num(s.weight_kg), r = num(s.reps), t = e.top;
      var better = !t || (w || 0) > (t.w || 0) || ((w || 0) === (t.w || 0) && (r || 0) > (t.r || 0));
      if (better) e.top = { w: w, r: r, sec: num(s.duration_seconds), m: num(s.distance_m) };
    });
    return order.map(function (k) { return by[k]; }).sort(function (a, b) { return a.i - b.i; }).map(function (e) {
      var t = e.top || {}, top = t.w ? t.w + " kg × " + (t.r || "?") : t.r ? t.r + " reps" : t.sec ? Math.round(t.sec / 60 * 10) / 10 + " min" : t.m ? t.m + " m" : null;
      return { name: e.name, sets: e.sets, topSet: top };
    });
  };

  /* raw (all optional, already limited to what the caller is allowed to see):
     health: [health_daily rows]   workouts, sets, activities, checkins, transactions, meals: table rows
     occ: [{ date, id, title, kind, area, pillar, time, done }]  every task/event occurrence in the range (repeats expanded)
     actions: [{ id, title, date, done, recurring, doneDates, area, pillar }]   notes: [{ id, date, title, text, sentiment }]
     tracker: [{ date, name, value }]   log: change-log rows for actions, people and projects
     summaries: day_summaries rows (summary bullets, topics, cards)   moods: day_moods   moments: person_moments
     people: [{ id, name, aliases }]   experiences   suggestions: pending journal_suggestions   status: health_status
     bodyNotes: [{ created_at }] (only counted, never shown) */
  D.build = function (date, raw) {
    raw = raw || {};
    var on = function (list, key) { return (list || []).filter(function (r) { return String(r[key || "date"] || "").slice(0, 10) === date; }); };
    var h = on(raw.health)[0] || null;
    var health = h ? { sleepScore: num(h.sleep_score), sleepMinutes: num(h.sleep_minutes), bed: hhmm(h.bed_time), wake: hhmm(h.wake_time), restingHr: num(h.resting_hr), stressAvg: num(h.stress_avg), bodyBattery: num(h.body_battery_high), steps: num(h.steps), readiness: num(h.training_readiness) } : null;
    if (health && Object.keys(health).every(function (k) { return health[k] == null; })) health = null;
    var workouts = on(raw.workouts).map(function (w) { return { id: w.id, title: w.title || w.routine || "Workout", minutes: num(w.duration_minutes), volumeKg: num(w.volume_kg), start: w.started_at ? clock(w.started_at) : null, exercises: D.exercises((raw.sets || []).filter(function (s) { return s.workout_id === w.id; })) }; });
    var activities = on(raw.activities).map(function (a) { return { name: a.name || a.type, type: a.type, minutes: num(a.duration_minutes), km: num(a.distance_m) != null ? Math.round(a.distance_m / 100) / 10 : null, avgHr: num(a.avg_hr) }; });
    // tasks: done that day (the real tick date when the change log has it, else the due date), and due but not done
    var tick = raw._tick || (raw._tick = D.tickDates(raw.log)), done = [], dueNot = [];
    (raw.actions || []).forEach(function (a) {
      var p = D.rowPillar(a.pillar, a.area);
      if (a.recurring) { if ((a.doneDates || []).indexOf(date) >= 0) done.push({ id: a.id, title: a.title, area: a.area || "", pillar: p, repeats: true }); return; }
      if (!a.done) return;
      // V2.9.6: the done date the owner gave (done_at, "done on") wins over the day it was ticked
      var d = (a.doneAt ? D.berlinDate(a.doneAt) : null) || tick[a.id] || a.date; if (d === date) done.push({ id: a.id, title: a.title, area: a.area || "", pillar: p, exact: !!tick[a.id], doneAt: a.doneAt && D.berlinDate(a.doneAt) === date ? a.doneAt : null });
    });
    on(raw.occ).forEach(function (o) {
      if (o.kind !== "task" && o.kind !== "deadline") return;
      var p = D.rowPillar(o.pillar, o.area);
      if (!o.done) { dueNot.push({ id: o.id, title: o.title, area: o.area || "", pillar: p, kind: o.kind }); return; }
      var t = tick[o.id]; if (t && t > date && !o.repeats) dueNot.push({ id: o.id, title: o.title, area: o.area || "", pillar: p, kind: o.kind, doneLater: t });
    });
    var events = on(raw.occ).filter(function (o) { return o.kind === "event" || o.kind === "block"; }).map(function (o) { return { id: o.id, title: o.title, time: o.time || null, minutes: num(o.dur), area: o.area || "", pillar: D.rowPillar(o.pillar, o.area), kind: o.kind }; }).sort(function (a, b) { return String(a.time || "99").localeCompare(String(b.time || "99")); });
    var notes = on(raw.notes).map(function (n) { var text = String(n.text || "").replace(/\s+/g, " ").trim(); return { id: n.id, title: n.title || text.slice(0, 60) || "Note", firstLines: text.slice(0, 220) + (text.length > 220 ? "…" : ""), sentiment: n.sentiment || [] }; });
    var cks = on(raw.checkins).filter(function (c) { return !c.archived_at; }), ticks = on(raw.tracker).filter(function (t) { return t.value === "true" || t.value === true; }).map(function (t) { return t.name; });
    var tx = on(raw.transactions).map(function (t) { return { description: t.description || "", counterparty: t.counterparty || null, purpose: t.purpose || null, amount: num(t.amount), area: t.area || "", category: t.category || t.area || "" }; });
    var spentL = tx.filter(function (t) { return t.amount != null && t.amount < 0; }), inL = tx.filter(function (t) { return t.amount != null && t.amount > 0; });
    var money = tx.length ? { spent: spentL.length ? Math.round(-spentL.reduce(function (s, t) { return s + t.amount; }, 0) * 100) / 100 : 0, received: inL.length ? Math.round(inL.reduce(function (s, t) { return s + t.amount; }, 0) * 100) / 100 : 0, transactions: tx } : null;
    var contacts = (raw._contacts || (raw._contacts = D.contacts(raw.log))).filter(function (c) { return c.date === date; });
    // V2.4: a contact that came from moments later archived as wrong (wrong day, doubled) is not "in touch" that day,
    // unless a contact moment for that person and day is still there
    var archC = {}, liveC = {};
    (raw.archivedContacts || []).forEach(function (a) { archC[a.person_id + "|" + day10(a.date)] = 1; });
    on(raw.moments).forEach(function (m) { if (!m.archived_at && m.is_contact && m.person_id) liveC[m.person_id + "|" + date] = 1; });
    contacts = contacts.filter(function (c) { var k = c.id + "|" + date; return !(archC[k] && !liveC[k]); });

    // conversations with Claude: summaries saved for this date (their own table, never Notes), oldest first
    var sums = on(raw.summaries).filter(function (c) { return !c.archived_at; }).sort(function (a, b) { return String(a.created_at || "").localeCompare(String(b.created_at || "")); });
    var bullets = [], items = [], seenB = {}, topics = [], cards = [], unsorted = [];
    var conv = sums.map(function (c) {
      var bl = (Array.isArray(c.summary) ? c.summary : String(c.summary || "").split(/\n+/)).map(function (x) { return String(x).replace(/^[\s•*-]+/, "").trim(); }).filter(Boolean);
      bl.forEach(function (b) { var k = b.toLowerCase(); if (!seenB[k]) { seenB[k] = 1; bullets.push(b); items.push({ id: D.bulletId(c.id, b), text: b, summaryId: c.id }); } });
      (c.topics || []).forEach(function (t) { if (topics.indexOf(t) < 0) topics.push(t); });
      var time = clock(c.created_at), source = c.source === "voice" ? "voice" : "chat";
      (Array.isArray(c.cards) ? c.cards : []).forEach(function (k, i) {
        if (!k || (!k.title && !k.summary)) return;
        var p = D.cardPillar(k, c.topics), tone = num(k.tone), col = D.cardColour(k, c.topics), tt = D.cardTimes(k.time, k.time_end);
        // V2.9.3: colour = the card's pillar (Time and Place too; guessed when it was saved without one); time / timeEnd =
        // when it happened, as Claude saved it (null when not given, never made up); savedAt = when the summary was saved
        if (!p && col.pillar !== "time") p = col.pillar;
        var card = { id: D.cardId(k), summaryId: c.id, title: String(k.title || "").trim() || "From our conversation", text: String(k.summary || "").trim(), kind: k.kind === "personal" ? "personal" : "practical",
          pillar: p, colour: col.pillar, pillarGuessed: col.guessed, savedPillar: k.pillar || null, tone: tone == null ? null : Math.max(-2, Math.min(2, Math.round(tone))), emotion: k.emotion || null, emotion2: k.emotion2 || null, source: source, savedAt: time, time: tt.time, timeEnd: tt.time_end, index: i,
          people: (k.people || []).map(function (x) { var who = D.findPerson(x.name || x.person, raw.people); return { name: String(x.name || x.person || "").trim(), id: who ? who.id : null, tone: D.PEOPLE_TONE.indexOf(x.tone) >= 0 ? x.tone : "neutral", contact: !!x.contact }; }).filter(function (x) { return x.name; }) };
        card.toneWord = card.tone == null ? null : D.TONE[String(card.tone)];
        // V2.9.9: what the card links to (tasks, events, goals, projects, people): { type, id, title, pillar } as saved
        card.links = D.cardLinks(k);
        cards.push(card); if (!p) unsorted.push(card);
      });
      return { id: c.id, bullets: bl, topics: c.topics || [], source: source, time: time, cards: (c.cards || []).length };
    });
    cards = D.sortCards(cards); unsorted = D.sortCards(unsorted);
    var personal = cards.filter(function (k) { return k.kind === "personal"; });
    var own = on(raw.moods).filter(function (m) { return !m.archived_at; })[0] || null;
    var mood = D.mood({ own: own, checkins: cks, cards: personal, sentiments: [].concat.apply([], notes.map(function (n) { return n.sentiment; })), sleepScore: health && health.sleepScore, stressAvg: health && health.stressAvg });
    var en = cks.filter(function (c) { return c.source !== "claude"; }).map(function (c) { return num(c.energy); }).filter(function (v) { return v != null; });
    var ckNote = (cks.filter(function (c) { return c.note && c.source !== "claude"; })[0] || {}).note || null;
    var checkin = cks.length || ticks.length || mood ? { energy: en.length ? Math.round(en.reduce(function (s, v) { return s + v; }, 0) / en.length * 10) / 10 : null, note: ckNote, dailyLog: ticks, mood: mood } : null;
    var vol = workouts.map(function (w) { return w.volumeKg; }).filter(function (v) { return v != null; });

    // ---- one block per pillar: what we talked about + that pillar's own data ----
    var nameOf = function (id) { var p = (raw.people || []).filter(function (x) { return x.id === id; })[0]; return p ? p.name : null; };
    // only real contact and things that happened: planner changes (kind 'change') stay in the person's change history
    var moments = on(raw.moments).filter(function (m) { return !m.archived_at && (m.kind || "moment") !== "change"; }).map(function (m) { return { id: m.id || null, personId: m.person_id || null, name: (m.person_id && nameOf(m.person_id)) || m.name_said || "Someone", tone: D.PEOPLE_TONE.indexOf(m.tone) >= 0 ? m.tone : "neutral", line: short(m.summary, 90), contact: !!m.is_contact, matched: m.status !== "unmatched" && !!m.person_id }; });
    var exps = (raw.experiences || []).filter(function (e) { return !e.archived_at && e.status !== "planned" && day10(e.date) <= date && (day10(e.end_date) || day10(e.date)) >= date; }).map(function (e) { return { id: e.id, title: e.title || "An experience", type: e.type || "", place: e.place || null, size: e.size || null }; });
    var sugg = on(raw.suggestions).filter(function (s) { return !s.archived_at && (s.status || "pending") === "pending"; }).map(function (s) { return { id: s.id, title: s.title || null, text: short(s.text, 160) }; });
    var meals = on(raw.meals).filter(function (m) { return !m.archived_at; }).map(function (m) { return { type: m.meal_type || m.label || "meal", text: short(m.description || m.name || "", 80) || null }; });
    var ill = (raw.status || []).filter(function (s) { return !s.archived_at && s.status && s.status !== "normal" && day10(s.start_date) <= date && (!s.end_date || day10(s.end_date) >= date); }).length;
    var bodyNotes = (raw.bodyNotes || []).filter(function (b) { return !b.archived_at && D.berlinDate(b.created_at) === date; }).length;
    var updates = D.projectUpdates(raw.log, date);
    var by = function (list, k) { return list.filter(function (x) { return x.pillar === k; }); };
    var P = {};
    D.PILLARS.forEach(function (k) {
      var conv2 = cards.filter(function (c) { return c.pillar === k; });
      var ppl = [], seenP = {};
      conv2.forEach(function (c) { c.people.forEach(function (x) { var key = x.id || x.name.toLowerCase(); if (!seenP[key]) { seenP[key] = 1; ppl.push({ id: x.id, name: x.name }); } }); });
      P[k] = { key: k, name: D.pillarName(k), token: D.pillarToken(k), conversation: conv2, data: null, people: ppl, key_number: null };
    });
    var tasksOf = function (k) { var d1 = by(done, k), d2 = by(dueNot, k); return d1.length || d2.length ? { done: d1, due: d2 } : null; };
    var evOf = function (k) { var e = by(events, k); return e.length ? e : null; };
    var clean = function (o) { var any = false; Object.keys(o).forEach(function (x) { if (o[x] == null || (Array.isArray(o[x]) && !o[x].length)) delete o[x]; else any = true; }); return any ? o : null; };
    P.health.data = clean({ sleep: health && (health.sleepScore != null || health.sleepMinutes != null || health.bed || health.wake) ? { score: health.sleepScore, minutes: health.sleepMinutes, bed: health.bed, wake: health.wake } : null,
      restingHr: health ? health.restingHr : null, stressAvg: health ? health.stressAvg : null, steps: health ? health.steps : null, bodyBattery: health ? health.bodyBattery : null, readiness: health ? health.readiness : null,
      workouts: workouts, activities: activities, meals: meals, privateNote: ill || bodyNotes ? (ill ? "A health period is logged for this day" : bodyNotes + (bodyNotes === 1 ? " health note" : " health notes") + " added") + " (details stay on Health)" : null,
      tasks: tasksOf("health"), events: evOf("health") });
    P.money.data = money || tasksOf("money") || evOf("money") ? clean({ spent: money ? money.spent : null, received: money ? money.received : null, transactions: money ? money.transactions : null, tasks: tasksOf("money"), events: evOf("money") }) : null;
    P.work.data = clean({ tasks: tasksOf("work"), updates: updates, events: evOf("work") });
    P.people.data = clean({ contacts: contacts.map(function (c) { return { id: c.id, name: c.name, kind: c.kind }; }), moments: moments, tasks: tasksOf("people"), events: evOf("people") });
    P.spirit.data = clean({ mood: mood, energy: checkin ? checkin.energy : null, checkinNote: ckNote, dailyLog: ticks, experiences: exps, suggestion: sugg[0] || null, notesWritten: notes.length || null, tasks: tasksOf("spirit"), events: evOf("spirit") });
    P.admin.data = clean({ tasks: tasksOf("admin"), events: evOf("admin") });
    // people chips: from cards, plus who the People data names
    (P.people.data ? (P.people.data.moments || []).concat(P.people.data.contacts || []) : []).forEach(function (m) { var id = m.personId || m.id || null, key = id || String(m.name).toLowerCase(); if (!P.people.people.some(function (x) { return (x.id || x.name.toLowerCase()) === key; })) P.people.people.push({ id: id, name: m.name }); });
    // the key number on the right of each header
    var kn = function (v, t, unit) { return v == null ? null : { value: v, label: t, unit: unit || null }; };
    var hd = P.health.data;
    P.health.key_number = hd ? (hd.sleep && hd.sleep.score != null ? kn(hd.sleep.score, "sleep score") : hd.steps != null ? kn(hd.steps, "steps") : workouts.length ? kn(workouts.length, workouts.length === 1 ? "workout" : "workouts") : null) : null;
    P.money.key_number = money ? kn(money.spent, "spent", "€") : null;
    var wt = tasksOf("work"); P.work.key_number = wt ? kn(wt.done.length, "done") : updates.length ? kn(updates.length, updates.length === 1 ? "update" : "updates") : null;
    var pc = P.people.people.length; P.people.key_number = pc ? kn(pc, pc === 1 ? "person" : "people") : null;
    P.spirit.key_number = mood && mood.score != null ? kn(mood.score, mood.label) : null;
    var at = tasksOf("admin"); P.admin.key_number = at ? kn(at.done.length + " / " + (at.done.length + at.due.length), "done") : null;
    var pillars = [], empty = [];
    D.PILLARS.forEach(function (k) { var p = P[k]; if (p.conversation.length || p.data) pillars.push(p); else empty.push(p.name); });

    return {
      date: date, weekday: new Date(date + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" }),
      summary: { sleepScore: health ? health.sleepScore : null, stressAvg: health ? health.stressAvg : null, mood: mood ? mood.score : null, moodBasis: mood ? mood.basisText : null, workout: workouts.length + activities.length > 0, tasksDone: done.length, spending: money ? money.spent : null },
      mood: mood,
      overview: bullets.length || topics.length || unsorted.length ? { bullets: bullets, items: items, topics: topics, unsorted: unsorted } : null,
      summaries: conv.length ? conv : null,
      pillars: pillars, empty: empty,
      // the older flat sections, kept for Trends and older callers
      health: health, sport: workouts.length || activities.length ? { workouts: workouts, activities: activities, volumeKg: vol.length ? vol.reduce(function (s, v) { return s + v; }, 0) : null } : null,
      tasks: done.length || dueNot.length ? { done: done, dueNotDone: dueNot } : null,
      events: events.length ? events : null, notes: notes.length ? notes : null, checkin: checkin, money: money, people: contacts.length ? contacts.map(function (c) { return { name: c.name, kind: c.kind }; }) : null,
      conversations: conv.length ? conv : null, cards: cards,
      // V2.9.3: the day's check-ins, oldest first (energy 1-5, mood, the emotion said, the note), for the Day page
      checkins: cks.length ? cks.slice().sort(function (a, b) { return String(a.created_at || "").localeCompare(String(b.created_at || "")); }).map(function (c) { return { time: clock(c.created_at), energy: num(c.energy), mood: num(c.mood), emotion: c.emotion || null, emotion2: c.emotion2 || null, note: c.note || null, by: c.source === "claude" ? "claude" : "you" }; }) : null
    };
  };
  /* finance ledger rows (fin_transactions) to the Day's money list. Moves between my own accounts and money put
     into savings are not spending, so they are left out. */
  D.ledgerTx = function (rows) {
    return (rows || []).filter(function (t) { return !t.internal && t.kind !== "internal" && t.kind !== "investment"; })
      .map(function (t) { return { date: t.date, description: [t.counterparty, t.purpose].filter(Boolean).join(" · ") || "Transaction", counterparty: t.counterparty || null, purpose: t.purpose || null, amount: t.amount, area: t.category || "", category: t.category || "" }; });
  };
  /* one number per day for trends; null where there is no data */
  D.METRICS = { sleepScore: "Sleep score", mood: "Mood", stressAvg: "Stress", steps: "Steps", restingHr: "Resting heart rate", workoutVolume: "Workout volume (kg)", tasksDone: "Tasks done", spending: "Spending" };
  D.metric = function (day, m) {
    if (m === "steps" || m === "restingHr") return day.health ? day.health[m] : null;
    if (m === "workoutVolume") return day.sport ? day.sport.volumeKg : null;
    if (m === "tasksDone") return day.tasks ? day.tasks.done.length : (day.health || day.sport || day.notes ? 0 : null);
    return day.summary[m] == null ? null : day.summary[m];
  };
  /* V2.9.9: a saved card's links, cleaned: only known types with an id; old cards (no links) give [] */
  D.LINK_TYPES = ["person", "project", "task", "event", "goal"];
  D.cardLinks = function (k) {
    var seen = {};
    return (Array.isArray(k && k.links) ? k.links : []).filter(function (l) { return l && l.id && D.LINK_TYPES.indexOf(l.type) >= 0 && !seen[l.type + l.id] && (seen[l.type + l.id] = 1); })
      .map(function (l) { var p = l.pillar === "planner" ? "admin" : l.pillar; return { type: l.type, id: String(l.id), title: String(l.title || "").trim() || l.type, pillar: l.type === "person" ? "people" : p || null }; });
  };
  /* the short form for Claude (get_day): the overview, then per pillar the full card text and that pillar's data. Every
     bullet, card and moment has an id (V2.4), for edit_day_entry. */
  var cardOut = function (c) {
    var o = { id: c.id, title: c.title, text: c.text, kind: c.kind };
    if (c.links && c.links.length) o.links = c.links.map(function (l) { return { type: l.type, id: l.id, title: l.title }; });
    if (c.savedPillar && D.pillarKey(c.savedPillar) !== c.savedPillar) o.saved_as = c.savedPillar;
    if (c.kind === "personal") { o.tone = c.tone; o.tone_word = c.toneWord; o.emotion = c.emotion; o.emotion2 = c.emotion2; o.read_from_conversation = true; }
    if (c.people.length) o.people = c.people.map(function (p) { return { name: p.name, tone: p.tone, matched: !!p.id }; });
    // V2.9.3: the card's pillar (its colour; guessed when saved without one), when it happened (null when not saved) and when it was saved
    o.pillar = c.colour || c.pillar || null; if (c.pillarGuessed) o.pillar_guessed = true;
    o.time = c.time || null; if (c.timeEnd) o.time_end = c.timeEnd; o.saved_at = c.savedAt || null; o.source = c.source;
    return o;
  };
  var taskOut = function (t) { return t ? { done: t.done.map(function (x) { return x.title; }), due_not_done: t.due.map(function (x) { return x.title + (x.doneLater ? " (done " + x.doneLater + ")" : ""); }) } : undefined; };
  var evOut = function (e) { return e ? e.map(function (x) { return (x.time ? x.time + " " : "") + x.title; }) : undefined; };
  D.moodOut = function (m) {
    return m ? { score: m.score, label: m.label, basis: m.basisText, inputs: m.inputs.map(function (p) { return { input: p.name, value: p.v, weight: p.weight, detail: p.t }; }), ignored_because_you_checked_in: m.ignored.length ? m.ignored : undefined,
      emotions: m.emotions.map(function (e) { return e.emotion + (e.by === "you" ? " (your check-in)" : e.by === "conversation" ? " (read from conversation)" : " (from your notes)"); }), amplitude: m.amplitude } : null;
  };
  /* V2.4: stable ids. A bullet's id is its summary plus a hash of its text (bullets are plain strings in
     day_summaries.summary), so it survives other bullets being archived or moved. A card without its own id gets one
     from its title. */
  D.hash = function (t) { var h = 0x811c9dc5, x = String(t || "").toLowerCase().replace(/\s+/g, " ").trim(); for (var i = 0; i < x.length; i++) { h ^= x.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return ("0000000" + h.toString(16)).slice(-8); };
  D.bulletId = function (summaryId, text) { return "b-" + String(summaryId || "").slice(0, 8) + "-" + D.hash(text); };
  D.cardId = function (k) { return k && k.id ? String(k.id) : "c-" + D.hash(k && k.title); };
  /* near-duplicate text: the same words (ignoring case, punctuation and words of one or two letters), judged by overlap.
     Used to skip a bullet that is already there and to merge a moment said twice. */
  D.words = function (t) { return String(t || "").toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(function (w) { return w.length > 2; }); };
  D.nearSame = function (a, b) {
    if (String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase()) return true;
    var A = {}, B = {}, na = 0, nb = 0, both = 0; D.words(a).forEach(function (w) { if (!A[w]) { A[w] = 1; na++; } }); D.words(b).forEach(function (w) { if (!B[w]) { B[w] = 1; nb++; if (A[w]) both++; } });
    if (na < 2 || nb < 2) return false;
    return both / (na + nb - both) >= 0.7 || (Math.min(na, nb) >= 4 && both / Math.min(na, nb) >= 0.9);
  };
  D.brief = function (day) {
    var o = { date: day.date, weekday: day.weekday, summary: day.summary, mood: D.moodOut(day.mood) };
    if (day.overview) o.from_our_conversations = { bullets: day.overview.items.map(function (b) { return { id: b.id, text: b.text }; }), topics: day.overview.topics, not_filed: day.overview.unsorted.length ? day.overview.unsorted.map(cardOut) : undefined, note: "saved by Claude, not in the owner's notes" };
    o.pillars = {};
    (day.pillars || []).forEach(function (p) {
      var d = p.data || {}, x = { key_number: p.key_number ? p.key_number.value + " " + p.key_number.label : null, conversation: p.conversation.map(cardOut) }, data = {};
      if (p.key === "health") { if (d.sleep) data.sleep = d.sleep; ["restingHr", "stressAvg", "steps", "bodyBattery", "readiness"].forEach(function (k) { if (d[k] != null) data[k] = d[k]; });
        if (d.workouts) data.workouts = d.workouts.map(function (w) { return { title: w.title, start: w.start, minutes: w.minutes, volumeKg: w.volumeKg, top_sets: w.exercises.slice(0, 8).map(function (e) { return e.name + (e.topSet ? " " + e.topSet : ""); }) }; });
        if (d.activities) data.activities = d.activities; if (d.meals) data.meals = d.meals; if (d.privateNote) data.private = d.privateNote; }
      if (p.key === "money") { if (d.spent != null) data.spent = d.spent; if (d.received != null) data.received = d.received; if (d.transactions) data.transactions = d.transactions.map(function (t) { return { counterparty: t.counterparty || t.description, amount: t.amount, category: t.category || null }; }); }
      if (p.key === "work") { if (d.updates) data.project_updates = d.updates.map(function (u) { return u.title + ": " + u.what; }); }
      if (p.key === "people") { if (d.contacts) data.in_touch = d.contacts.map(function (c) { return c.name + " (" + ({ call: "talked", met: "met", message: "messaged" }[c.kind] || "in touch") + ")"; }); if (d.moments) data.moments = d.moments.map(function (m) { return { id: m.id, name: m.name, tone: m.tone, line: m.line, contact: m.contact }; }); }
      if (p.key === "spirit") { if (d.energy != null) data.energy = d.energy; if (d.checkinNote) data.checkin_note = d.checkinNote; if (d.dailyLog) data.daily_log = d.dailyLog; if (d.experiences) data.experiences = d.experiences.map(function (e) { return e.title + (e.type ? " (" + e.type + ")" : ""); });
        if (d.suggestion) data.journal_suggestion = d.suggestion.title || "a suggested journal entry"; if (d.notesWritten) data.notes_written = d.notesWritten; }
      if (d.tasks) data.tasks = taskOut(d.tasks); if (d.events) data.events = evOut(d.events);
      x.data = data; if (p.people.length) x.people = p.people.map(function (q) { return q.name; });
      o.pillars[p.key] = x;
    });
    if (day.empty && day.empty.length) o.nothing_logged = day.empty;
    return o;
  };
  /* one or two spoken sentences */
  D.say = function (day) {
    var s = day.summary, bits = [];
    if (s.sleepScore != null) bits.push("sleep score " + s.sleepScore);
    if (s.mood != null) bits.push("mood " + s.mood + " out of 100" + (s.moodBasis ? " (" + s.moodBasis + ")" : ""));
    if (s.stressAvg != null) bits.push("stress " + s.stressAvg);
    bits.push(day.sport && day.sport.workouts.length ? "a workout, " + day.sport.workouts[0].title : "no workout");
    bits.push(s.tasksDone + (s.tasksDone === 1 ? " task done" : " tasks done"));
    if (s.spending != null) bits.push("spent " + s.spending);
    var talked = (day.pillars || []).filter(function (p) { return p.conversation.length; }).map(function (p) { return p.name; });
    var extra = talked.length ? " We talked about " + (talked.length > 1 ? talked.slice(0, -1).join(", ") + " and " + talked[talked.length - 1] : talked[0]) + "." : "";
    return day.weekday + ": " + bits.join(", ") + "." + extra;
  };
  g.PPDay = D;
})(typeof globalThis !== "undefined" ? globalThis : this);
