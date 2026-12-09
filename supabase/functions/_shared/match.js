/* PPMatch (Planner V2.9.9, DECISIONS "Voice finds the task meant"): find the task a spoken phrase means, and read
   where a spoken "add" should file the task. Pure functions: no database, no network. The connector (voice done,
   waiting, move, main_thing, the day-summary links) and the tests run the same code.

   MATCHING. A phrase and a task title are cut into words: lower case, accents and punctuation dropped, "'s" dropped,
   filler words dropped ("the", "task", "mark", "my" …), plurals and German endings trimmed ("approvals" = "approval").
   Each word of the phrase counts as found when the title has it, or a word starting with it (4+ letters), or one
   letter away (6+ letters), or when the task's project or a linked person carries it ("the sublet task for the
   landlord project"). Words in any order; a missing word costs a little, not everything.
     score = 0.75 × share of the phrase's words found + 0.25 × share of the title's words matched (+ a small boost)
   M.pick → { one } when the best is clearly ahead (0.12 or more, or the only one above the bar),
            { many: [up to 5] } when several are close, { none: true } when nothing reaches 0.5.
   Done or archived rows are never picked unless opts.closed is true AND that row is the only match.

   FILING. M.phrases(text, projects) reads, before the date and time are read:
     "in the X project" / "to the X project" / "for the X project" / "under X" / "for X" → project (the phrase leaves the
     title; "in the X project" leaves it even when no such project exists, so the caller can say so; "under X" and
     "for X" only when X is a project); "in/for/under/as <pillar>" → pillar; "waiting on/for X" → waiting on X;
     "urgent" → P0, "high priority" / "important" → P1, "low priority" → P3. */
(function (g) {
  "use strict";
  var M = {};
  var STOP = ("the a an my our this that these those to of on in at for with and or is it its as by from please task tasks todo item " +
    "thing one mark set make put called named about der die das den dem ein eine und mit von zu im am").split(" ");
  var STOPSET = {}; STOP.forEach(function (w) { STOPSET[w] = 1; });
  M.norm = function (s) {
    return String(s == null ? "" : s).toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/ß/g, "ss")
      .replace(/['’`´]s\b/g, "").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
  };
  M.stem = function (w) {
    if (w.length > 5 && /ies$/.test(w)) return w.slice(0, -3) + "y";
    if (w.length > 4 && /(ses|xes|zes|ches|shes)$/.test(w)) return w.slice(0, -2);
    if (w.length > 4 && /en$/.test(w)) return w.slice(0, -2);
    if (w.length > 3 && /[^s]s$/.test(w)) return w.slice(0, -1);
    if (w.length > 4 && /e$/.test(w)) return w.slice(0, -1);
    return w;
  };
  M.words = function (s, keepStop) {
    var out = []; M.norm(s).split(" ").forEach(function (w) { if (!w || (!keepStop && STOPSET[w])) return; var x = M.stem(w); if (out.indexOf(x) < 0) out.push(x); });
    return out;
  };
  var near1 = function (a, b) {   // at most one letter added, dropped or changed
    if (Math.abs(a.length - b.length) > 1) return false;
    var i = 0, j = 0, d = 0;
    while (i < a.length && j < b.length) { if (a[i] === b[j]) { i++; j++; continue; } if (++d > 1) return false; if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; } }
    return d + (a.length - i) + (b.length - j) <= 1;
  };
  M.same = function (q, t) {
    if (q === t) return true;
    if (q.length >= 4 && t.indexOf(q) === 0) return true;
    if (t.length >= 4 && q.indexOf(t) === 0) return true;
    return q.length >= 6 && t.length >= 6 && near1(q, t);
  };
  /* how well a phrase fits a row: { title, context: [project title, people names …] } */
  M.score = function (phrase, title, context) {
    var q = M.words(phrase), t = M.words(title), c = [];
    (context || []).forEach(function (x) { M.words(x).forEach(function (w) { if (c.indexOf(w) < 0) c.push(w); }); });
    if (!q.length || !t.length) return 0;
    if (M.norm(phrase) === M.norm(title)) return 1;
    var found = 0, usedT = {};
    q.forEach(function (w) {
      var k = -1; for (var i = 0; i < t.length; i++) if (!usedT[i] && M.same(w, t[i])) { k = i; break; }
      if (k >= 0) { usedT[k] = 1; found++; return; }
      if (c.some(function (x) { return M.same(w, x); })) found += 0.85;
    });
    var tHit = Object.keys(usedT).length;
    return Math.round((0.75 * found / q.length + 0.25 * tHit / t.length) * 1000) / 1000;
  };
  /* rows: any objects; opts: { title(r), context(r) → [strings], boost(r) → number, closed (allow done/archived), isClosed(r) } */
  M.pick = function (phrase, rows, opts) {
    opts = opts || {};
    var title = opts.title || function (r) { return r.title || r.name || ""; }, ctx = opts.context || function () { return []; };
    var closed = opts.isClosed || function (r) { return !!(r.done || r.archived_at || r.status === "done"); };
    var bar = opts.bar == null ? 0.5 : opts.bar;
    var all = (rows || []).map(function (r) { return { r: r, s: M.score(phrase, title(r), ctx(r)) + (opts.boost ? opts.boost(r) : 0), closed: closed(r) }; }).filter(function (x) { return x.s >= bar; });
    var open = all.filter(function (x) { return !x.closed; }).sort(function (a, b) { return b.s - a.s; });
    if (!open.length) {
      var shut = all.filter(function (x) { return x.closed; });
      if (opts.closed && shut.length === 1) return { one: shut[0].r, score: shut[0].s, closed: true };
      return shut.length ? { none: true, closedOnly: shut.length } : { none: true };
    }
    if (open.length === 1) return { one: open[0].r, score: open[0].s };
    var top = open[0], exact = M.norm(title(top.r)) === M.norm(phrase);
    var close = open.filter(function (x) { return x.s >= top.s - 0.12; });
    if (exact && M.norm(title(close[1] ? close[1].r : {})) !== M.norm(phrase)) return { one: top.r, score: top.s };
    if (close.length === 1) return { one: top.r, score: top.s };
    return { many: close.slice(0, 5).map(function (x) { return x.r; }) };
  };

  /* ---------------- filing a spoken "add" ---------------- */
  M.PILLARS = ["health", "money", "time", "work", "people", "spirit", "admin"];
  var PILLAR_ALIAS = { planner: "admin", maintenance: "admin", finance: "money", fitness: "health", place: "time" };
  var bestProject = function (name, projects) {
    var p = M.pick(name, projects || [], { title: function (r) { return r.title || r.name || ""; }, bar: 0.6 });
    return p.one || null;
  };
  M.phrases = function (text, projects) {
    var s = " " + String(text || "").replace(/\s+/g, " ").trim() + " ", out = { project: null, projectAsked: null, pillar: null, waitingOn: null, priority: null, understood: [] };
    var cut = function (m) { s = s.slice(0, m.index) + " " + s.slice(m.index + m[0].length); out.understood.push(m[0].trim()); };
    var STOPPER = "(?=\\s(?:today|tonight|tomorrow|on|by|at|next|this|every|due|p[0-3]|urgent|waiting|in|under|for|from|since|mon|tue|wed|thu|fri|sat|sun|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\\d)\\b|\\s*[,.;]|\\s*$)";
    var m;
    // waiting on X
    m = new RegExp("\\s(?:and\\s)?(?:i'?m\\s|it'?s\\s|is\\s)?waiting\\s(?:on|for)\\s(.+?)" + STOPPER, "i").exec(s);
    if (m) { out.waitingOn = m[1].replace(/^the\s/i, "").trim().slice(0, 120); cut(m); }
    // in / to / for / into the X project
    m = /\s(?:in|into|to|for|under)\s(?:the\s|my\s)?(.+?)\sproject(?=\s|[,.;]|$)/i.exec(s);
    if (m) { out.projectAsked = m[1].trim(); out.project = bestProject(out.projectAsked, projects); cut(m); }
    // a pillar: "in admin", "for health", "under money", "as work", "(the) health pillar"
    m = new RegExp("\\s(?:in|for|under|as|to)\\s(?:the\\s)?(" + M.PILLARS.concat(Object.keys(PILLAR_ALIAS)).join("|") + ")(?:\\spillar)?(?=\\s|[,.;]|$)", "i").exec(s) ||
        new RegExp("\\s(?:the\\s)?(" + M.PILLARS.join("|") + ")\\spillar(?=\\s|[,.;]|$)", "i").exec(s);
    if (m) { var k = m[1].toLowerCase(); out.pillar = PILLAR_ALIAS[k] || k; cut(m); }
    // under X / for X: only when X is a project (else it stays: "call the bank for the loan")
    if (!out.project && !out.projectAsked) {
      var re = new RegExp("\\s(under|for)\\s(?:the\\s|my\\s)?(.+?)" + STOPPER, "ig"), mm;
      while ((mm = re.exec(s))) {
        var words = mm[2].trim().split(" "), hit = null, used = "";
        for (var n = words.length; n >= 1 && !hit; n--) { var cand = words.slice(0, n).join(" "); if (!/^\d/.test(cand)) { hit = bestProject(cand, projects); used = cand; } }
        if (hit) { var whole = new RegExp("\\s" + mm[1] + "\\s(?:the\\s|my\\s)?" + used.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?=\\s|[,.;]|$)", "i").exec(s); if (whole) { out.project = hit; out.projectAsked = used; cut(whole); } break; }
      }
    }
    // priority words
    m = /\s(urgent(?:ly)?|top priority|asap)(?=\s|[,.;]|$)/i.exec(s); if (m) { out.priority = "P0"; cut(m); }
    if (!out.priority) { m = /\s(high priority|important)(?=\s|[,.;]|$)/i.exec(s); if (m) { out.priority = "P1"; cut(m); } }
    if (!out.priority) { m = /\s(low priority|not urgent)(?=\s|[,.;]|$)/i.exec(s); if (m) { out.priority = "P3"; cut(m); } }
    out.text = s.replace(/\s+([,.;])/g, "$1").replace(/[,;]\s*$/g, "").replace(/\s+/g, " ").replace(/^\s*(?:add\s(?:a\s)?(?:task|to-?do|reminder)?\s*(?:to\s)?|remind me to\s)/i, "").trim();
    return out;
  };

  g.PPMatch = M;
  if (typeof module !== "undefined" && module.exports) module.exports = M;
})(typeof globalThis !== "undefined" ? globalThis : this);
