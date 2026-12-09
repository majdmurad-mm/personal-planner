/* PPScoreBar (V2.9.3): the score status bar every pillar page shows at the top. ONE component for all seven pages.
   Big score on the left (or on top in the "column" layout Health uses), its parts as cards beside / under it, a short
   "How this is worked out" panel, and the manual override: tap the big number to set a score yourself (for this week,
   until a date, or until you change it), tap a part's weight to set its percentage (the others rescale; the engine's
   sentence is shown). A score or weights set by hand carry a small "set by you" mark and a one-tap way back.

   The numbers come from the score engine (PPScores, supabase/functions/_shared/scores.js):
     Score = { pillar, name, score (0–100 int | null), calculated, manual: null | { value, until, set_at }, set_by_you,
               parts: [{ key, label, weight, weight_set_by_you, value, detail }], explain: { lines, moved }, as_of, grief }
   Quiet mode (V2.9.7; Settings, off by default): a Score with quiet (grief is its old name) shows no number, no parts' values,
   no explanation and no override: only "Quiet mode is on" and a one-tap "Show the numbers". A loss never hides a number.

   Two ways to use it:
     PPScoreBar.mount(el, score, { onSetScore(v, until), onSetWeight(key, pct), onClear(), onResetWeights(),
                                   layout: "bar"|"column", hideAmounts, partAttr })
       renders into el. Each callback may return a Promise of { score, said }: the bar re-renders with that score
       and shows the sentence.
     <pp-scorebar pillar="health" [layout="column"] [part-attr="data-tab"] [hide-amounts]>fallback</pp-scorebar>
       the custom element (works inside shadow roots): loads PPScores once, caches every pillar's Score for a minute,
       renders itself and wires the override to PPScores. Until the engine answers (or if it is not there) the element
       keeps its children, so a page can put its old score inside as the fallback.
   The stylesheet (shared/scorebar.css, same ?v=) is added to whichever root the bar lands in (page or shadow root).
   The page's Supabase client is handed over once by index.html: PPScoreBar.useClient(sb). */
(function () {
  "use strict";
  if (window.PPScoreBar) return;
  var SRC = (document.currentScript && document.currentScript.src) || "shared/scorebar.js";
  var Q = SRC.indexOf("?") >= 0 ? SRC.slice(SRC.indexOf("?")) : "";
  var CSS = SRC.replace(/scorebar\.js(\?.*)?$/, "scorebar.css") + Q;
  var ENGINE = SRC.replace(/shared\/scorebar\.js(\?.*)?$/, "supabase/functions/_shared/scores.js") + Q;
  var FRESH_MS = 60000;

  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var pad = function (n) { return (n < 10 ? "0" : "") + n; };
  var isoDay = function (d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); };
  var today = function () { return isoDay(new Date()); };
  /* the Sunday that ends this week (weeks start on Monday) */
  var weekEnd = function () { var d = new Date(); d.setDate(d.getDate() + (7 - ((d.getDay() + 6) % 7) - 1)); return isoDay(d); };
  var dm = function (iso) { if (!iso) return ""; var d = new Date(String(iso).slice(0, 10) + "T12:00:00"); return isNaN(d) ? String(iso) : d.toLocaleDateString("en-GB", { day: "numeric", month: "short" }); };
  var AMT = /([€$£]\s?-?[\d.,]+\s?[kKmM]?|-?\d[\d.,]*\s?(?:€|EUR|eur)\b)/g;
  var calmWord = "Quiet mode is on";

  function ensureCss(el) {
    var root = el.getRootNode ? el.getRootNode() : document, target = root && root.host ? root : document.head;
    if (target.querySelector('link[data-ppsb]')) return;
    var l = document.createElement("link"); l.rel = "stylesheet"; l.href = CSS; l.setAttribute("data-ppsb", "1");
    target.appendChild(l);
  }

  /* ---------- render ---------- */
  function txt(s, o) { var e = esc(s); return o.hideAmounts ? e.replace(AMT, '<span class="ppsb-amt" aria-hidden="true">$1</span><span class="ppsb-sr">amount hidden</span>') : e; }
  function bigHTML(sc, st, o) {
    var name = sc.name || "Score", has = sc.score != null;
    if (sc.grief) return '<div class="ppsb-main"><span class="ppsb-name">' + esc(name) + '</span><p class="ppsb-calm">' + calmWord + '</p><p class="ppsb-quiet">The numbers are hidden because Quiet mode is on in Settings. <button type="button" class="ppsb-link" data-sb="quiet-off">Show the numbers</button></p></div>';
    var say = name + ": " + (has ? sc.score + " of 100" : "no score yet") + (sc.set_by_you ? ", set by you" : "") + ". Tap to set it yourself.";
    var h = '<div class="ppsb-main"><span class="ppsb-name">' + esc(name) + "</span>" +
      '<button type="button" class="ppsb-big' + (has ? "" : " nil") + '" data-sb="edit-score" aria-expanded="' + (st.edit === "score") + '" aria-label="' + esc(say) + '" title="Tap to set the score yourself">' +
      "<b>" + (has ? sc.score : "No score yet") + "</b>" + (has ? "<small>/100</small>" : "") + "</button>" +
      (has && sc.word ? '<p class="ppsb-word">' + esc(sc.word) + "</p>" : "");
    if (sc.set_by_you) {
      var m = sc.manual || {};
      h += '<p class="ppsb-mark"><span class="ppsb-you">set by you</span>' + (m.until ? " · until " + esc(dm(m.until)) : "") + "</p>" +
        '<button type="button" class="ppsb-link" data-sb="clear">Back to calculated' + (sc.calculated != null ? " (" + esc(sc.calculated) + ")" : "") + "</button>";
    }
    if (st.edit === "score") h += scoreForm(sc);
    return h + "</div>";
  }
  function scoreForm(sc) {
    var v = sc.score != null ? sc.score : sc.calculated != null ? sc.calculated : "", u = sc.manual && sc.manual.until ? String(sc.manual.until).slice(0, 10) : "";
    return '<form class="ppsb-form" data-sb-form="score"><label class="ppsb-fl">Your score<input class="pp-input" type="number" name="v" min="0" max="100" step="1" inputmode="numeric" required value="' + esc(v) + '"></label>' +
      '<fieldset class="ppsb-fs"><legend>For how long</legend>' +
      '<label><input type="radio" name="u" value=""' + (u ? "" : " checked") + "> Until I change it</label>" +
      '<label><input type="radio" name="u" value="week"> For this week</label>' +
      '<label><input type="radio" name="u" value="date"' + (u ? " checked" : "") + '> Until <input class="pp-input" type="date" name="d" min="' + today() + '" value="' + esc(u) + '" aria-label="Until this day"></label></fieldset>' +
      '<span class="ppsb-fb"><button type="submit" class="pp-btn primary sm">Set</button><button type="button" class="pp-btn br sm" data-sb="cancel">Cancel</button></span></form>';
  }
  function partHTML(p, sc, st, o) {
    var has = p.value != null, attr = o.partAttr ? " " + esc(o.partAttr) + '="' + esc(p.key) + '" role="button" tabindex="0"' : "";
    if (sc.grief) return '<div class="ppsb-part pp-glowc is-calm"' + attr + '><span class="ppsb-ph"><span class="ppsb-pl">' + esc(p.label) + "</span></span></div>";
    var say = p.label + ": " + (has ? p.value + " of 100" : "no data") + ", weight " + p.weight + " %" + (p.detail ? ". " + p.detail : "");
    var w = st.edit === "w:" + p.key
      ? '<form class="ppsb-wf" data-sb-form="weight" data-k="' + esc(p.key) + '"><input class="pp-input" type="number" name="pct" min="0" max="100" step="1" inputmode="numeric" required value="' + esc(p.weight) + '" aria-label="' + esc(p.label) + ' weight in percent"><span>%</span><button type="submit" class="pp-btn primary sm">Set</button><button type="button" class="pp-btn br sm" data-sb="cancel">Cancel</button></form>'
      : '<button type="button" class="ppsb-w' + (p.weight_set_by_you ? " you" : "") + '" data-sb="edit-w" data-k="' + esc(p.key) + '" aria-label="' + esc(p.label + " counts " + p.weight + " %" + (p.weight_set_by_you ? ", set by you" : "") + ". Tap to change.") + '" title="Tap to change this part\'s weight">' + esc(p.weight) + " %" + (p.weight_set_by_you ? '<i aria-hidden="true">✎</i>' : "") + "</button>";
    return '<div class="ppsb-part pp-glowc' + (has ? "" : " off") + '"' + attr + ' aria-label="' + esc(say) + '">' +
      '<span class="ppsb-ph"><span class="ppsb-pl">' + esc(p.label) + "</span>" + w + "</span>" +
      '<span class="ppsb-pv"><b' + (has ? "" : ' class="nil"') + ">" + (has ? esc(p.value) : "No data") + "</b>" + (has ? "<small>/100</small>" : "") + "</span>" +
      (p.detail ? '<span class="ppsb-pd">' + txt(p.detail, o) + "</span>" : "") + "</div>";
  }
  function howHTML(sc, st, o) {
    if (sc.grief) return "";
    var ex = sc.explain || {}, parts = sc.parts || [];
    var rows = parts.map(function (p) { return "<li><b>" + esc(p.label) + "</b> counts " + esc(p.weight) + " %" + (p.weight_set_by_you ? " (set by you)" : "") + " · today " + (p.value != null ? esc(p.value) : "no data") + (p.detail ? " · " + txt(p.detail, o) : "") + "</li>"; }).join("");
    var lines = (ex.lines || []).map(function (l) { return "<p>" + txt(l, o) + "</p>"; }).join("");
    var man = sc.set_by_you && sc.manual ? "<p>You set this score to " + esc(sc.manual.value) + (sc.manual.until ? " until " + esc(dm(sc.manual.until)) : "") + "." + (sc.calculated != null ? " Worked out, it would be " + esc(sc.calculated) + "." : "") + "</p>" : "";
    return '<details class="ppsb-how"' + (st.how ? " open" : "") + '><summary>How this is worked out</summary>' +
      (rows ? '<ul class="ppsb-hl">' + rows + "</ul>" : "") + lines + man +
      (ex.moved ? '<p class="ppsb-moved"><b>This week:</b> ' + txt(ex.moved, o) + "</p>" : "") +
      '<p class="ppsb-tip">Tap the big number to set the score yourself, or a part\'s % to change how much it counts.</p></details>';
  }
  function html(sc, st, o) {
    var parts = sc.parts || [], anyW = parts.some(function (p) { return p.weight_set_by_you; });
    var base = String(sc.name || sc.pillar || "").replace(/\s*score$/i, "");
    sc = Object.assign({}, sc, { name: sc.grief ? base : base + " score" });   // Quiet mode: not even the word "score"
    return '<section class="ppsb pp-frame ' + (o.layout === "column" ? "ppsb-col" : "ppsb-bar") + (sc.grief ? " is-grief" : "") + (sc.set_by_you ? " is-you" : "") + '" aria-label="' + esc(sc.name || "Score") + '">' +
      '<span class="pp-frame-l">' + esc(sc.name || "Score") + "</span>" + bigHTML(sc, st, o) +
      '<div class="ppsb-parts" style="--n:' + Math.max(1, parts.length) + '">' + parts.map(function (p) { return partHTML(p, sc, st, o); }).join("") + "</div>" +
      (anyW && !sc.grief ? '<p class="ppsb-wmark"><span class="ppsb-you">weights set by you</span><button type="button" class="ppsb-link" data-sb="reset-w">Reset weights</button></p>' : "") +
      (st.said ? '<p class="ppsb-said" role="status">' + txt(st.said, o) + "</p>" : "") +
      (st.err ? '<p class="ppsb-said bad" role="alert">' + esc(st.err) + "</p>" : "") +
      howHTML(sc, st, o) + "</section>";
  }

  /* ---------- behaviour ---------- */
  function paint(el) {
    var st = el._ppsb, d = st.how;
    var det = el.querySelector(".ppsb-how"); if (det) st.how = det.open; else st.how = d;
    el.innerHTML = html(st.score, st, st.opts);
    // pages that size themselves to one screen (Money, Spirit) can measure again
    try { el.dispatchEvent(new CustomEvent("ppscorebar-paint", { bubbles: true })); } catch (e) { /* old browser */ }
    var f =st.edit === "score" ? el.querySelector('.ppsb-form input[name="v"]') : st.edit ? el.querySelector('.ppsb-wf input[name="pct"]') : null;
    if (f) { f.focus(); if (f.select) f.select(); }
  }
  function run(el, p) {
    var st = el._ppsb; st.err = "";
    return Promise.resolve(p).then(function (r) {
      st.edit = null;
      if (r && r.said != null) st.said = r.said;
      if (r && r.score) st.score = r.score;
      paint(el);
    }).catch(function (e) { st.err = (e && e.message) || "That could not be saved."; paint(el); });
  }
  function wire(el) {
    el.addEventListener("click", function (e) {
      var st = el._ppsb; if (!st) return;
      var b = e.target.closest ? e.target.closest("[data-sb]") : null, o = st.opts;
      if (!b || !el.contains(b)) {
        if (e.target.closest && e.target.closest(".ppsb-form,.ppsb-wf,.ppsb-how")) e.stopPropagation();
        return;
      }
      e.stopPropagation(); e.preventDefault();
      var a = b.getAttribute("data-sb");
      if (a === "edit-score") { st.edit = st.edit === "score" ? null : "score"; st.said = ""; paint(el); }
      else if (a === "edit-w") { st.edit = "w:" + b.getAttribute("data-k"); st.said = ""; paint(el); }
      else if (a === "cancel") { st.edit = null; paint(el); var bk = el.querySelector('[data-sb="edit-score"]'); if (bk) bk.focus(); }
      else if (a === "quiet-off") { b.disabled = true; engine().then(function (E) { return E.setQuiet(client, false); }).then(function () { return refreshAll(); }).catch(function (e2) { b.disabled = false; st.err = (e2 && e2.message) || "That could not be saved."; paint(el); }); }
      else if (a === "clear" && o.onClear) run(el, o.onClear());
      else if (a === "reset-w" && o.onResetWeights) run(el, o.onResetWeights());
    });
    el.addEventListener("submit", function (e) {
      var st = el._ppsb; if (!st) return;
      var f = e.target; e.preventDefault(); e.stopPropagation();
      var o = st.opts, kind = f.getAttribute("data-sb-form");
      if (kind === "score") {
        var v = Math.max(0, Math.min(100, Math.round(Number(f.elements.v.value)))), uk = (f.querySelector('input[name="u"]:checked') || {}).value || "";
        var until = uk === "week" ? weekEnd() : uk === "date" ? (f.elements.d.value || null) : null;
        if (uk === "date" && !until) { st.err = "Pick the day it should last until."; paint(el); return; }
        if (o.onSetScore) run(el, o.onSetScore(v, until));
      } else if (kind === "weight") {
        var pct = Math.max(0, Math.min(100, Math.round(Number(f.elements.pct.value))));
        if (o.onSetWeight) run(el, o.onSetWeight(f.getAttribute("data-k"), pct));
      }
    });
    el.addEventListener("keydown", function (e) {
      var st = el._ppsb; if (!st) return;
      if (e.key === "Escape" && st.edit) { e.stopPropagation(); st.edit = null; paint(el); return; }
      var c = e.target;
      if ((e.key === "Enter" || e.key === " ") && c.classList && c.classList.contains("ppsb-part") && c.getAttribute("role") === "button") { e.preventDefault(); c.click(); }
    });
    // the date field picks "Until" by itself
    el.addEventListener("input", function (e) { if (e.target.name === "d") { var r = el.querySelector('input[name="u"][value="date"]'); if (r) r.checked = true; } });
  }
  function mount(el, score, opts) {
    if (!el || !score) return;
    ensureCss(el);
    var first = !el._ppsb;
    var prev = el._ppsb || {};
    el._ppsb = { score: score, opts: opts || {}, edit: prev.edit || null, said: prev.said || "", err: "", how: prev.how || false };
    if (first) wire(el);
    paint(el);
  }

  /* ---------- data: the engine, cached for every bar on every page ---------- */
  var client = null, cache = { data: null, at: 0, p: null }, enginePromise = null, engineFailedAt = 0, live = [];
  function engine() {
    if (window.PPScores) return Promise.resolve(window.PPScores);
    if (enginePromise) return enginePromise;
    if (engineFailedAt && Date.now() - engineFailedAt < FRESH_MS) return Promise.reject(new Error("no score engine"));
    enginePromise = new Promise(function (res, rej) {
      var s = document.createElement("script"); s.src = ENGINE;
      s.onload = function () { window.PPScores ? res(window.PPScores) : rej(new Error("no score engine")); };
      s.onerror = function () { rej(new Error("no score engine")); };
      document.head.appendChild(s);
    });
    enginePromise.catch(function () { enginePromise = null; engineFailedAt = Date.now(); });
    return enginePromise;
  }
  function loadAll(force) {
    if (!force && cache.data && Date.now() - cache.at < FRESH_MS) return Promise.resolve(cache.data);
    if (cache.p) return cache.p;
    if (!client) return Promise.reject(new Error("not signed in"));
    cache.p = engine().then(function (E) { return E.load(client, null, force ? { fresh: true } : undefined); }).then(function (d) { cache.data = d || {}; cache.at = Date.now(); cache.p = null; return cache.data; },
      function (e) { cache.p = null; throw e; });
    return cache.p;
  }
  /* V2.9.9: the engine announces every fresh reckoning of today's scores ("pp-scores": after a write that feeds a score,
     the 5-minute tick, Home's read): every bar on screen takes the new number, so a page never shows an older one */
  if (window.addEventListener) window.addEventListener("pp-scores", function (e) {
    var d = e && e.detail && e.detail.scores; if (!d) return;
    cache.data = d; cache.at = Date.now();
    live = live.filter(function (x) { return x.isConnected; });
    live.forEach(function (x) { var p = x.getAttribute("pillar"); if (!d[p]) return; if (x._ppsb) { x._ppsb.score = d[p]; paint(x); } else renderEl(x, d); });
  });
  /* after a change: fetch again and repaint every bar on screen; Home and others can listen for "pp-score-change" */
  function refreshAll(pillar) {
    return loadAll(true).then(function (d) {
      live = live.filter(function (x) { return x.isConnected; });
      live.forEach(function (x) { var p = x.getAttribute("pillar"); if (d[p] && x._ppsb) { x._ppsb.score = d[p]; paint(x); } });
      try { window.dispatchEvent(new CustomEvent("pp-score-change", { detail: { pillar: pillar, scores: d } })); } catch (e) { /* old browser */ }
      return d;
    });
  }
  function engineOpts(el, pillar) {
    /* the engine answers with a sentence (r.sentence; r.said in the first contract); else a plain one of ours */
    var after = function (fallback) { return function (r) { var said = (r && (r.said || r.sentence)) || fallback; return refreshAll(pillar).then(function (d) { return { score: d[pillar], said: said }; }); }; };
    return {
      layout: el.getAttribute("layout") || "bar", partAttr: el.getAttribute("part-attr") || null, hideAmounts: el.hasAttribute("hide-amounts"),
      onSetScore: function (v, until) { return engine().then(function (E) { return E.setManual(client, pillar, v, until); }).then(after(until ? "Set to " + v + " until " + dm(until) + "." : "Set to " + v + " until you change it.")); },
      onClear: function () { return engine().then(function (E) { return E.setManual(client, pillar, null, null); }).then(after("Back to the calculated score.")); },
      onSetWeight: function (k, pct) { return engine().then(function (E) { return E.setWeight(client, pillar, k, pct); }).then(after("Weight set.")); },
      onResetWeights: function () { return engine().then(function (E) { return E.resetWeights(client, pillar); }).then(after("Weights are back to the usual ones.")); }
    };
  }
  function renderEl(el, d) {
    var pillar = el.getAttribute("pillar"), sc = d && d[pillar];
    if (!sc) return;
    el.classList.add("is-live");
    mount(el, sc, engineOpts(el, pillar));
  }
  if (window.customElements && !customElements.get("pp-scorebar")) {
    var Base = class extends HTMLElement {};
    Base.prototype.connectedCallback = function () {
      var el = this; ensureCss(el);
      if (live.indexOf(el) < 0) live.push(el);
      if (el._ppsb && el._ppsb.score) return;              // moved in the page: keep what it shows
      var stale = cache.data && Date.now() - cache.at >= FRESH_MS;
      if (cache.data) renderEl(el, cache.data);           // instant from the cache (even a stale one) ...
      if (!cache.data || stale) loadAll(false).then(function (d) { if (el.isConnected) { if (el._ppsb) { var s = d[el.getAttribute("pillar")]; if (s) { el._ppsb.score = s; paint(el); } } else renderEl(el, d); } }).catch(function () { /* engine missing or signed out: the fallback stays */ });
    };
    Base.prototype.disconnectedCallback = function () { var el = this; setTimeout(function () { if (!el.isConnected) live = live.filter(function (x) { return x !== el; }); }, 0); };
    customElements.define("pp-scorebar", Base);
  }

  window.PPScoreBar = {
    mount: mount, html: function (sc, o) { return html(sc, {}, o || {}); }, css: CSS,
    useClient: function (sb) { client = sb; },
    load: loadAll, refresh: refreshAll,
    /* the score Home and other summaries show: the number, or null in Quiet mode; set_by_you for the small mark */
    shown: function (sc) { return !sc || sc.grief ? { n: null, you: false, calm: !!(sc && sc.grief) } : { n: sc.score, you: !!sc.set_by_you, calm: false }; },
    _setCache: function (d) { cache.data = d; cache.at = Date.now(); }   // tests only
  };
})();
