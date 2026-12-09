/* PPScores (V2.9.3): THE seven pillar scores, in ONE place. Home, the pillar pages, the Character view, get_character
   and both connectors (/mcp and /mcp-voice) read these, so the numbers always agree. The formulas are written out in
   DECISIONS.md ("V2.9.3 — Score engine").

   Every pillar (health, money, time, work, people, spirit, admin) has ONE score 0–100 built from named parts with
   weights that add up to 100. A part without data is left out and the others are re-weighted over what is there.

   API
     PPScores.READS                    the tables each pillar reads (keys of PPScores.TABLES)
     PPScores.load(sb, today, opts?)   → Promise<{ [pillar]: Score }> for all seven (reads, computes, applies the
                                         owner's overrides and weights, stores today's row once per pillar)
                                         opts: { userId (needed with a service-role client), maxAge ms (cache, 60 s),
                                         save (default true), fresh (skip the cache) }
     PPScores.compute(pillar, inputs, settings) pure → Score.  settings: { today, weights: stored entry | null,
                                         override: { value, until, set_at } | null, grief, prev: { calculated, parts } }
     PPScores.inputs[pillar](raw, today) pure: rows → that pillar's inputs
     PPScores.setManual(sb, pillar, value | null, until, opts?)   PPScores.setWeight(sb, pillar, part, pct, opts?)
     PPScores.resetWeights(sb, pillar, opts?)   PPScores.saveDaily(sb, scores, today, opts?)   PPScores.history(sb, pillar, from, to, opts?)
     PPScores.scaleWeights(weights, setKeys, part, pct) pure → { weights, set, sentence }
     PPScores.untilFrom(text, today)   "this week" → the coming Sunday, "YYYY-MM-DD" as is, …
     PPScores.asStat(score, oldStat)   the score in the old stat contract (Home's week rows)

   Score = { pillar, name, score, calculated, manual: null | { value, until, set_at }, set_by_you, word,
             parts: [{ key, label, weight, weight_set_by_you, value, detail }], explain: { lines, moved },
             as_of, grief, extra }
   V2.9.7: scores ALWAYS carry their numbers. Two separate flags:
     tender: a loss is within one year of its date (milestone or chapter about a loss). It governs WORDING only: no
             page, card or voice reply speaks of recovery or improving (Spirit carries no "up since" sentence and no
             trend), and voice does not read scores in the same breath as the loss. It never blanks a number.
     quiet:  the owner's Quiet mode (Settings, planner_settings.quiet_mode, off by default). Only this hides numbers.
             `grief` is kept as an alias of quiet for older readers (it used to hide numbers around a loss).
   Stored daily rows (pillar_scores) always keep the numbers; grief there is false from V2.9.7 on.
     PPScores.loadDay(sb, date, opts?)      → the seven scores of one day: today = load; a past day = its stored rows,
                                              computed as of that day (and stored) when a row is missing or was nulled
     PPScores.backfill(sb, from, to, opts?) → recomputes and stores the daily rows of a range, oldest first
     PPScores.setQuiet(sb, on, opts?)       → Quiet mode on or off */
(function (g) {
  var S = {};
  S.VER = "3";
  S.ORDER = ["health", "money", "time", "work", "people", "spirit", "admin"];
  S.NAMES = { health: "Health", money: "Money", time: "Time and Place", work: "Work", people: "People", spirit: "Spirit", admin: "Admin" };
  /* the parts, in the order every page, tool and voice reply uses */
  S.PARTS = {
    health: [{ key: "rest", label: "Rest", weight: 35 }, { key: "training", label: "Training", weight: 35 }, { key: "food", label: "Food", weight: 0 }, { key: "medical", label: "Medical", weight: 30 }],
    money: [{ key: "trend", label: "Trend", weight: 60 }, { key: "range", label: "Range", weight: 40 }],
    time: [{ key: "sleep", label: "Sleep window", weight: 35 }, { key: "work", label: "Work in bounds", weight: 30 }, { key: "free", label: "Free time well used", weight: 35 }],
    work: [{ key: "delivery", label: "Delivery", weight: 50 }, { key: "momentum", label: "Momentum", weight: 30 }, { key: "balance", label: "Balance", weight: 20 }],
    people: [{ key: "contact", label: "Contact", weight: 40 }, { key: "tone", label: "Tone", weight: 40 }, { key: "follow", label: "Follow-through", weight: 20 }],
    spirit: [{ key: "mood", label: "Mood", weight: 60 }, { key: "life", label: "Life force", weight: 40 }],
    admin: [{ key: "overdue", label: "Overdue", weight: 60 }, { key: "waiting", label: "Waiting", weight: 25 }, { key: "ontime", label: "On time", weight: 15 }]
  };
  /* Health with Food on: the V2.9.1 weights (Food 15, the other three × 0.85) */
  S.HEALTH_FOOD = { rest: 29.75, training: 29.75, food: 15, medical: 25.5 };
  S.ALIAS = { planner: "admin", place: "time", places: "time", "time and place": "time", body: "health", finance: "money", mood: "spirit", career: "work", relationships: "people" };
  S.key = function (k) { k = String(k == null ? "" : k).trim().toLowerCase(); k = S.ALIAS[k] || k; return S.ORDER.indexOf(k) >= 0 ? k : null; };
  /* a part named loosely ("training", "Free time", "on-time") → its key, or null */
  S.partKey = function (pillar, v) {
    var s = String(v == null ? "" : v).trim().toLowerCase().replace(/[-_]+/g, " "), list = S.PARTS[pillar] || [];
    var hit = list.filter(function (p) { return p.key === s || p.label.toLowerCase() === s; })[0] || list.filter(function (p) { return p.label.toLowerCase().indexOf(s) === 0 || (s.length >= 4 && p.label.toLowerCase().indexOf(s) >= 0); })[0];
    return hit ? hit.key : null;
  };

  var num = function (v) { return v == null || v === "" || isNaN(+v) ? null : +v; };
  var clamp = function (v, a, b) { return Math.max(a == null ? 0 : a, Math.min(b == null ? 100 : b, v)); };
  var r100 = function (v) { return v == null ? null : Math.round(clamp(v, 0, 100)); };
  var day = function (s) { return s ? String(s).slice(0, 10) : null; };
  var add = function (d, n) { var x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  var diff = function (a, b) { return Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 864e5); };   // days from a to b
  var isoDow = function (d) { return ((new Date(d + "T12:00:00Z").getUTCDay() + 6) % 7) + 1; };   // 1 = Monday
  var monday = function (d) { return add(d, 1 - isoDow(d)); };
  var bFmt = null;
  var berlin = function (ts) { if (!ts) return null; try { bFmt = bFmt || new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }); return bFmt.format(new Date(ts)); } catch (e) { return day(ts); } };
  var bNow = function () { try { var p = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date()).split(":"); return +p[0] * 60 + +p[1]; } catch (e) { return null; } };
  var hm = function (m) { m = ((Math.round(m) % 1440) + 1440) % 1440; return (m < 600 ? "0" : "") + Math.floor(m / 60) + ":" + (m % 60 < 10 ? "0" : "") + (m % 60); };
  var mins = function (t) { var m = /^(\d{1,2}):(\d{2})/.exec(String(t || "")); return m ? +m[1] * 60 + +m[2] : null; };
  var hrs = function (m) { var h = Math.round(m / 6) / 10; return String(h).replace(/\.0$/, "").replace(".", ","); };
  var plural = function (n, one, many) { return n + " " + (n === 1 ? one : many || one + "s"); };
  S.word = function (s) { return s == null ? "no data" : s >= 75 ? "good" : s >= 50 ? "steady" : "low"; };
  S.days = diff; S.add = add; S.monday = monday; S.berlinDate = berlin;

  /* ---------------- weights ---------------- */
  S.defaultWeights = function (pillar, ctx) {
    if (pillar === "health" && ctx && ctx.foodActive) return Object.assign({}, S.HEALTH_FOOD);
    var o = {}; (S.PARTS[pillar] || []).forEach(function (p) { o[p.key] = p.weight; }); return o;
  };
  var sum = function (o) { return Object.keys(o).reduce(function (a, k) { return a + (+o[k] || 0); }, 0); };
  var r2 = function (v) { return Math.round(v * 100) / 100; };
  /* the weights in use: the owner's stored ones when they are complete, else the defaults */
  S.weightsFor = function (pillar, stored, ctx) {
    var keys = (S.PARTS[pillar] || []).map(function (p) { return p.key; }), w = stored && stored.w;
    if (w && keys.every(function (k) { return num(w[k]) != null && +w[k] >= 0; }) && Math.abs(sum(w) - 100) < 0.6) {
      var o = {}; keys.forEach(function (k) { o[k] = +w[k]; }); return { w: o, set: (stored.set || []).filter(function (k) { return keys.indexOf(k) >= 0; }), custom: true };
    }
    return { w: S.defaultWeights(pillar, ctx), set: [], custom: false };
  };
  /* Set one part's weight; the others make room so the total stays 100. Parts the owner set by hand keep their
     weight when the rest can absorb the change; otherwise every other part scales. Proportional to what each had
     (evenly when they all had 0). → { weights, set, sentence } */
  S.scaleWeights = function (weights, setKeys, part, pct, labels) {
    pct = clamp(+pct, 0, 100); var keys = Object.keys(weights), others = keys.filter(function (k) { return k !== part; });
    var fixed = others.filter(function (k) { return (setKeys || []).indexOf(k) >= 0; }), fixedSum = fixed.reduce(function (a, k) { return a + weights[k]; }, 0);
    var free = others.filter(function (k) { return fixed.indexOf(k) < 0; });
    if (!free.length || fixedSum > 100 - pct) { free = others; fixed = []; fixedSum = 0; }
    var room = 100 - pct - fixedSum, had = free.reduce(function (a, k) { return a + weights[k]; }, 0), out = {};
    keys.forEach(function (k) { out[k] = weights[k]; });
    out[part] = pct;
    free.forEach(function (k) { out[k] = had > 0 ? room * weights[k] / had : room / free.length; });
    /* round to 2 decimals and put the rounding left-over on the biggest free part, so the sum is exactly 100 */
    keys.forEach(function (k) { out[k] = r2(out[k]); });
    var lo = r2(100 - sum(out)); if (lo && free.length) { var big = free.slice().sort(function (a, b) { return out[b] - out[a]; })[0]; out[big] = r2(out[big] + lo); }
    var set = (setKeys || []).filter(function (k) { return k !== part && fixed.indexOf(k) >= 0; }).concat([part]);
    var L = function (k) { return (labels && labels[k]) || k; }, show = function (v) { return String(Math.round(v * 10) / 10).replace(".", ","); };
    var sentence = L(part) + " now counts " + show(pct) + " %. " + (free.length ? (had > 0 ? "The other parts were scaled to share the rest in the same proportions: " : "The rest was shared evenly: ") + free.map(function (k) { return L(k) + " " + show(out[k]) + " %"; }).join(", ") + "." : "") +
      (fixed.length ? " Kept as you set them: " + fixed.map(function (k) { return L(k) + " " + show(out[k]) + " %"; }).join(", ") + "." : "");
    return { weights: out, set: set, sentence: sentence.trim() };
  };
  var labelsOf = function (pillar) { var o = {}; (S.PARTS[pillar] || []).forEach(function (p) { o[p.key] = p.label; }); return o; };

  /* ---------------- grief ---------------- */
  S.GRIEF_WORDS = /\b(loss|lost (my|our|her|his)|grief|griev|died|death|passed away|funeral|bereave|mourning)/i;
  /* V2.9.7: a loss is near: a milestone or chapter about a loss whose DATE is within the last year. Ongoing or not, and
     whatever shape its Spirit stretch has (a fading stretch does not make it permanent). Wording only (tender). */
  S.TENDER_DAYS = 365;
  S.tenderFrom = function (o) {
    o = o || {}; var today = o.today, why = null;
    [].concat(o.milestones || [], o.chapters || []).forEach(function (m) {
      if (why || !m || m.archived_at || !S.GRIEF_WORDS.test(String(m.title || "") + " " + String(m.note || ""))) return;
      var d = day(m.date || m.start_date) || (m.year ? m.year + "-" + (m.month < 10 ? "0" : "") + (m.month || 1) + "-01" : null);
      if (d && d <= today && diff(d, today) <= S.TENDER_DAYS) why = "a loss";
    });
    return { tender: !!why, why: why };
  };
  /* kept for older callers: grief no longer follows a loss; it is Quiet mode only (see the header) */
  S.griefFrom = function (o) { var t = S.tenderFrom(o); return { grief: false, why: null, tender: t.tender }; };

  /* ---------------- the score ---------------- */
  /* weighted mean over the parts with a value and a weight above 0 */
  var wmean = function (parts) { var w = 0, s = 0; parts.forEach(function (p) { if (p.value != null && p.weight > 0) { w += p.weight; s += p.value * p.weight; } }); return w ? Math.round(s / w) : null; };
  S.activeOverride = function (ov, today) { return ov && num(ov.value) != null && (!ov.until || day(ov.until) >= today) ? { value: Math.round(clamp(+ov.value)), until: day(ov.until) || null, set_at: ov.set_at || null } : null; };
  function make(pillar, parts, calc, settings, extra) {
    settings = settings || {}; var today = settings.today, man = S.activeOverride(settings.override, today), grief = !!(settings.quiet || settings.grief), tender = !!settings.tender;
    var shown = man ? man.value : calc, name = S.NAMES[pillar];
    var lines = [];
    {
      lines.push(shown == null ? name + ": not enough data for a score yet." : name + " " + shown + (man ? " (set by you" + (man.until ? " until " + man.until : "") + "; calculated " + (calc == null ? "none" : calc) + ")" : "") + ": " + S.word(shown) + ".");
      parts.forEach(function (p) { if (p.weight <= 0 && p.value == null && !(pillar === "health" && p.key === "food")) return; lines.push(p.label + (p.value != null ? " " + p.value : "") + (p.detail ? ": " + p.detail : "") + (p.value == null && p.weight > 0 ? " (left out)" : "") + "."); });
    }
    var moved = null, prev = settings.prev;
    if (calc != null && !(tender && pillar === "spirit")) {   // V2.9.7: near a loss Spirit carries no "up since" sentence
      if (prev && num(prev.calculated) != null) {
        var d = calc - prev.calculated, best = null;
        parts.forEach(function (p) { var pv = prev.parts ? num(prev.parts[p.key]) : null; if (p.value == null || pv == null || p.weight <= 0) return; var x = (p.value - pv) * p.weight / 100; if (!best || Math.abs(x) > Math.abs(best.x)) best = { x: x, d: p.value - pv, label: p.label }; });
        moved = Math.abs(d) < 2 ? "About the same as a week ago" + (best && Math.abs(best.d) >= 5 ? ", though " + best.label + " moved " + (best.d > 0 ? "up" : "down") + " " + Math.abs(best.d) + "." : ".") :
          (d > 0 ? "Up " : "Down ") + Math.abs(d) + " since a week ago" + (best && Math.abs(best.d) >= 1 && (best.d > 0) === (d > 0) ? ", mostly " + best.label + " (" + (best.d > 0 ? "+" : "") + best.d + ")." : ".");
      } else moved = "No score from a week ago to compare with yet.";
    }
    return { pillar: pillar, name: name, score: shown == null ? null : shown, calculated: calc == null ? null : calc, manual: man, set_by_you: !!man, word: S.word(shown),
      parts: parts.map(function (p) { return { key: p.key, label: p.label, weight: p.weight, weight_set_by_you: !!p.set, value: p.value == null ? null : p.value, detail: p.detail || "" }; }),
      explain: { lines: lines, moved: moved }, as_of: settings.as_of || today || null, grief: grief, quiet: grief, quiet_why: grief ? "Quiet mode is on (Settings)" : undefined, tender: tender, extra: extra || null };
  }
  /* the part list with weights and values: vals = { key: { value, detail } } */
  function partsOf(pillar, W, vals) {
    return (S.PARTS[pillar] || []).map(function (p) { var v = vals[p.key] || {}; return { key: p.key, label: p.label, weight: W.w[p.key], set: W.set.indexOf(p.key) >= 0, value: v.value == null ? null : r100(v.value), detail: v.detail || "" }; });
  }

  var C = {};
  /* HEALTH: the V2.9.1 maths unchanged (PPHealthScore). inputs: { result: PPHealthScore.compute(...) } */
  C.health = function (inp, st) {
    var r = (inp && inp.result) || null; if (!r) return make("health", partsOf("health", S.weightsFor("health", null), {}), null, st);
    var food = r.parts.food || {}, W = S.weightsFor("health", st.weights, { foodActive: !!food.active });
    var vals = {}; ["rest", "training", "food", "medical"].forEach(function (k) { var p = r.parts[k] || {}; vals[k] = { value: k === "food" && !p.active ? null : p.score, detail: k === "food" && !p.active ? "not active yet (logs meals on 4 days a week, two weeks in a row)" : p.sentence || "" }; });
    var parts = partsOf("health", W, vals), calc;
    if (!W.custom) calc = r.score;
    else { var core = vals.rest.value != null || vals.training.value != null; calc = core ? wmean(parts.filter(function (p) { return p.key !== "food" || food.active; })) : null; }
    return make("health", parts, calc, Object.assign({ as_of: r.date }, st));
  };
  /* MONEY: from net worth only, never an amount in words. inputs: { netWorth, change, series: [month-end net worth], complete, as_of } */
  C.money = function (inp, st) {
    var W = S.weightsFor("money", st.weights), i = inp || {}, vals = {};
    if (num(i.netWorth) != null && num(i.change) != null) {
      var base = num(i.lastMonth) != null ? Math.abs(i.lastMonth) : Math.abs(i.netWorth), scale = Math.max(500, 0.05 * Math.max(base, Math.abs(i.netWorth)));
      var tv = 50 + 50 * i.change / scale;
      vals.trend = { value: tv, detail: Math.abs(i.change) < scale * 0.04 ? "about the same as at the end of last month" : i.change > 0 ? "up since the end of last month" : "down since the end of last month" };
    } else vals.trend = { value: null, detail: num(i.netWorth) == null ? "no balances yet" : "no reading from last month to compare with" };
    var ser = (i.series || []).filter(function (v) { return num(v) != null; });
    if (num(i.netWorth) != null && ser.length >= 2) {
      var all = ser.concat([i.netWorth]), lo = Math.min.apply(null, all), hi = Math.max.apply(null, all);
      var rv = hi - lo < 1 ? 100 : (i.netWorth - lo) / (hi - lo) * 100;
      vals.range = { value: rv, detail: rv >= 85 ? "at or near the top of its range over the past year" : rv >= 40 ? "in the middle of its range over the past year" : "near the bottom of its range over the past year" };
    } else vals.range = { value: null, detail: "not enough months of balances yet" };
    if (i.complete === false) vals.trend.detail += " (some accounts need a fresh reading)";
    var parts = partsOf("money", W, vals);
    return make("money", parts, wmean(parts), Object.assign({ as_of: i.as_of || null }, st));
  };
  /* TIME AND PLACE. inputs: { nights: [{ date, bed, wake }] (minutes), window: { start, end, source }, garmin: { start, end } | null,
     hours: { set, expectedMin, workedMin }, free: { freeMin, usedMin } } */
  C.time = function (inp, st) {
    var W = S.weightsFor("time", st.weights), i = inp || {}, vals = {}, win = i.window;
    var nights = (i.nights || []).filter(function (n) { return n.bed != null && n.wake != null; });
    if (win && nights.length) {
      var ws = win.start < 720 ? win.start + 1440 : win.start, we = win.end + 1440 <= ws ? win.end + 2880 : win.end + 1440, good = 0;
      var sc = nights.map(function (n) {
        var b = n.bed < 720 ? n.bed + 1440 : n.bed, w = n.wake + 1440; if (w <= b) w += 1440;
        var inside = Math.max(0, Math.min(w, we) - Math.max(b, ws)), a = Math.min(1, inside / 420);
        var bedOn = b <= ws + 30 ? 1 : clamp(1 - (b - ws - 30) / 120, 0, 1), wakeOn = w <= we + 30 ? 1 : clamp(1 - (w - we - 30) / 120, 0, 1);
        var v = 100 * (0.6 * a + 0.2 * bedOn + 0.2 * wakeOn); if (v >= 80) good++; return v;
      });
      vals.sleep = { value: sc.reduce(function (a, b) { return a + b; }, 0) / sc.length, detail: good + " of " + plural(nights.length, "night") + " inside your window " + hm(win.start) + "–" + hm(win.end) + (win.source === "set" ? " (set by you)" : " (assumed)") };
    } else vals.sleep = { value: null, detail: "no bedtimes from the last week" };
    var h = i.hours;
    if (h && h.set && h.expectedMin > 0) { var ratio = h.workedMin / h.expectedMin; vals.work = { value: ratio <= 1.1 ? 100 : 100 - 200 * (ratio - 1.1), detail: hrs(h.workedMin) + " h on work this week against " + hrs(h.expectedMin) + " h in your usual week" + (ratio > 1.1 ? " (overtime)" : "") }; }
    else vals.work = { value: null, detail: h && h.set ? "no work day yet this week" : "your work hours are not set (Time › My week)" };
    var f = i.free;
    if (f && f.freeMin >= 60) vals.free = { value: 100 * f.usedMin / (0.4 * f.freeMin), detail: "about " + hrs(f.usedMin) + " of " + hrs(f.freeMin) + " free hours in the last 7 days went to people, health and experiences" };
    else vals.free = { value: null, detail: "no free hours counted in the last 7 days" };
    var parts = partsOf("time", W, vals);
    return make("time", parts, wmean(parts), st, win ? { window: hm(win.start) + "–" + hm(win.end), window_source: win.source === "set" ? "set by you" : win.source === "garmin" ? "from Garmin" : "assumed", garmin: i.garmin ? hm(i.garmin.start) + "–" + hm(i.garmin.end) : null } : null);
  };
  /* WORK. inputs: { due: { onTime, late, missed }, projects: { active, moved, stalled }, hours: { set, expectedMin, workedMin } } */
  C.work = function (inp, st) {
    var W = S.weightsFor("work", st.weights), i = inp || {}, vals = {}, d = i.due || {}, n = (d.onTime || 0) + (d.late || 0) + (d.missed || 0);
    vals.delivery = n ? { value: 100 * ((d.onTime || 0) + 0.5 * (d.late || 0)) / n, detail: (d.onTime || 0) + " of " + plural(n, "task") + " due in the last four weeks done on time" + (d.late ? ", " + d.late + " late" : "") + (d.missed ? ", " + d.missed + " still open" : "") } : { value: null, detail: "nothing was due in the last four weeks" };
    var p = i.projects || {};
    vals.momentum = p.active ? { value: 100 * p.moved / p.active, detail: p.moved + " of " + plural(p.active, "active project") + " moved forward this week" + (p.stalled ? "; " + p.stalled + " stalled for two weeks or more" : "") } : { value: null, detail: "no active work projects" };
    var h = i.hours;
    if (h && h.set && h.expectedMin > 0) { var r = h.workedMin / h.expectedMin; vals.balance = { value: Math.abs(r - 1) <= 0.1 ? 100 : 100 - 200 * (Math.abs(r - 1) - 0.1), detail: hrs(h.workedMin) + " h this week against " + hrs(h.expectedMin) + " h usual" + (r > 1.1 ? " (more than usual)" : r < 0.9 ? " (less than usual)" : "") }; }
    else vals.balance = { value: null, detail: h && h.set ? "no work day yet this week" : "your work hours are not set (Time › My week)" };
    var parts = partsOf("work", W, vals);
    return make("work", parts, wmean(parts), st);
  };
  /* PEOPLE. inputs: { people: [{ band, weight, contact (0–100), onRhythm, tone (0–100|null), strained, birthday: { remembered } | null }], promises: { onTime, late, missed } } */
  C.people = function (inp, st) {
    var W = S.weightsFor("people", st.weights), i = inp || {}, ps = (i.people || []).filter(function (p) { return p.weight > 0; }), vals = {};
    if (ps.length) {
      var cw = ps.reduce(function (a, p) { return a + p.weight; }, 0), on = ps.filter(function (p) { return p.onRhythm; }).length;
      vals.contact = { value: ps.reduce(function (a, p) { return a + p.weight * p.contact; }, 0) / cw, detail: "in touch about as often as usual with " + on + " of " + plural(ps.length, "close person", "close people") };
      var tp = ps.filter(function (p) { return p.tone != null; }), tw = tp.reduce(function (a, p) { return a + p.weight * (p.strained ? 2 : 1); }, 0);
      var pos = tp.filter(function (p) { return p.tone >= 80; }).length, str = tp.filter(function (p) { return p.strained; }).length;
      vals.tone = tp.length ? { value: tp.reduce(function (a, p) { return a + p.weight * (p.strained ? 2 : 1) * p.tone; }, 0) / tw, detail: (pos >= tp.length / 2 ? "mostly positive" : str ? "mixed" : "mostly neutral") + " lately" + (str ? ", " + plural(str, "tie") + " strained" : "") } : { value: null, detail: "nothing noted about your close people lately" };
    } else { vals.contact = { value: null, detail: "nobody is in your inner, close or good circle yet" }; vals.tone = { value: null, detail: "nobody is in your inner, close or good circle yet" }; }
    var bd = ps.filter(function (p) { return p.birthday; }), rem = bd.filter(function (p) { return p.birthday.remembered; }).length, pr = i.promises || {}, pn = (pr.onTime || 0) + (pr.late || 0) + (pr.missed || 0);
    var fn = bd.length + pn;
    vals.follow = fn ? { value: 100 * (rem + (pr.onTime || 0) + 0.5 * (pr.late || 0)) / fn, detail: [bd.length ? rem + " of " + plural(bd.length, "birthday") + " remembered" : null, pn ? (pr.onTime || 0) + " of " + plural(pn, "promise") + " kept on time" : null].filter(Boolean).join(", ") } : { value: null, detail: "no birthdays or promises due lately" };
    var parts = partsOf("people", W, vals);
    return make("people", parts, wmean(parts), st);
  };
  /* SPIRIT. inputs: { mood: { value, days, own } | null, life: { value, explain } | null }
     total = weighted mean, then each part under 30 pulls it down by half the gap: − 0.5 × (30 − part) */
  S.SPIRIT_FLOOR = 30; S.SPIRIT_PULL = 0.5;
  C.spirit = function (inp, st) {
    var W = S.weightsFor("spirit", st.weights), i = inp || {}, vals = {};
    vals.mood = i.mood && i.mood.value != null ? { value: i.mood.value, detail: "the last two weeks, from " + plural(i.mood.days, "day") + (i.mood.own ? " (" + i.mood.own + " in your own words)" : "") } : { value: null, detail: "no mood in the last two weeks" };
    vals.life = i.life && i.life.value != null ? { value: i.life.value, detail: i.life.since != null && i.life.since > 14 ? "nothing new for " + i.life.since + " days" : "experiences are still filling it" } : { value: null, detail: "starts once you log an experience" };
    var parts = partsOf("spirit", W, vals), calc = wmean(parts);
    if (calc != null) { parts.forEach(function (p) { if (p.value != null && p.weight > 0 && p.value < S.SPIRIT_FLOOR) calc -= S.SPIRIT_PULL * (S.SPIRIT_FLOOR - p.value); }); calc = r100(calc); }
    return make("spirit", parts, calc, st);
  };
  /* ADMIN: additive. 100 − overdue points − waiting points + on-time bonus, each scaled by weight ÷ default weight.
     inputs: { overdue: [days over | { days, title, id }], waiting: [days waiting | { days, title, id, on }], onTime, late,
               waitDays: the owner's "waiting counts after N days" (planner_settings.waiting_days, default 7) }
     V2.9.8: a task waiting on someone counts once it has waited longer than waitDays (it was 14 days, with no way to say
     who or since when). Each such task takes 10 points off the Waiting part, plus 10 for every further full week (at
     most 40 a task); the score loses 0.3 × those points at the default weight. A waiting task is never also overdue.
     The parts' details name the tasks that pulled them down ("Sample form approval, waiting 26 days"). */
  S.ADMIN = { perOverdue: 5, perWeek: 1, maxPerTask: 15, waitDays: 7, perWaiting: 10, perWaitWeek: 10, maxPerWaiting: 40, waitToScore: 0.3, perOnTime: 1, maxBonus: 10 };
  var asTask = function (x) { return typeof x === "number" ? { days: x, title: null } : (x || { days: 0 }); };
  var named = function (list, word) { var t = list.filter(function (x) { return x.title; }).sort(function (a, b) { return b.days - a.days; });
    return t.slice(0, 3).map(function (x) { return x.title + ", " + word(x); }).join("; ") + (t.length > 3 ? "; and " + (t.length - 3) + " more" : ""); };
  C.admin = function (inp, st) {
    var W = S.weightsFor("admin", st.weights), i = inp || {}, A = S.ADMIN, D = S.defaultWeights("admin");
    var N = i.waitDays != null && !isNaN(+i.waitDays) ? Math.max(0, Math.round(+i.waitDays)) : A.waitDays;
    var od = (i.overdue || []).map(asTask), odPts = od.reduce(function (a, x) { return a + Math.min(A.maxPerTask, A.perOverdue + Math.floor(x.days / 7) * A.perWeek); }, 0);
    var wt = (i.waiting || []).map(asTask), over = wt.filter(function (x) { return x.days > N; });
    var wLoss = over.reduce(function (a, x) { return a + Math.min(A.maxPerWaiting, A.perWaiting + Math.floor((x.days - N - 1) / 7) * A.perWaitWeek); }, 0);
    var wVal = Math.max(0, 100 - wLoss), wPts = wLoss * A.waitToScore;
    var onT = i.onTime || 0, late = i.late || 0, bonus = Math.min(A.maxBonus, onT * A.perOnTime);
    var oldest = od.length ? Math.max.apply(null, od.map(function (x) { return x.days; })) : 0;
    var odNames = named(od, function (x) { return plural(x.days, "day") + " over"; }), wNames = named(over, function (x) { return (x.on ? "waiting on " + x.on + " " : "waiting ") + plural(x.days, "day"); });
    var vals = {
      overdue: { value: 100 - odPts, detail: od.length ? (odNames || plural(od.length, "task") + " overdue" + (oldest >= 7 ? ", the oldest by " + plural(oldest, "day") : "")) : "nothing overdue" },
      waiting: { value: wVal, detail: over.length ? (wNames || plural(over.length, "task") + " waiting more than " + plural(N, "day")) : wt.length ? plural(wt.length, "task") + " waiting, none longer than " + plural(N, "day") : "nothing waiting on anyone" },
      ontime: onT + late ? { value: 100 * onT / (onT + late), detail: onT + " of " + plural(onT + late, "task") + " done in the last two weeks were on time" } : { value: null, detail: "no dated tasks done in the last two weeks" }
    };
    var parts = partsOf("admin", W, vals);
    var calc = r100(100 - odPts * W.w.overdue / D.overdue - wPts * W.w.waiting / D.waiting + bonus * W.w.ontime / D.ontime);
    return make("admin", parts, calc, st, { points: { overdue: odPts, waiting: wPts, bonus: bonus }, wait_days: N,
      tasks: { overdue: od.filter(function (x) { return x.title; }), waiting: over.filter(function (x) { return x.title; }) } });
  };
  S.compute = function (pillar, inputs, settings) {
    var k = S.key(pillar); if (!k) throw new Error("unknown pillar " + pillar);
    return C[k](inputs, Object.assign({ today: null }, settings || {}));
  };

  /* ---------------- rows → inputs (pure) ---------------- */
  var I = S.inputs = {};
  I.health = function (raw, today) {
    var P = g.PPPillars, HS = g.PPHealthScore; if (!P || !HS) throw new Error("pillars.js and healthscore.js must load before scores.js computes Health");
    var h = P.healthScoreFrom(HS, { today: today, days: raw.hr_days, workouts: raw.hr_workouts, meals: raw.hr_meals, status: raw.hr_status, notes: raw.hr_notes, actions: raw.hr_actions, appointments: raw.hr_appointments, settings: (raw.health_settings || [])[0] || null });
    return { result: h.result, extra: h };
  };
  /* net worth on a date from the model's accounts: each account's last reading on or before it */
  S.netWorthAt = function (accounts, d) {
    var tot = 0, any = false;
    (accounts || []).forEach(function (a) {
      var h = null; (a.history || []).forEach(function (x) { if (x.d <= d) h = x; }); if (!h) return; any = true;
      var v = a.shareMode === "amount" ? Math.max(0, Math.min(a.shareAmount, h.v)) : (a.debt ? -1 : 1) * h.v * (a.share == null ? 1 : a.share);
      tot += v;
    });
    return any ? Math.round(tot * 100) / 100 : null;
  };
  I.money = function (raw, today) {
    var F = g.PPFin; if (!F) throw new Error("fin.js must load before scores.js computes Money");
    if (!(raw.fin_accounts || []).length) return { netWorth: null };
    var M = F.model({ accounts: raw.fin_accounts, balances: raw.fin_balances, loans: raw.fin_loans, settings: (raw.fin_settings || [])[0] || null }, today);
    var series = [], m0 = today.slice(0, 7) + "-01";
    for (var k = 1; k <= 12; k++) { var x = new Date(m0 + "T12:00:00Z"); x.setUTCMonth(x.getUTCMonth() - k + 1); x.setUTCDate(0); series.push(S.netWorthAt(M.accounts, x.toISOString().slice(0, 10))); }
    var st = F.stat(M);
    return { netWorth: M.netWorth, change: M.change, lastMonth: series[0], series: series, complete: !M.incomplete, as_of: st.lastUpdated };
  };
  /* the time raw PPTime wants, from the shared reads */
  S.timeRaw = function (raw, today) {
    return { today: today, nowMin: raw.nowMin != null ? raw.nowMin : null, settings: (raw.planner_settings || [])[0] || null, actions: raw.actions || [], events: raw.events || [], habits: raw.habits || [], ticks: raw.tracker_entries || [],
      workouts: raw.t_workouts || [], goals: raw.goals || [], projects: raw.projects || [], chapters: raw.life_chapters || [], milestones: [], sleep: raw.t_sleep || [] };
  };
  /* work hours this week (Monday to today) against the set week: the Time page's hours (PPTime.hoursByPillar) */
  S.hoursWeek = function (T, R, today) {
    var s = T.settings(R.settings); if (!s.workSet) return { set: false, expectedMin: 0, workedMin: 0 };
    var mon = monday(today), wf = T.workFrom(R), exp = 0;
    for (var d = mon; d <= today; d = add(d, 1)) if (s.workDays.indexOf(isoDow(d)) >= 0 && (!wf || d >= wf)) exp += s.workEnd - s.workStart;
    var x = T.hoursByPillar(R, mon, today).pillars.filter(function (p) { return p.pillar === "work"; })[0];
    return { set: true, expectedMin: exp, workedMin: x ? Math.round(x.hours * 60) : 0 };
  };
  I.time = function (raw, today) {
    var T = g.PPTime; if (!T) throw new Error("time.js must load before scores.js computes Time and Place");
    var R = S.timeRaw(raw, today), win = T.sleepWindow(R), from = add(today, -6);
    var nights = (raw.t_sleep || []).filter(function (n) { var d = day(n.date); return d && d > add(today, -7) && d <= today; }).map(function (n) { return { date: day(n.date), bed: mins(n.bed_time_corrected || n.bed_time), wake: mins(n.wake_time_corrected || n.wake_time) }; });
    /* Garmin's own times, for comparison only (the window is the one you set) */
    var garmin = null; try { var gw = T.garminWindow ? T.garminWindow(R) : null; garmin = gw ? { start: gw.start, end: gw.end } : null; } catch (e) { garmin = null; }
    var blocks = {}; (R.actions || []).forEach(function (a) { if (a.kind === "block") blocks[a.id] = 1; });
    var es = T.entries(R, from, today).map(function (e) { return blocks[e.id] ? Object.assign({ block: true }, e) : e; });
    var freeMin = 0;
    for (var d = from; d <= today; d = add(d, 1)) { var f = T.freeDay(R, d, es).free; if (d === today && R.nowMin != null) f -= T.freeDay(R, d, es, { fromMin: Math.ceil(R.nowMin / 5) * 5 }).free; freeMin += Math.max(0, f); }
    var used = 0; es.forEach(function (e) { if (!e.planned && !e.inBlock && e.kind !== "work" && (e.pillar === "health" || e.pillar === "people" || e.pillar === "spirit")) used += e.min; });
    (raw.experiences || []).forEach(function (e) { var d0 = day(e.date); if (!e.archived_at && e.status !== "planned" && d0 && d0 >= from && d0 <= today) used += 120; });
    var seen = {}; (raw.person_moments || []).forEach(function (m) { var d0 = day(m.date); if (!m.archived_at && m.is_contact && d0 >= from && d0 <= today && !seen[m.person_id + d0]) { seen[m.person_id + d0] = 1; used += 60; } });
    return { nights: nights, window: { start: win.start, end: win.end, source: win.source }, garmin: garmin, hours: S.hoursWeek(T, R, today), free: { freeMin: freeMin, usedMin: Math.min(used, freeMin) } };
  };
  I.work = function (raw, today) {
    var Wk = g.PPWork, T = g.PPTime; if (!Wk) throw new Error("work.js must load before scores.js computes Work");
    var wr = { projects: raw.projects || [], goals: raw.goals || [], actions: raw.actions || [], milestones: (raw.milestones || []).filter(function (m) { return m.project_id; }) };
    var M = Wk.map(wr, today), goalIds = {}; M.goals.forEach(function (gl) { goalIds[gl.id] = 1; });
    var isWork = function (a) { return (a.parent_type === "project" && M.projects[a.parent_id]) || (a.parent_type === "goal" && goalIds[a.parent_id]) || (!a.parent_id && a.pillar === "work"); };
    var from = add(today, -27), due = { onTime: 0, late: 0, missed: 0 }, movedP = {}, lastP = {};
    (raw.actions || []).forEach(function (a) {
      if (a.archived_at || a.recurrence || !isWork(a)) return;
      var d = day(a.date), done = a.done ? berlin(a.done_at) || d : null;
      if (d && d >= from && d <= today && !a.someday) { if (done) { if (done <= d) due.onTime++; else due.late++; } else if (d < today) due.missed++; }
      if (a.parent_type === "project" && done) { if (done >= add(today, -6) && done <= today) movedP[a.parent_id] = 1; if (!lastP[a.parent_id] || done > lastP[a.parent_id]) lastP[a.parent_id] = done; }
    });
    var active = 0, moved = 0, stalled = 0;
    Object.keys(M.projects).forEach(function (id) {
      var p = M.projects[id]; if (p.status !== "active") return; active++;
      var mk = (p.marks || []).some(function (m) { return m.kind === "milestone" && m.date >= add(today, -6) && m.date <= today; });
      if (movedP[id] || mk) moved++;
      else if (!lastP[id] || lastP[id] < add(today, -13)) stalled++;
    });
    var hours = { set: false, expectedMin: 0, workedMin: 0 }; try { if (T) hours = S.hoursWeek(T, S.timeRaw(raw, today), today); } catch (e) { /* hours left out */ }
    return { due: due, projects: { active: active, moved: moved, stalled: stalled }, hours: hours };
  };
  S.TONE = { positive: 100, good: 100, warm: 100, neutral: 70, strained: 25, tense: 25, conflict: 0 };
  S.TONE_HALF = 30; S.RHYTHM = { 1: 7, 2: 14, 3: 30 }; S.BAND_WEIGHT = { 1: 3, 2: 2, 3: 1 }; S.HOME_RADIUS_M = 200;
  var toneVal = function (t) { if (t == null || t === "") return null; if (!isNaN(+t)) return +t >= 1 ? 100 : +t <= -1 ? 25 : 70; return S.TONE[String(t).toLowerCase()] != null ? S.TONE[String(t).toLowerCase()] : null; };
  var distM = function (a1, o1, a2, o2) { var rad = Math.PI / 180, x = (o2 - o1) * rad * Math.cos(((+a1 + +a2) / 2) * rad), y = (a2 - a1) * rad; return Math.sqrt(x * x + y * y) * 6371000; };
  /* the days (Berlin) the owner was at the saved Home place, from stays and live points (cheap: no place naming) */
  S.homeDays = function (home, visits, pings, from, today) {
    var out = {}; if (!home || home.lat == null || home.lng == null) return out;
    var near = function (lat, lng) { return lat != null && lng != null && distM(+home.lat, +home.lng, +lat, +lng) <= S.HOME_RADIUS_M; };
    // V2.9.6: the same stays as every other page (PPPlaces.allVisits: a Google import wins for the time it covers, live
    // OwnTracks stays fill the rest, a fix means "there until the next one"); a day that a stay at Home touches counts.
    var Pl = g.PPPlaces;
    if (Pl && Pl.allVisits) { visits = Pl.allVisits({ visits: visits, pings: pings }); pings = []; }
    (visits || []).forEach(function (v) { if (v.archived_at || !near(v.lat, v.lng)) return; var a = berlin(v.start_time), b = berlin(v.end_time) || a; if (!a) return; for (var d = a < from ? from : a, n = 0; d <= b && d <= today && n < 400; d = add(d, 1), n++) out[d] = 1; });
    (pings || []).forEach(function (p) { if (!near(p.lat, p.lng)) return; var d = berlin(p.recorded_at); if (d && d >= from && d <= today) out[d] = 1; });
    return out;
  };
  I.people = function (raw, today) {
    var PS = g.PPPeopleScore, P = g.PPPillars, Pl = g.PPPlaces; if (!PS) throw new Error("people.js must load before scores.js computes People");
    var people = (raw.people || []).filter(function (p) { return !p.archived_at && !p.in_memory && p.quality !== "cut_off"; });
    var home = Pl ? Pl.home(raw.points_of_interest || []) : (raw.points_of_interest || []).filter(function (p) { return !p.archived_at && (p.category === "home" || /^home$/i.test(String(p.name || "").trim())); })[0] || null;
    var hd = home ? S.homeDays(home, raw.location_visits, raw.gps_pings, add(today, -90), today) : {};
    var idx = PS.nameIndex(raw.people || []), byP = {};
    var at = function (id) { return byP[id] || (byP[id] = { dates: {}, tones: [], momentDays: {} }); };
    (raw.person_moments || []).forEach(function (m) {
      var d = day(m.date); if (m.archived_at || !m.person_id || !d || d > today || (m.status && m.status !== "matched")) return;
      var o = at(m.person_id); if (m.is_contact) o.dates[d] = 1;
      if ((m.kind || "moment") === "moment") { o.momentDays[d] = 1; var tv = toneVal(m.tone); if (tv != null) o.tones.push({ d: d, v: tv }); }
    });
    (raw.day_summaries || []).forEach(function (s) {
      var d = day(s.date); if (s.archived_at || !d || d > today || diff(d, today) > 90) return;
      (s.cards || []).forEach(function (c) { (c && c.people || []).forEach(function (x) { var w = PS.resolveName(x && (x.name || x.person), idx); if (!w) return; var o = at(w.id); if (o.momentDays[d]) return; var tv = toneVal(x.tone); if (tv != null) o.tones.push({ d: d, v: tv }); }); });
    });
    var out = [];
    people.forEach(function (p) {
      var eff = PS.effective(p, null), band = eff.band || (p.circle ? PS.closeBand(PS.FROM_CIRCLE[p.circle]) : null), w = S.BAND_WEIGHT[band] || 0;
      if (!w) return;
      var o = at(p.id), dates = Object.assign({}, o.dates), lc = day(p.last_contact_at);
      if (lc && lc <= today) dates[lc] = 1;
      if (home && p.home_place_id && p.home_place_id === home.id) Object.keys(hd).forEach(function (d) { dates[d] = 1; });   // living together: a day at Home is a day met (each day once)
      var last = Object.keys(dates).filter(function (d) { return d <= today; }).sort().pop() || null, exp = num(p.rhythm_days) > 0 ? +p.rhythm_days : S.RHYTHM[band];
      var since = last ? diff(last, today) : null, contact = since == null ? 30 : since <= exp ? 100 : clamp(100 * (1 - (since - exp) / (2 * exp)), 0, 100);
      var tw = 0, ts = 0; o.tones.forEach(function (t) { var age = diff(t.d, today); if (age > 90) return; var k = Math.exp(-age / S.TONE_HALF); tw += k; ts += k * t.v; });
      var tone = tw ? ts / tw : null, bday = null;
      if ((band === 1 || band === 2) && p.birthday_month && p.birthday_day) {
        var y = +today.slice(0, 4), cand = [y, y - 1].map(function (yy) { return yy + "-" + (p.birthday_month < 10 ? "0" : "") + p.birthday_month + "-" + (p.birthday_day < 10 ? "0" : "") + p.birthday_day; }).filter(function (d) { return d <= today && diff(d, today) <= 30; })[0];
        if (cand) bday = { date: cand, remembered: Object.keys(dates).some(function (d) { return d >= add(cand, -1) && d <= add(cand, 2); }) };
      }
      out.push({ id: p.id, band: band, weight: w, contact: contact, since: since, expected: exp, onRhythm: since != null && since <= exp, tone: tone, strained: tone != null && tone < 45, birthday: bday, home_linked: !!(home && p.home_place_id === home.id) });
    });
    /* promises: open or done tasks on the People pillar that were due in the last four weeks */
    var pr = { onTime: 0, late: 0, missed: 0 }, from = add(today, -27);
    (raw.actions || []).forEach(function (a) {
      if (a.archived_at || a.recurrence || a.someday) return; var pil = P ? P.of(a) : a.pillar; if (pil !== "people") return;
      var d = day(a.date); if (!d || d < from || d > today) return; var done = a.done ? berlin(a.done_at) || d : null;
      if (done) { if (done <= d) pr.onTime++; else pr.late++; } else if (d < today) pr.missed++;
    });
    return { people: out, promises: pr, home_days: Object.keys(hd).length };
  };
  S.MOOD_W = { you: 3, "check-in": 3, "summary and notes": 2, "sleep and stress": 1 };
  I.spirit = function (raw, today) {
    var Sp = g.PPSpirit; if (!Sp) throw new Error("spirit.js must load before scores.js computes Spirit");
    var sraw = { moods: raw.day_moods, checkins: raw.health_checkins, summaries: raw.day_summaries, journal: raw.journal, health: raw.hr_days, experiences: raw.experiences };
    var moods = Sp.moods(sraw), w = 0, s = 0, n = 0, own = 0;
    for (var i = 0; i < 14; i++) { var m = moods[add(today, -i)]; if (!m || m.score == null) continue; var k = S.MOOD_W[m.source] || 1; w += k; s += k * m.score; n++; if (k === 3) own++; }
    var set = Sp.settings((raw.spirit_settings || [])[0] || null), lf = Sp.lifeForce(raw.experiences, today, set);
    return { mood: w ? { value: s / w, days: n, own: own } : null, life: lf ? { value: lf.value, since: lf.sinceLast } : null };
  };
  I.admin = function (raw, today) {
    var P = g.PPPillars, isOD = P ? P.isOverdue : function (a, t) { return !a.archived_at && !a.someday && !a.done && !a.recurrence && !!a.date && day(a.date) < t; };
    var overdue = [], waiting = [], onTime = 0, late = 0, from = add(today, -13);
    var ps = (raw.planner_settings || [])[0] || {}, waitDays = ps.waiting_days != null ? +ps.waiting_days : null;
    (raw.actions || []).forEach(function (a) {
      if (a.archived_at) return;
      var isWaiting = !a.done && a.status === "waiting";
      // V2.9.8: a task waiting on someone counts under Waiting (from waiting_since, else when its status changed), never as overdue
      if (isWaiting) { var since = day(a.waiting_since) || berlin(a.status_changed_at) || berlin(a.created_at); if (since) waiting.push({ id: a.id, title: a.title || null, on: a.waiting_on || null, since: since, days: diff(since, today) }); }
      else if (isOD(a, today)) overdue.push({ id: a.id, title: a.title || null, date: day(a.date), days: diff(day(a.date), today) });
      if (a.done && !a.recurrence && a.date) { var dd = berlin(a.done_at) || day(a.date); if (dd >= from && dd <= today) { if (dd <= day(a.date)) onTime++; else late++; } }
    });
    return { overdue: overdue, waiting: waiting, onTime: onTime, late: late, waitDays: waitDays };
  };

  /* ---------------- reading ---------------- */
  /* table reads: back = days before today on the date column; page = read in pages of 1,000 (up to max rows) */
  S.TABLES = {
    actions: { table: "actions", select: "id,title,date,time_of_day,duration_minutes,duration_source,category,pillar,parent_type,parent_id,done,done_at,all_day,kind,someday,archived_at,recurrence,recurrence_exceptions,recurrence_done,status,created_at,priority,status_changed_at,waiting_on,waiting_since", fallback: "id,title,date,time_of_day,duration_minutes,duration_source,category,pillar,parent_type,parent_id,done,done_at,all_day,kind,someday,archived_at,recurrence,recurrence_exceptions,recurrence_done,status,created_at,priority", live: true, page: 6000 },
    events: { table: "events", select: "id,title,date,time_of_day,duration_minutes,duration_source,category,all_day,archived_at,recurrence,recurrence_exceptions,pillar", live: true, page: 4000 },
    habits: { table: "habits", select: "*" },
    tracker_entries: { table: "tracker_entries", select: "variable_id,date,value", back: 60, page: 5000 },
    t_workouts: { table: "workouts", select: "id,date,started_at,duration_minutes,routine,title,archived_at", live: true, back: 60 },
    t_sleep: { table: "health_daily", select: "date,bed_time,wake_time,bed_time_corrected,wake_time_corrected", live: true, back: 14 },
    goals: { table: "goals", select: "*" },
    projects: { table: "projects", select: "*", live: true },
    milestones: { table: "milestones", select: "id,title,date,year,month,sort_date,until,ongoing,direction,strength,project_id,note,archived_at", live: true },
    life_chapters: { table: "life_chapters", select: "*", live: true },
    planner_settings: { table: "planner_settings", select: "*" },
    health_settings: { table: "health_settings", select: "calorie_target" },
    fin_accounts: { table: "fin_accounts", select: "*", live: true },
    fin_balances: { table: "fin_balances", select: "account_id,as_of,balance,details,source", order: "as_of", page: 5000 },
    fin_loans: { table: "fin_loans", select: "*" },
    fin_settings: { table: "fin_settings", select: "*" },
    people: { table: "people", select: "id,name,aliases,closeness,closeness_source,circle,quality,band,band_pin,rhythm_days,last_contact_at,birthday_month,birthday_day,in_memory,archived_at,home_place_id", fallback: "id,name,closeness,closeness_source,circle,quality,band,band_pin,rhythm_days,last_contact_at,birthday_month,birthday_day,in_memory,archived_at", live: true },
    person_moments: { table: "person_moments", select: "person_id,date,tone,is_contact,status,kind,archived_at", live: true, back: 120, page: 5000 },
    points_of_interest: { table: "points_of_interest", select: "id,name,category,lat,lng,archived_at", live: true },
    location_visits: { table: "location_visits", select: "start_time,end_time,lat,lng,source,archived_at", live: true, back: 92, col: "end_time", page: 4000 },
    gps_pings: { table: "gps_pings", select: "recorded_at,lat,lng,source,last_seen_at", back: 14, col: "recorded_at", order: "recorded_at", desc: true, page: 3000 },
    day_moods: { table: "day_moods", select: "date,amplitude,emotion,emotion2,status,source,archived_at", live: true, back: 30 },
    health_checkins: { table: "health_checkins", select: "*", back: 30 },
    day_summaries: { table: "day_summaries", select: "date,cards,archived_at", live: true, back: 92 },
    journal: { table: "journal", select: "date,sentiment,note_type,archived_at", live: true, back: 30 },
    experiences: { table: "experiences", select: "*", live: true },
    spirit_settings: { table: "spirit_settings", select: "*" },
    pillar_scores_prev: { table: "pillar_scores", select: "pillar,date,score,calculated,parts", back: 9 }
  };
  S.READS = {
    health: ["hr_days", "hr_workouts", "hr_meals", "hr_status", "hr_notes", "hr_actions", "hr_appointments", "health_settings"],
    money: ["fin_accounts", "fin_balances", "fin_loans", "fin_settings"],
    time: ["planner_settings", "actions", "events", "habits", "tracker_entries", "t_workouts", "goals", "projects", "life_chapters", "t_sleep", "experiences", "person_moments"],
    work: ["projects", "goals", "actions", "milestones", "planner_settings", "events", "habits", "tracker_entries", "t_workouts", "life_chapters", "t_sleep"],
    people: ["people", "person_moments", "day_summaries", "points_of_interest", "location_visits", "gps_pings", "actions"],
    spirit: ["day_moods", "health_checkins", "day_summaries", "journal", "hr_days", "experiences", "spirit_settings", "milestones", "life_chapters"],
    admin: ["actions", "planner_settings"]
  };
  /* the Health reads come from PPPillars.HEALTH_READS (the same as get_health_stat), named hr_<key> */
  function tables() {
    var T = Object.assign({}, S.TABLES), H = g.PPPillars && g.PPPillars.HEALTH_READS;
    if (H) Object.keys(H).forEach(function (k) { var x = H[k]; T["hr_" + k] = { table: x.table, select: x.select, back: x.back, live: true, openOnly: k === "actions" }; });
    return T;
  }
  S.readTable = async function (sb, spec, today, uid) {
    var build = function (sel) {
      var q = sb.from(spec.table).select(sel);
      if (uid) q = q.eq("user_id", uid);
      if (spec.live) q = q.is("archived_at", null);
      if (spec.openOnly) q = q.eq("done", false);
      if (spec.back) { var from = add(today, -spec.back); q = q.gte(spec.col || "date", spec.col ? from + "T00:00:00Z" : from); }
      if (spec.order) q = q.order(spec.order, { ascending: !spec.desc });
      return q;
    };
    var run = async function (sel) {
      if (!spec.page) { var r = await build(sel); if (r.error) throw r.error; return r.data || []; }
      var out = [];
      for (var at = 0; at < spec.page; at += 1000) { var x = await build(sel).range(at, Math.min(spec.page, at + 1000) - 1); if (x.error) throw x.error; out = out.concat(x.data || []); if (!x.data || x.data.length < 1000) break; }
      return out;
    };
    try { return await run(spec.select); }
    catch (e) { if (spec.fallback) { try { return await run(spec.fallback); } catch (e2) { /* fall through */ } } return []; }
  };
  /* every read the pillars need, once each */
  S.read = async function (sb, today, uid, pillars) {
    var T = tables(), need = {};
    (pillars || S.ORDER).forEach(function (p) { (S.READS[p] || []).forEach(function (k) { need[k] = 1; }); });
    need.pillar_scores_prev = 1;
    var keys = Object.keys(need).filter(function (k) { return T[k]; }), got = await Promise.all(keys.map(function (k) { return S.readTable(sb, T[k], today, uid); })), raw = {};
    keys.forEach(function (k, i) { raw[k] = got[i]; });
    return raw;
  };

  /* ---------------- the owner's settings (overrides and weights) ---------------- */
  var cache = {};
  S.invalidate = function () { cache = {}; };
  S.uid = async function (sb, opts) {
    if (opts && opts.userId) return opts.userId;
    try { var r = await sb.auth.getUser(); return r && r.data && r.data.user ? r.data.user.id : null; } catch (e) { return null; }
  };
  async function settingsRow(sb, uid) {
    var q = sb.from("planner_settings").select("user_id,score_overrides,score_weights,quiet_mode"); if (uid) q = q.eq("user_id", uid);
    var r = await q.limit(1);
    if (r.error) { q = sb.from("planner_settings").select("user_id,score_overrides,score_weights"); if (uid) q = q.eq("user_id", uid); r = await q.limit(1); }   // before the V2.9.7 migration
    if (r.error) throw new Error(r.error.message + " (the V2.9.3 scores migration may not be applied yet)");
    return (r.data || [])[0] || null;
  }
  async function writeSettings(sb, uid, row, patch) {
    patch.updated_at = new Date().toISOString();
    var r = row ? await sb.from("planner_settings").update(patch).eq("user_id", uid) : await sb.from("planner_settings").insert(Object.assign({ user_id: uid }, patch));
    if (r.error) throw new Error(r.error.message);
  }
  S.setManual = async function (sb, pillar, value, until, opts) {
    var k = S.key(pillar); if (!k) throw new Error("unknown pillar " + pillar);
    var uid = await S.uid(sb, opts), today = (opts && opts.today) || berlin(Date.now()), row = await settingsRow(sb, uid), ov = Object.assign({}, (row && row.score_overrides) || {});
    var u = until ? S.untilFrom(until, today) : null;
    if (until && !u) throw new Error("until must be a date (YYYY-MM-DD) or words like 'this week'");
    if (value == null) delete ov[k];
    else { var v = Math.round(+value); if (isNaN(v) || v < 0 || v > 100) throw new Error("a score is 0 to 100"); ov[k] = { value: v, until: u, set_at: new Date().toISOString() }; }
    await writeSettings(sb, uid, row, { score_overrides: ov }); S.invalidate();
    return { pillar: k, manual: ov[k] || null, sentence: value == null ? S.NAMES[k] + " uses the calculated score again." : S.NAMES[k] + " is set to " + ov[k].value + " by you" + (u ? " until " + u : "") + "; the calculated score stays alongside it." };
  };
  S.setWeight = async function (sb, pillar, part, pct, opts) {
    var k = S.key(pillar); if (!k) throw new Error("unknown pillar " + pillar);
    var pk = S.partKey(k, part); if (!pk) throw new Error(S.NAMES[k] + " has no part called " + part + "; its parts are " + S.PARTS[k].map(function (p) { return p.label; }).join(", "));
    var v = +pct; if (isNaN(v) || v < 0 || v > 100) throw new Error("a weight is 0 to 100 %");
    var uid = await S.uid(sb, opts), row = await settingsRow(sb, uid), all = Object.assign({}, (row && row.score_weights) || {});
    var ctx = { foodActive: !!(opts && opts.foodActive) };
    if (k === "health" && !(opts && opts.foodActive != null) && g.PPHealthScore) { try { var today = (opts && opts.today) || berlin(Date.now()), m = await S.readTable(sb, { table: "meals", select: "date,calories", back: 49, live: true }, today, uid); ctx.foodActive = g.PPHealthScore.foodActive(m, today); } catch (e) { /* off */ } }
    var cur = S.weightsFor(k, all[k], ctx), res = S.scaleWeights(cur.w, cur.set, pk, v, labelsOf(k));
    all[k] = { w: res.weights, set: res.set, at: new Date().toISOString() };
    await writeSettings(sb, uid, row, { score_weights: all }); S.invalidate();
    return { pillar: k, part: pk, weights: res.weights, set_by_you: res.set, sentence: res.sentence };
  };
  S.resetWeights = async function (sb, pillar, opts) {
    var k = S.key(pillar); if (!k) throw new Error("unknown pillar " + pillar);
    var uid = await S.uid(sb, opts), row = await settingsRow(sb, uid), all = Object.assign({}, (row && row.score_weights) || {});
    delete all[k]; await writeSettings(sb, uid, row, { score_weights: all }); S.invalidate();
    return { pillar: k, weights: S.defaultWeights(k), sentence: S.NAMES[k] + " is back to its usual weights: " + S.PARTS[k].filter(function (p) { return p.weight > 0 || k === "health"; }).map(function (p) { return p.label + " " + p.weight + " %"; }).join(", ") + "." };
  };
  /* V2.9.7: Quiet mode (Settings): on hides every score's number; off (the default) shows them */
  S.setQuiet = async function (sb, on, opts) {
    var uid = await S.uid(sb, opts), row = await settingsRow(sb, uid);
    await writeSettings(sb, uid, row, { quiet_mode: !!on }); S.invalidate();
    return { quiet: !!on, sentence: on ? "Quiet mode is on: the scores are kept, their numbers are hidden." : "Quiet mode is off: the scores show their numbers." };
  };
  /* "this week" → the coming Sunday (Berlin), "next week", "today", "tomorrow", "this month", "for 3 days", a date */
  S.untilFrom = function (text, today) {
    if (text == null || text === "") return null;
    var s = String(text).trim().toLowerCase(), m;
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    var sun = add(today, 7 - isoDow(today));
    if (/^(the |for the )?(rest of )?(this )?week(end)?$|^(until |till )?sunday$|^this week$/.test(s)) return sun;
    if (/^next week$/.test(s)) return add(sun, 7);
    if (/^(today|tonight)$/.test(s)) return today;
    if (/^tomorrow$/.test(s)) return add(today, 1);
    if (/^(this|the) month$|^end of (the )?month$/.test(s)) { var x = new Date(today.slice(0, 7) + "-01T12:00:00Z"); x.setUTCMonth(x.getUTCMonth() + 1); x.setUTCDate(0); return x.toISOString().slice(0, 10); }
    if ((m = /^(for )?(\d{1,3}) days?$/.exec(s))) return add(today, +m[2]);
    if ((m = /^(for )?(\d{1,2}) weeks?$/.exec(s))) return add(today, 7 * +m[2]);
    return null;
  };

  /* ---------------- history ---------------- */
  var saved = {};
  S.saveDaily = async function (sb, scores, today, opts) {
    var uid = await S.uid(sb, opts); if (!uid) return { saved: 0 };
    var rows = [];
    Object.keys(scores || {}).forEach(function (k) {
      var s = scores[k]; if (!s || S.ORDER.indexOf(k) < 0) return;
      var parts = {}; (s.parts || []).forEach(function (p) { parts[p.key] = p.value; });
      var sig = uid + k + today + s.score + "/" + s.calculated + JSON.stringify(parts);
      if (saved[uid + k + today] === sig) return;
      rows.push({ row: { user_id: uid, pillar: k, date: today, score: s.score, calculated: s.calculated, manual: !!s.set_by_you, parts: parts, grief: false, updated_at: new Date().toISOString() }, key: uid + k + today, sig: sig });
    });
    if (!rows.length) return { saved: 0 };
    var r = await sb.from("pillar_scores").upsert(rows.map(function (x) { return x.row; }), { onConflict: "user_id,pillar,date" });
    if (r.error) return { saved: 0, error: r.error.message };
    rows.forEach(function (x) { saved[x.key] = x.sig; });
    return { saved: rows.length };
  };
  S.history = async function (sb, pillar, from, to, opts) {
    var k = S.key(pillar); if (!k) throw new Error("unknown pillar " + pillar);
    var uid = await S.uid(sb, opts), q = sb.from("pillar_scores").select("date,score,calculated,manual,parts,grief").eq("pillar", k).is("archived_at", null);
    if (uid) q = q.eq("user_id", uid); if (from) q = q.gte("date", from); if (to) q = q.lte("date", to);
    var r = await q.order("date", { ascending: true }).limit(1000);
    if (r.error) throw new Error(r.error.message);
    return (r.data || []).map(function (x) { return { date: day(x.date), score: x.score, calculated: x.calculated, manual: !!x.manual, parts: x.parts || {}, grief: !!x.grief }; });
  };

  /* ---------------- past days (V2.9.7) ---------------- */
  /* The rows as they stood at the end of day D: nothing dated or made after D, a task done after D is open again.
     Approximate where the planner keeps no history (a task's old date, a waiting status, a person's band): the report
     and DECISIONS say so. */
  var DATE_COL = { tracker_entries: "date", t_workouts: "date", t_sleep: "date", person_moments: "date", day_moods: "date", health_checkins: "date", day_summaries: "date", journal: "date",
    hr_days: "date", hr_workouts: "date", hr_meals: "date", hr_appointments: null, fin_balances: "as_of", location_visits: "start_time", gps_pings: "recorded_at", pillar_scores_prev: "date" };
  S.asOf = function (raw, D) {
    var out = {}, end = D;
    Object.keys(raw || {}).forEach(function (k) {
      var rows = raw[k]; if (!Array.isArray(rows)) { out[k] = rows; return; }
      var col = DATE_COL[k];
      if (col) rows = rows.filter(function (x) { var v = x && x[col]; if (!v) return true; var d = String(v).length > 10 ? berlin(v) : day(v); return !d || d <= end; });
      if (k === "actions" || k === "hr_actions") rows = rows.filter(function (a) { var c = a.created_at ? berlin(a.created_at) : null; return !c || c <= end; }).map(function (a) {
        if (!a.done) return a; var dd = a.done_at ? berlin(a.done_at) : null; return dd && dd > end ? Object.assign({}, a, { done: false, done_at: null }) : a; });
      if (k === "experiences") rows = rows.filter(function (e) { var d = day(e.date); return !d || d <= end || e.status === "planned"; });
      if (k === "people") rows = rows.map(function (p) { var lc = day(p.last_contact_at); return lc && lc > end ? Object.assign({}, p, { last_contact_at: null }) : p; });
      out[k] = rows;
    });
    out.nowMin = null;
    return out;
  };
  var legacy = function (r) { return !!r.grief && r.score == null; };   // rows nulled by the old grief rule
  var rowScore = function (k, r) {
    var parts = (S.PARTS[k] || []).map(function (p) { var v = r.parts ? r.parts[p.key] : null; return { key: p.key, label: p.label, weight: p.weight, weight_set_by_you: false, value: v == null ? null : v, detail: "" }; });
    return { pillar: k, name: S.NAMES[k], score: r.score == null ? null : r.score, calculated: r.calculated == null ? null : r.calculated, manual: null, set_by_you: !!r.manual, word: S.word(r.score), parts: parts,
      explain: { lines: [], moved: null }, as_of: day(r.date), grief: false, quiet: false, tender: false, stored: true, extra: null };
  };
  /* compute a range of past days from ONE read (as of each day), oldest first; prev = the day a week before, from this
     run or the stored rows. Past days never take today's manual override (it was not set then); weights are today's. */
  S.computeRange = async function (sb, from, to, opts) {
    opts = opts || {}; await S.ensure();
    var uid = await S.uid(sb, opts), raw = await S.read(sb, from, uid), set = null, days = {}, byDay = {};
    try { set = await settingsRow(sb, uid); } catch (e) { set = null; }
    var st = { score_weights: (set && set.score_weights) || {}, score_overrides: {}, quiet_mode: !!(set && set.quiet_mode) };
    (raw.pillar_scores_prev || []).forEach(function (r) { if (legacy(r)) return; (byDay[day(r.date)] = byDay[day(r.date)] || []).push(r); });
    for (var d = from; d <= to; d = add(d, 1)) {
      var R = S.asOf(raw, d), prevRows = [];
      for (var k = 5; k <= 9; k++) { var pd = add(d, -k); (byDay[pd] || []).forEach(function (r) { prevRows.push(r); }); }
      R.pillar_scores_prev = prevRows;
      var out = S.fromRaw(R, d, st); days[d] = out;
      byDay[d] = S.ORDER.map(function (p) { var s = out[p], parts = {}; (s.parts || []).forEach(function (x) { parts[x.key] = x.value; }); return { pillar: p, date: d, score: s.score, calculated: s.calculated, parts: parts }; });
    }
    return days;
  };
  S.backfill = async function (sb, from, to, opts) {
    opts = opts || {}; var uid = await S.uid(sb, opts), days = await S.computeRange(sb, from, to, opts), n = 0, withScore = 0, first = null;
    var keys = Object.keys(days).sort(), kept = 0, have = {};
    /* a row saved on the day itself is truer than a recomputation: it stays (opts.overwrite replaces it); rows the old
       grief rule saved without a number are always replaced */
    if (!opts.overwrite) {
      var ex = sb.from("pillar_scores").select("pillar,date,score,grief").gte("date", from).lte("date", to).is("archived_at", null); if (uid) ex = ex.eq("user_id", uid);
      var er = await ex; (er.error ? [] : er.data || []).forEach(function (x) { if (!legacy(x) && x.score != null) have[day(x.date) + "|" + x.pillar] = 1; });
    }
    for (var i = 0; i < keys.length; i++) {
      var d = keys[i], out = days[d], rows = S.ORDER.map(function (k) { var s = out[k], parts = {}; (s.parts || []).forEach(function (p) { parts[p.key] = p.value; });
        return { user_id: uid, pillar: k, date: d, score: s.score, calculated: s.calculated, manual: false, parts: parts, grief: false, updated_at: new Date().toISOString() }; });
      var all = rows.length; rows = rows.filter(function (r) { return !have[d + "|" + r.pillar]; }); kept += all - rows.length;
      var has = rows.filter(function (r) { return r.score != null; }).length; if ((has || all > rows.length) && !first) first = d; withScore += has;
      if (!rows.length) continue;
      var r = await sb.from("pillar_scores").upsert(rows, { onConflict: "user_id,pillar,date" }); if (r.error) throw new Error(r.error.message); n += rows.length;
    }
    return { from: from, to: to, days: keys.length, rows: n, with_score: withScore, kept: kept, first_day_with_a_score: first };
  };
  /* the seven scores of one day */
  S.loadDay = async function (sb, date, opts) {
    opts = opts || {}; var today = opts.today || berlin(Date.now());
    if (!date || date >= today) return date && date > today ? null : S.load(sb, today, opts);
    var uid = await S.uid(sb, opts), q = sb.from("pillar_scores").select("pillar,date,score,calculated,manual,parts,grief").eq("date", date).is("archived_at", null);
    if (uid) q = q.eq("user_id", uid);
    var r = await q, rows = r.error ? [] : (r.data || []), out = {}, quiet = false;
    try { var set = await settingsRow(sb, uid); quiet = !!(set && set.quiet_mode); } catch (e) { quiet = false; }
    rows.forEach(function (x) { if (!legacy(x) && S.ORDER.indexOf(x.pillar) >= 0) out[x.pillar] = rowScore(x.pillar, x); });
    if (Object.keys(out).length < S.ORDER.length) {
      var calc = (await S.computeRange(sb, date, date, opts))[date];
      S.ORDER.forEach(function (k) { if (!out[k]) out[k] = calc[k]; });
      if (opts.save !== false && uid) { try { await S.backfill(sb, date, date, opts); } catch (e) { /* best effort */ } }
    }
    /* a loss within a year of that day: wording only (Spirit gets no trend sentence) */
    var tender = false;
    try {
      var ms = await S.readTable(sb, S.TABLES.milestones, date, uid), lc = await S.readTable(sb, S.TABLES.life_chapters, date, uid);
      tender = S.tenderFrom({ today: date, milestones: ms, chapters: lc }).tender;
    } catch (e) { tender = false; }
    if (tender) S.ORDER.forEach(function (k) { if (out[k]) { out[k] = Object.assign({}, out[k], { tender: true }); if (k === "spirit" && out[k].explain) out[k].explain = Object.assign({}, out[k].explain, { moved: null }); } });
    /* the trend of a past day: against the stored row a week before it */
    try {
      var h = sb.from("pillar_scores").select("pillar,date,score,grief").gte("date", add(date, -9)).lte("date", add(date, -5)).is("archived_at", null); if (uid) h = h.eq("user_id", uid);
      var hr = await h, best = {};
      (hr.data || []).forEach(function (x) { if (legacy(x) || x.score == null) return; var dist = Math.abs(diff(day(x.date), add(date, -7))); if (!best[x.pillar] || dist < best[x.pillar].dist) best[x.pillar] = { dist: dist, score: x.score }; });
      S.ORDER.forEach(function (k) { var s = out[k]; if (s && s.score != null && best[k] && !(s.explain && s.explain.moved) && !(tender && k === "spirit")) { var dd = s.score - best[k].score; s.explain = s.explain || { lines: [] }; s.explain.moved = Math.abs(dd) < 2 ? "About the same as a week before." : (dd > 0 ? "Up " : "Down ") + Math.abs(dd) + " since a week before."; } });
    } catch (e) { /* no trend */ }
    if (quiet) S.ORDER.forEach(function (k) { if (out[k]) { out[k] = Object.assign({}, out[k], { grief: true, quiet: true }); } });
    return out;
  };

  /* ---------------- load: read, compute, apply, store ---------------- */
  S.fromRaw = function (raw, today, set) {
    set = set || {}; var ov = set.score_overrides || {}, wt = set.score_weights || {}, out = {};
    var gr = S.tenderFrom({ today: today, milestones: raw.milestones, chapters: raw.life_chapters }), quiet = !!set.quiet_mode;
    var prev = {}; (raw.pillar_scores_prev || []).forEach(function (r) { var d = day(r.date), dist = Math.abs(diff(d, add(today, -7))); if (dist > 2) return; if (!prev[r.pillar] || dist < prev[r.pillar].dist) prev[r.pillar] = { dist: dist, calculated: r.calculated, parts: r.parts || {} }; });
    S.ORDER.forEach(function (k) {
      var st = { today: today, weights: wt[k] || null, override: ov[k] || null, quiet: quiet, tender: gr.tender, prev: prev[k] || null };
      try { out[k] = S.compute(k, I[k](raw, today), st); }
      catch (e) { out[k] = make(k, partsOf(k, S.weightsFor(k, wt[k] || null), {}), null, st); out[k].error = String((e && e.message) || e).slice(0, 160); out[k].explain.lines = [S.NAMES[k] + ": could not be read just now."]; }
    });
    return out;
  };
  S.load = async function (sb, today, opts) {
    opts = opts || {}; today = today || berlin(Date.now());
    var uid = await S.uid(sb, opts), ck = (uid || "me") + "@" + today, maxAge = opts.maxAge == null ? 60000 : opts.maxAge, hit = cache[ck];
    if (!opts.fresh && hit && Date.now() - hit.at < maxAge) return hit.promise;
    var p = (async function () {
      await S.ensure();   // the browser: load the shared files the pillars need (the connector imports them)
      var raw = await S.read(sb, today, uid), set = null;
      raw.nowMin = opts.nowMin != null ? opts.nowMin : (today === berlin(Date.now()) ? bNow() : null);
      try { set = await settingsRow(sb, uid); } catch (e) { set = null; }
      var out = S.fromRaw(raw, today, set);
      if (opts.save !== false && uid) { try { await S.saveDaily(sb, out, today, { userId: uid }); } catch (e) { /* history is best effort */ } }
      if (today === berlin(Date.now())) S.announce(out, today);
      return out;
    })();
    if (typeof window !== "undefined") S._sb = sb;
    cache[ck] = { at: Date.now(), promise: p };
    p.catch(function () { delete cache[ck]; });
    return p;
  };

  /* V2.9.9 (DECISIONS "One score everywhere"): every surface in the browser (Home's rings, the score bar on each pillar
     page) reads today's scores from this one cache, and repaints when it changes. S.announce tells them ("pp-scores"
     event, detail { date, scores }); S.changed(table) is called by the app after a write: when the table feeds a score
     the cache is dropped and, a moment later (the write lands first), today's scores are worked out again, stored in
     pillar_scores and announced. So a task turning overdue, done or waiting changes the same stored number Home, the
     pages, get_character, the score tool and voice all read. */
  S.announce = function (out, date) {
    if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") return;
    S.last = { date: date, scores: out, at: Date.now() };
    try { window.dispatchEvent(new CustomEvent("pp-scores", { detail: { date: date, scores: out } })); } catch (e) { /* old browser */ }
  };
  S.feeds = function (table) {
    if (!table || table === "pillar_scores") return false;
    if (table === "planner_settings") return true;
    var T = S.TABLES; for (var k in T) if (T[k] && T[k].table === table) return true;
    return false;
  };
  var changeT = null;
  S.changed = function (table, sb) {
    if (!S.feeds(table)) return false;
    cache = {};
    var client = sb || S._sb; if (!client || typeof setTimeout === "undefined") return true;
    clearTimeout(changeT);
    changeT = setTimeout(function () { S.load(client, null, { fresh: true }).catch(function () { /* next read tries again */ }); }, 1500);
    return true;
  };

  /* ---------------- the score in the old stat contract (Home's week rows, get_character's main number) ---------------- */
  S.asStat = function (s, old) {
    old = old || {}; if (!s) return old;
    var quiet = !!s.grief, v = s.score, moved = s.explain && s.explain.moved, m = moved ? /^(Up|Down) (\d+)/.exec(moved) : null;
    var trend = quiet || v == null || (s.tender && s.pillar === "spirit") ? null : m ? (+m[2] >= 3 ? (m[1] === "Up" ? "up" : "down") : "steady") : null;
    return Object.assign({}, old, { pillar: s.pillar, value: quiet ? null : v, display: quiet || v == null ? null : String(v), label: "score", word: quiet ? null : s.word, trend: trend, trend_good: trend === "up" ? true : trend === "down" ? false : null,
      as_of: s.as_of || old.as_of || null, status: v == null ? "no_data" : quiet ? "quiet" : "ok", note: quiet ? null : (s.explain.lines[1] || s.explain.lines[0] || null), score: quiet ? null : v, set_by_you: s.set_by_you, grief: quiet, quiet: quiet, tender: !!s.tender, stat_before: { value: old.value == null ? null : old.value, display: old.display == null ? null : old.display, label: old.label || null } });
  };
  /* one or two spoken sentences for a score (never an amount; no number in Quiet mode) */
  S.say = function (s, opts) {
    if (!s) return "";
    if (s.grief) return s.name + " is shown quietly, without a number: Quiet mode is on.";
    if (s.score == null) return s.name + " has no score yet: " + (s.parts.filter(function (p) { return p.weight > 0 && p.detail; }).map(function (p) { return p.label.toLowerCase() + " " + p.detail; })[0] || "not enough data") + ".";
    var ps = s.parts.filter(function (p) { return p.weight > 0 && p.value != null; });
    var head = s.name + " is " + s.score + (s.set_by_you ? ", set by you" + (s.manual && s.manual.until ? " until " + s.manual.until : "") + " (calculated " + (s.calculated == null ? "none" : s.calculated) + ")" : "") + ".";
    var low = ps.slice().sort(function (a, b) { return a.value - b.value; })[0];
    var parts = (opts && opts.parts === false) ? "" : " " + ps.map(function (p) { return p.label + " " + p.value; }).join(", ") + "." + (low && low.value < 60 ? " Lowest: " + low.label.toLowerCase() + ", " + low.detail + "." : "");
    return (head + parts).replace(/\.\./g, ".");
  };

  /* ---------------- the browser: load the shared files the scores need ---------------- */
  S.NEEDS = [["PPMood", "mood.js"], ["PPPlaces", "places.js"], ["PPPillars", "pillars.js"], ["PPHealthScore", "healthscore.js"], ["PPFin", "fin.js"], ["PPColour", "colour.js"], ["PPWork", "work.js"], ["PPSpirit", "spirit.js"], ["PPTime", "time.js"], ["PPPeopleScore", "people.js"]];
  var SELF = typeof document !== "undefined" && document.currentScript && document.currentScript.src ? document.currentScript.src : null;
  S.ensure = function (base) {
    if (typeof document === "undefined") return Promise.resolve();
    base = base || (SELF ? SELF.replace(/scores\.js(\?.*)?$/, "") : "supabase/functions/_shared/");
    return S.NEEDS.reduce(function (p, n) {
      return p.then(function () { if (g[n[0]]) return null; return new Promise(function (res, rej) { var el = document.createElement("script"); el.src = base + n[1] + "?v=" + S.VER; el.onload = res; el.onerror = function () { rej(new Error(n[1])); }; document.head.appendChild(el); }); });
    }, Promise.resolve());
  };

  g.PPScores = S;
  if (typeof module !== "undefined" && module.exports) module.exports = S;
})(typeof globalThis !== "undefined" ? globalThis : this);
