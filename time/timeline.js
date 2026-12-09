/* ARCHIVED (Time redesign, 2026-12-03): replaced by time/metro.js (Life map), time/matrix.js (Year) and time/week.js (Week).
   No longer loaded by index.html; kept, not deleted. */
/* The timeline: one continuous line of days, drawn on a canvas so it stays smooth from a whole life down to a week.
   What is drawn depends on how many pixels a day gets:
     life  (a day is under 0.6 px)  chapters as bands, milestones as pins, months as small bars of recorded hours
     year  (0.6 to 14 px)           the same, plus a heatmap: one cell per day, darker = fuller
     week  (14 px and more)         one bar per day, hours stacked by area in the area colours
   Filled = it happened. Outlined = planned. Hatched = hours that come from a default duration.
   Wheel or pinch zooms, drag pans. Keys: arrows move, + and − zoom, Home shows everything, T goes to today.
   The component only draws and reports clicks; the page decides what a click opens. No data leaves it. */
(function () {
  var DAY = 864e5, P = window.PPTimeline = {};
  var p2 = function (n) { return (n < 10 ? "0" : "") + n; };
  var dn = function (s) { return Math.round(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / DAY); };
  var ds = function (n) { var d = new Date(n * DAY); return d.getUTCFullYear() + "-" + p2(d.getUTCMonth() + 1) + "-" + p2(d.getUTCDate()); };
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], WDN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  var KEYS = { Finance: "task", Maintenance: "task", Career: "work", Health: "health", Growth: "growth", Relationships: "people", Sol: "sol", "No area": "none" };
  var ORDER = ["Career", "Finance", "Maintenance", "Health", "Growth", "Relationships", "Sol", "No area"];
  var PIN_KEY = { education: "growth", work: "work", move: "none", travel: "growth", personal: "people", health: "health", other: "none", event: "people", deadline: "task", due: "task" };
  var hrs = function (min) { var h = Math.round(min / 6) / 10; return String(h).replace(".", ",") + " h"; };
  var sayDate = function (s, prec) { var y = s.slice(0, 4), m = MON[+s.slice(5, 7) - 1]; return prec === "year" ? y : prec === "month" ? m + " " + y : +s.slice(8, 10) + " " + m + " " + y; };
  P.LEVELS = ["life", "year", "week"];
  P.levelOf = function (ppd) { return ppd < 0.6 ? "life" : ppd < 14 ? "year" : "week"; };

  P.mount = function (host, o) {
    o = o || {};
    host.innerHTML = '<div class="tl-wrap"><canvas class="tl-c" tabindex="0" role="application" aria-roledescription="timeline" aria-label="Timeline. Arrow keys move, plus and minus zoom, Home shows everything, T goes to today."></canvas><div class="tl-tip" role="status" hidden></div><p class="sr" aria-live="polite"></p></div>';
    var wrap = host.firstChild, cv = wrap.querySelector("canvas"), tip = wrap.querySelector(".tl-tip"), live = wrap.querySelector(".sr"), ctx = cv.getContext("2d");
    var S = { W: 0, H: 0, left: 0, ppd: 1, mode: o.mode || "past", sel: null, hits: [], hover: null, ready: false }, D = null, col = {}, raf = 0, anim = null, liveT = 0;
    var reduced = function () { try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; } };

    /* ----- colours come from the page's tokens, read once per theme ----- */
    function readColours() {
      var cs = getComputedStyle(wrap), v = function (n, d) { return (cs.getPropertyValue(n) || "").trim() || d; };
      col = { text: v("--text", "#222"), muted: v("--muted", "#777"), line: v("--line", "rgba(0,0,0,.15)"), track: v("--track", "rgba(0,0,0,.08)"), card: v("--card", "#fff"), bg: v("--bg", "#fff"), heat: v("--heat", "#444"), font: v("--sans", "system-ui, sans-serif"), a: {} };
      ["task", "work", "health", "growth", "people", "sol", "none"].forEach(function (k) { col.a[k] = { c: v("--area-" + k, "#888"), soft: v("--area-" + k + "-soft", "#ddd"), text: v("--area-" + k + "-text", "#555") }; });
      col.a.sol.c = v("--area-sol-ink", col.a.sol.c);
    }
    var areaCol = function (area) { return col.a[KEYS[area] || "none"]; };

    /* ----- geometry ----- */
    function domain() { var t = dn(D.today); return S.mode === "future" ? [t - 1, Math.max(dn(D.end), t + 30) + 1] : [dn(D.birth), t + 2]; }
    function bands() { return S.mode === "future" ? D.goalBands : D.chapters; }
    function laneCount() { return S.mode === "future" ? Math.max(1, D.goalBands.length) : Math.max(1, D.lanes); }
    function layout() {
      var small = S.W < 560, laneH = small ? 22 : 26, n = laneCount();
      S.laneH = laneH; S.yCh = 10; S.hCh = n * (laneH + 4);
      S.yPin = S.yCh + S.hCh + 2; S.hPin = small ? 50 : 62;
      S.yData = S.yPin + S.hPin + 8; S.hData = small ? 86 : 104;
      S.yAx = S.yData + S.hData + 6; S.H = S.yAx + 24;
    }
    function minPpd() { var d = domain(); return (S.W - 28) / (d[1] - d[0]); }
    function maxPpd() { return S.W / 5; }
    function clamp() {
      var d = domain(), lo = minPpd(); S.ppd = Math.max(lo, Math.min(maxPpd(), S.ppd));
      var pad = 14 / S.ppd, span = S.W / S.ppd, a = d[0] - pad, b = d[1] + pad - span;
      S.left = b < a ? (d[0] + d[1]) / 2 - span / 2 : Math.max(a, Math.min(b, S.left));
    }
    var X = function (n) { return (n - S.left) * S.ppd; }, dayAt = function (x) { return S.left + x / S.ppd; };
    function resize() {
      var w = Math.max(240, Math.floor(wrap.clientWidth)); if (!w) return;
      var keep = S.ready ? dayAt(S.W / 2) : null, was = S.W; S.W = w; layout();
      var dpr = Math.min(3, window.devicePixelRatio || 1);
      cv.width = Math.round(S.W * dpr); cv.height = Math.round(S.H * dpr); cv.style.height = S.H + "px"; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (D) { if (!S.ready) first(); else { if (was) S.ppd *= S.W / was; S.left = keep - S.W / 2 / S.ppd; clamp(); } }
      draw();
    }

    /* The first view: a whole life for the past; about the next 14 months for the future. */
    function first() { fit(false); if (S.mode === "future") { S.ppd = Math.max(minPpd(), S.W / 430); S.left = dn(D.today) - 20 / S.ppd; clamp(); changed(); } S.ready = true; }

    /* ----- moving ----- */
    function fit(animate) { var d = domain(); go({ ppd: minPpd(), left: d[0] - 14 / minPpd() }, animate); }
    function go(t, animate) {
      var ppd = Math.max(minPpd(), Math.min(maxPpd(), t.ppd != null ? t.ppd : S.ppd)), left = t.center != null ? t.center - S.W / 2 / ppd : t.left != null ? t.left : S.left;
      if (animate === false || reduced()) { S.ppd = ppd; S.left = left; clamp(); changed(); draw(); return; }
      var from = { ppd: S.ppd, c: dayAt(S.W / 2) }, toC = left + S.W / 2 / ppd, t0 = performance.now(), dur = 420;
      cancelAnimationFrame(raf); anim = true;
      (function step(now) {
        var k = Math.min(1, (now - t0) / dur), e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
        S.ppd = Math.exp(Math.log(from.ppd) + (Math.log(ppd) - Math.log(from.ppd)) * e);       // zoom is felt in ratios, so ease the logarithm
        S.left = from.c + (toC - from.c) * e - S.W / 2 / S.ppd; clamp(); paint();
        if (k < 1) raf = requestAnimationFrame(step); else { anim = null; changed(); }
      })(t0);
    }
    function zoomAt(x, factor) { var d = dayAt(x); S.ppd = Math.max(minPpd(), Math.min(maxPpd(), S.ppd * factor)); S.left = d - x / S.ppd; clamp(); changed(); draw(); }
    function panBy(px) { S.left += px / S.ppd; clamp(); changed(); draw(); }
    function level(name, around) {
      if (name === "life") return fit(true);
      var c = around != null ? around : dayAt(S.W / 2), t = dn(D.today), ppd = name === "week" ? S.W / 9 : S.W / 380, half = S.W / 2 / ppd;
      var whole = S.mode === "past" ? dayAt(S.W) >= t : dayAt(0) <= t + 1;                             // today is in view: a level button keeps it there
      if (around == null && S.mode === "past" && (whole || c + half > t)) c = t + 1 + 14 / ppd - half;       // keep today at the right edge instead of empty future
      if (around == null && S.mode === "future" && (whole || c - half < t)) c = t + half - 14 / ppd;
      go({ ppd: ppd, center: c }, true);
    }
    function range(a, b) { var x = dn(a), y = dn(b), span = Math.max(7, y - x), ppd = (S.W - 28) / (span * 1.16); go({ ppd: ppd, center: (x + y) / 2 }, true); }
    function changed() {
      if (o.onView) o.onView(view());
      clearTimeout(liveT); liveT = setTimeout(function () { live.textContent = describe(); }, 500);
    }
    function view() { var a = Math.floor(dayAt(0)), b = Math.ceil(dayAt(S.W)); return { from: ds(a), to: ds(b), level: P.levelOf(S.ppd), ppd: S.ppd, mode: S.mode }; }
    function describe() {
      if (!D) return ""; var v = view(), a = dn(v.from), b = dn(v.to);
      var ch = bands().filter(function (c) { return dn(c.start) <= b && dn(c.end) >= a; }).map(function (c) { return c.title; });
      var pins = pinsNow().filter(function (m) { var n = dn(m.date); return n >= a && n <= b; }).length;
      return "Showing " + sayDate(v.from, v.level === "week" ? "day" : "month") + " to " + sayDate(v.to, v.level === "week" ? "day" : "month") + ", " + v.level + " view. " + (ch.length ? (S.mode === "future" ? "Goals: " : "Chapters: ") + ch.slice(0, 6).join(", ") + ". " : "") + pins + (pins === 1 ? " pin." : " pins.");
    }
    function pinsNow() { return S.mode === "future" ? D.pins : D.milestones; }

    /* ----- drawing ----- */
    function draw() { cancelAnimationFrame(raf); raf = requestAnimationFrame(paint); }
    function fitText(t, w) { if (w < 14) return ""; if (ctx.measureText(t).width <= w) return t; var n = t.length; while (n > 1 && ctx.measureText(t.slice(0, n) + "…").width > w) n--; return n > 1 ? t.slice(0, n) + "…" : ""; }
    function rr(x, y, w, h, r) { w = Math.max(0.5, w); h = Math.max(0.5, h); r = Math.max(0, Math.min(r, w / 2, h / 2)); ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
    function paint() {
      if (!D || !S.W) return;
      var W = S.W, H = S.H, a = Math.floor(dayAt(0)) - 1, b = Math.ceil(dayAt(W)) + 1, t = dn(D.today), lv = P.levelOf(S.ppd);
      S.hits = []; ctx.clearRect(0, 0, W, H); ctx.textBaseline = "middle"; ctx.lineWidth = 1;
      ticks(a, b, lv);
      /* the side of today that is not this page's is shaded */
      var tx = X(t + (S.mode === "future" ? 0 : 1));
      ctx.fillStyle = col.track; if (S.mode === "past" && tx < W) ctx.fillRect(tx, 0, W - tx, S.yAx); if (S.mode === "future" && tx > 0) ctx.fillRect(0, 0, tx, S.yAx);
      drawBands(a, b); drawPins(a, b); if (lv === "week") drawBars(a, b); else if (lv === "year") drawHeat(a, b); else drawMonths(a, b);
      /* today */
      var nx = X(t + 0.5);
      if (nx > -40 && nx < W + 40) { ctx.strokeStyle = col.text; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(nx, 2); ctx.lineTo(nx, S.yAx); ctx.stroke(); ctx.lineWidth = 1;
        ctx.font = "600 10.5px " + col.font; var tw = ctx.measureText("TODAY").width + 10, lx = Math.max(2, Math.min(W - tw - 2, S.mode === "future" ? nx + 3 : nx - tw - 3)); ctx.fillStyle = col.text; rr(lx, 0, tw, 15, 4); ctx.fill(); ctx.fillStyle = col.card; ctx.textAlign = "left"; ctx.fillText("TODAY", lx + 5, 8); }
    }
    function ticks(a, b, lv) {
      var y0 = new Date(a * DAY).getUTCFullYear(), y1 = new Date(b * DAY).getUTCFullYear(), pxY = S.ppd * 365.25, pxM = S.ppd * 30.4, y, m, n, x;
      ctx.font = "400 11px " + col.font; ctx.textAlign = "left"; ctx.fillStyle = col.muted; ctx.strokeStyle = col.track;
      var line = function (x, strong) { ctx.strokeStyle = strong ? col.line : col.track; ctx.beginPath(); ctx.moveTo(Math.round(x) + 0.5, S.yCh); ctx.lineTo(Math.round(x) + 0.5, S.yAx + (strong ? 6 : 0)); ctx.stroke(); };
      var label = function (x, s, bold) { if (x < -3) return; ctx.font = (bold ? "600" : "400") + " 11px " + col.font; ctx.fillStyle = bold ? col.text : col.muted; ctx.fillText(s, x + 4, S.yAx + 14); };
      var stepY = pxY >= 34 ? 1 : pxY >= 15 ? 2 : pxY >= 7 ? 5 : 10;
      if (lv === "week") {
        for (n = a; n <= b; n++) { var d = new Date(n * DAY), wd = d.getUTCDay(), first = d.getUTCDate() === 1; x = X(n);
          if (wd === 1 || first) line(x, first);
          if (S.ppd >= 56) label(x, WDN[wd] + " " + d.getUTCDate() + (first || n === a + 1 ? " " + MON[d.getUTCMonth()] : ""), wd === 1);
          else if (S.ppd >= 26) label(x, (wd === 1 || first ? d.getUTCDate() + " " + MON[d.getUTCMonth()] : String(d.getUTCDate())), wd === 1);
          else if (wd === 1) label(x, d.getUTCDate() + " " + MON[d.getUTCMonth()], false); }
        ctx.font = "600 11px " + col.font; ctx.fillStyle = col.muted; ctx.textAlign = "right"; ctx.fillText(MON[new Date(dayAt(S.W / 2) * DAY).getUTCMonth()] + " " + new Date(dayAt(S.W / 2) * DAY).getUTCFullYear(), S.W - 4, S.yCh - 2 + 6); ctx.textAlign = "left";
        return;
      }
      for (y = y0; y <= y1 + 1; y++) {
        if (pxM >= 13) for (m = 0; m < 12; m++) { n = Math.round(Date.UTC(y, m, 1) / DAY); if (n < a || n > b) continue; x = X(n); line(x, m === 0);
          if (m === 0) label(x, String(y), true); else if (pxM >= 30 || (pxM >= 13 && m % 3 === 0)) label(x, MON[m], false); }
        else { n = Math.round(Date.UTC(y, 0, 1) / DAY); if (n < a - 400 || n > b) continue; x = X(n); if (y % stepY === 0) { line(x, true); label(x, String(y), y % (stepY === 1 ? 5 : 10) === 0); } else if (pxY >= 7) line(x, false); }
      }
    }
    function bandColour(c) { return c.colour ? { c: c.colour, soft: c.colour, text: col.text, own: true } : c.area ? areaCol(c.area) : col.a[{ place: "none", education: "growth", work: "work", relationship: "people" }[c.kind] || "none"]; }
    function drawBands(a, b) {
      var W = S.W, list = bands(), t = dn(D.today);
      ctx.font = "500 12px " + col.font; ctx.textAlign = "left";
      if (!list.length) { ctx.fillStyle = col.muted; ctx.fillText(S.mode === "future" ? "No goal has a due date yet." : "No chapters yet. Add the first one below, or ask Claude.", 12, S.yCh + S.laneH / 2); return; }
      list.forEach(function (c) {
        var s = dn(c.start), e = c.ongoing || !c.end ? t + 1 : dn(c.end); if (e < a || s > b) return;
        var x0 = X(s), x1 = Math.max(X(e), x0 + 3), y = S.yCh + c.lane * (S.laneH + 4), k = bandColour(c), cx0 = Math.max(-6, x0), cx1 = Math.min(W + 6, x1), w = cx1 - cx0;
        ctx.globalAlpha = c.proposed ? 0.62 : 1; ctx.fillStyle = k.soft; rr(cx0, y, w, S.laneH, 6); ctx.fill(); ctx.globalAlpha = 1;
        if (c.progress != null) { ctx.save(); rr(cx0, y, w, S.laneH, 6); ctx.clip(); ctx.globalAlpha = 0.55; ctx.fillStyle = k.c; ctx.fillRect(x0, y, (x1 - x0) * Math.max(0, Math.min(1, c.progress / 100)), S.laneH); ctx.restore(); ctx.globalAlpha = 1; }
        ctx.strokeStyle = k.c; ctx.lineWidth = S.sel === c.id ? 2 : 1; if (c.proposed) ctx.setLineDash([4, 3]); rr(cx0 + 0.5, y + 0.5, w - 1, S.laneH - 1, 6); ctx.stroke(); ctx.setLineDash([]); ctx.lineWidth = 1;
        if (c.ongoing && x1 < W + 6 && S.mode === "past") { ctx.fillStyle = k.c; ctx.beginPath(); ctx.moveTo(x1 + 2, y + S.laneH / 2 - 4); ctx.lineTo(x1 + 8, y + S.laneH / 2); ctx.lineTo(x1 + 2, y + S.laneH / 2 + 4); ctx.fill(); }
        var tx = Math.max(x0, 0) + 8, room = cx1 - tx - 8, txt = fitText(c.title + (c.progress != null ? " · " + c.progress + "%" : ""), room);
        if (txt) { ctx.fillStyle = k.own ? col.text : k.text; ctx.fillText(txt, tx, y + S.laneH / 2 + 0.5); }
        S.hits.push({ x: cx0, y: y, w: w, h: S.laneH, type: S.mode === "future" ? "goal" : "chapter", id: c.id, tip: [c.title, c.sub || ""] });
      });
    }
    function drawPins(a, b) {
      var list = pinsNow(), rows = S.hPin > 55 ? 3 : 2, ends = [], base = S.yPin + S.hPin - 7, shown = [];
      for (var i = 0; i < rows; i++) ends.push(-1e9);
      ctx.font = "400 11.5px " + col.font; ctx.textAlign = "left";
      ctx.strokeStyle = col.line; ctx.beginPath(); ctx.moveTo(0, base + 0.5); ctx.lineTo(S.W, base + 0.5); ctx.stroke();
      list.forEach(function (m) {
        var n = dn(m.date); if (n < a - 300 || n > b) return;
        var x = X(n + (m.precision === "day" || !m.precision ? 0.5 : m.precision === "month" ? 15 : 182)); if (x < -200 || x > S.W + 10) return;
        var text = m.title, w = Math.min(170, ctx.measureText(text).width), row = -1, flip = x + 8 + w > S.W - 2 && x - 8 - w > 0, start = flip ? x - 8 - w : x + 2;
        for (var r = 0; r < rows; r++) if (start > ends[r] + 10) { row = r; break; }
        shown.push({ m: m, x: x, row: row, w: w, flip: flip });
        if (row >= 0) ends[row] = flip ? x + 6 : x + 8 + w;
      });
      shown.forEach(function (p) {
        var m = p.m, k = col.a[PIN_KEY[m.kind] || "none"], ly = S.yPin + p.row * 15 + 8, sel = S.sel === m.id;
        ctx.strokeStyle = k.c; ctx.globalAlpha = m.proposed ? 0.7 : 1;
        if (p.row >= 0 && p.x > -180) { ctx.beginPath(); ctx.moveTo(p.x + 0.5, ly); ctx.lineTo(p.x + 0.5, base - 4); ctx.stroke(); ctx.fillStyle = col.text; ctx.font = (sel ? "600" : "400") + " 11.5px " + col.font; ctx.textAlign = p.flip ? "right" : "left"; ctx.fillText(fitText(m.title, 170), p.x + (p.flip ? -5 : 5), ly); ctx.textAlign = "left"; }
        ctx.fillStyle = m.proposed ? col.card : k.c; ctx.lineWidth = 1.5; ctx.beginPath();
        if (m.kind === "deadline" || m.kind === "due") { ctx.moveTo(p.x, base - 5.5); ctx.lineTo(p.x + 5.5, base); ctx.lineTo(p.x, base + 5.5); ctx.lineTo(p.x - 5.5, base); ctx.closePath(); } else ctx.arc(p.x, base, sel ? 6 : 4.5, 0, 7);
        ctx.fill(); ctx.stroke(); ctx.lineWidth = 1; ctx.globalAlpha = 1;
        S.hits.push({ x: p.x - 9, y: base - 9, w: 18, h: 18, type: "pin", id: m.id, date: m.date, tip: [m.title, m.sub || sayDate(m.date, m.precision || "day")] });
        if (p.row >= 0) S.hits.push({ x: p.flip ? p.x - p.w - 8 : p.x, y: ly - 7, w: p.w + 8, h: 14, type: "pin", id: m.id, date: m.date, tip: [m.title, m.sub || sayDate(m.date, m.precision || "day")] });
      });
      if (!list.length) { ctx.fillStyle = col.muted; ctx.fillText(S.mode === "future" ? "No deadlines, events or trips ahead." : "No milestones yet.", 12, S.yPin + 14); }
    }
    function dayTip(n, d) {
      var s = ds(n), dt = new Date(n * DAY), head = WDN[dt.getUTCDay()] + " " + sayDate(s, "day"), lines = [];
      if (!d) return [head, "Nothing recorded"];
      ORDER.forEach(function (ar) { if (d.by[ar]) lines.push((ar === "Maintenance" ? "Admin" : ar) + " " + hrs(d.by[ar])); });
      var out = [head, d.total ? hrs(d.total) + " recorded" : "", lines.join(" · ")];
      if (d.planned) out.push(hrs(d.planned) + " planned"); if (d.def) out.push(hrs(d.def) + " from default durations");
      return out.filter(Boolean);
    }
    function drawMonths(a, b) {
      var y0 = new Date(a * DAY).getUTCFullYear(), y1 = new Date(b * DAY).getUTCFullYear(), base = S.yData + S.hData, max = D.monthMax || 1;
      ctx.fillStyle = col.muted; ctx.font = "400 11px " + col.font; ctx.textAlign = "left";
      for (var y = y0; y <= y1; y++) for (var m = 0; m < 12; m++) {
        var key = y + "-" + p2(m + 1), v = D.months[key]; if (!v) continue;
        var n = Math.round(Date.UTC(y, m, 1) / DAY), x = X(n), w = Math.max(1.5, S.ppd * 30.4 - 0.5), h = Math.max(2, (v.total + v.planned) / max * (S.hData - 16));
        ctx.fillStyle = col.heat; ctx.globalAlpha = 0.75; ctx.fillRect(x, base - h, w, h); ctx.globalAlpha = 1;
        S.hits.push({ x: x, y: S.yData, w: Math.max(4, w), h: S.hData, type: "month", date: key + "-15", tip: [MON[m] + " " + y, hrs(v.total) + " recorded" + (v.planned ? " · " + hrs(v.planned) + " planned" : "")] });
      }
      ctx.fillStyle = col.muted; ctx.fillText(S.mode === "future" ? "Planned hours per month" : "Recorded hours per month · zoom in for days", 4, S.yData + 7);
    }
    function heatAlpha(min) { return min <= 0 ? 0 : min < 60 ? 0.2 : min < 180 ? 0.38 : min < 360 ? 0.58 : min < 540 ? 0.78 : 0.95; }
    function drawHeat(a, b) {
      var cw = S.ppd * 7, rowH = Math.min(13, (S.hData - 14) / 7), top = S.yData + 14, start = a - ((new Date(a * DAY).getUTCDay() + 6) % 7), t = dn(D.today);
      ctx.font = "400 11px " + col.font; ctx.fillStyle = col.muted; ctx.textAlign = "left"; ctx.fillText(S.mode === "future" ? "Planned hours per day · darker is fuller" : "Hours per day · darker is fuller", 4, S.yData + 6);
      for (var w = start; w <= b; w += 7) {
        var x = X(w);
        for (var i = 0; i < 7; i++) {
          var n = w + i, d = D.days[ds(n)], y = top + i * rowH, cwid = Math.max(1, cw - (cw > 5 ? 1.5 : 0.5)), ch = rowH - (rowH > 5 ? 1.5 : 0.5);
          if (n < domain()[0] || n > domain()[1]) continue;
          ctx.fillStyle = col.track; ctx.fillRect(x, y, cwid, ch);
          if (d) {
            if (d.total > 0) { ctx.globalAlpha = heatAlpha(d.total); ctx.fillStyle = col.heat; ctx.fillRect(x, y, cwid, ch); ctx.globalAlpha = 1; }
            else if (d.planned > 0) { ctx.globalAlpha = heatAlpha(d.planned) * 0.6; ctx.fillStyle = col.heat; ctx.fillRect(x, y, cwid, ch); ctx.globalAlpha = 1; }
          }
          if (n === t) { ctx.strokeStyle = col.text; ctx.lineWidth = 1.5; ctx.strokeRect(x - 0.5, y - 0.5, cwid + 1, ch + 1); ctx.lineWidth = 1; }
        }
        S.hits.push({ x: x, y: top, w: cw, h: rowH * 7, type: "heat", week: w, rowH: rowH, top: top });
      }
    }
    function hatch(x, y, w, h) {
      ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); ctx.strokeStyle = col.card; ctx.globalAlpha = 0.75; ctx.lineWidth = 1.5;
      for (var i = -h; i < w + h; i += 5) { ctx.beginPath(); ctx.moveTo(x + i, y + h); ctx.lineTo(x + i + h, y); ctx.stroke(); }
      ctx.restore();
    }
    function drawBars(a, b) {
      var max = 240, n, d, base = S.yData + S.hData, top = S.yData + 12, bw = Math.max(3, Math.min(64, S.ppd * 0.72)), t = dn(D.today);
      for (n = a; n <= b; n++) { d = D.days[ds(n)]; if (d) max = Math.max(max, d.total + d.planned); }
      max = Math.ceil(max / 120) * 120; var sc = (base - top) / max;
      ctx.font = "400 10.5px " + col.font; ctx.textAlign = "left";
      for (var g = 120; g <= max; g += max > 600 ? 240 : 120) { var gy = base - g * sc; ctx.strokeStyle = col.track; ctx.beginPath(); ctx.moveTo(0, Math.round(gy) + 0.5); ctx.lineTo(S.W, Math.round(gy) + 0.5); ctx.stroke(); ctx.fillStyle = col.muted; ctx.fillText(g / 60 + " h", 4, gy - 6); }
      ctx.strokeStyle = col.line; ctx.beginPath(); ctx.moveTo(0, base + 0.5); ctx.lineTo(S.W, base + 0.5); ctx.stroke();
      for (n = a; n <= b; n++) {
        d = D.days[ds(n)]; var x = X(n) + (S.ppd - bw) / 2, y = base;
        if (d) {
          var defLeft = d.defDone || 0;
          ORDER.forEach(function (ar) {
            var m = d.by[ar]; if (!m) return; var h = Math.max(1.5, m * sc), k = areaCol(ar); y -= h;
            ctx.fillStyle = k.c; rr(x, y, bw, h - (h > 4 ? 1 : 0), Math.min(3, bw / 4)); ctx.fill();
            var dm = (d.defBy && d.defBy[ar]) || 0; if (dm > 0) hatch(x, y, bw, Math.min(h, dm * sc));
          });
          ORDER.forEach(function (ar) {
            var m = d.plannedBy[ar]; if (!m) return; var h = Math.max(2, m * sc), k = areaCol(ar); y -= h;
            ctx.fillStyle = k.soft; ctx.globalAlpha = 0.55; rr(x, y, bw, h - 1, Math.min(3, bw / 4)); ctx.fill(); ctx.globalAlpha = 1;
            ctx.strokeStyle = k.c; ctx.setLineDash([3, 2]); rr(x + 0.5, y + 0.5, bw - 1, Math.max(1, h - 2), Math.min(3, bw / 4)); ctx.stroke(); ctx.setLineDash([]);
          });
          if (S.ppd >= 40 && d.total + d.planned > 0) { ctx.fillStyle = col.muted; ctx.textAlign = "center"; ctx.fillText(hrs(d.total + d.planned), x + bw / 2, y - 7); ctx.textAlign = "left"; }
        }
        if (n >= domain()[0] && n <= domain()[1]) S.hits.push({ x: X(n), y: S.yData, w: S.ppd, h: S.hData + 22, type: "day", date: ds(n), tip: dayTip(n, d) });
      }
    }

    /* ----- pointer, wheel, keys ----- */
    function hitAt(x, y) { for (var i = S.hits.length - 1; i >= 0; i--) { var h = S.hits[i]; if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) return h; } return null; }
    function showTip(h, x, y) {
      if (!h) { tip.hidden = true; return; }
      var lines = h.tip;
      if (h.type === "heat") { var i = Math.max(0, Math.min(6, Math.floor((y - h.top) / h.rowH))), n = h.week + i; lines = dayTip(n, D.days[ds(n)]); }
      if (!lines || !lines.length) { tip.hidden = true; return; }
      tip.innerHTML = lines.filter(Boolean).map(function (l, k) { return (k ? "<span>" : "<b>") + String(l).replace(/[&<>]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]; }) + (k ? "</span>" : "</b>"); }).join("");
      tip.hidden = false; var tw = tip.offsetWidth, th = tip.offsetHeight;
      tip.style.left = Math.max(4, Math.min(S.W - tw - 4, x + 12)) + "px"; tip.style.top = Math.max(2, y - th - 10 < 2 ? y + 16 : y - th - 10) + "px";
    }
    function act(h, y) {
      if (!h) return;
      if (h.type === "chapter" || h.type === "goal") { if (o.onBand) o.onBand(h.id, h.type); }
      else if (h.type === "pin") { S.sel = h.id; level("week", dn(h.date) + 0.5); if (o.onPin) o.onPin(h.id, h.date); }
      else if (h.type === "month") level("year", dn(h.date));
      else if (h.type === "heat") { var i = Math.max(0, Math.min(6, Math.floor((y - h.top) / h.rowH))); level("week", h.week + i + 0.5); }
      else if (h.type === "day") { if (o.onDay) o.onDay(h.date); }
    }
    var ptrs = {}, drag = null, moved = 0, pinch = null;
    function pos(e) { var r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
    cv.addEventListener("pointerdown", function (e) {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      cancelAnimationFrame(raf); anim = null; ptrs[e.pointerId] = pos(e); try { cv.setPointerCapture(e.pointerId); } catch (x) {}
      var ids = Object.keys(ptrs);
      if (ids.length === 1) { drag = { x: e.clientX, left: S.left }; moved = 0; }
      else if (ids.length === 2) { var p = ptrs[ids[0]], q = ptrs[ids[1]]; pinch = { d: Math.max(20, Math.abs(p.x - q.x)), ppd: S.ppd, c: dayAt((p.x + q.x) / 2) }; drag = null; }
    });
    cv.addEventListener("pointermove", function (e) {
      var p = pos(e);
      if (ptrs[e.pointerId]) {
        ptrs[e.pointerId] = p; var ids = Object.keys(ptrs);
        if (pinch && ids.length === 2) { var a = ptrs[ids[0]], b = ptrs[ids[1]], mid = (a.x + b.x) / 2; S.ppd = Math.max(minPpd(), Math.min(maxPpd(), pinch.ppd * Math.max(20, Math.abs(a.x - b.x)) / pinch.d)); S.left = pinch.c - mid / S.ppd; clamp(); moved = 99; draw(); return; }
        if (drag) { var dx = e.clientX - drag.x; moved = Math.max(moved, Math.abs(dx)); if (moved > 3) { S.left = drag.left - dx / S.ppd; clamp(); tip.hidden = true; cv.classList.add("grab"); draw(); } return; }
      }
      if (e.pointerType === "mouse") { var h = hitAt(p.x, p.y); cv.style.cursor = h ? "pointer" : "grab"; showTip(h, p.x, p.y); }
    });
    function up(e) {
      var had = ptrs[e.pointerId]; delete ptrs[e.pointerId]; cv.classList.remove("grab");
      if (!Object.keys(ptrs).length) { if (moved > 3) changed(); else if (had && e.type === "pointerup") { var p = pos(e), h = hitAt(p.x, p.y); if (e.pointerType !== "mouse" && h && h.type !== "day" && h.type !== "chapter" && h.type !== "goal" && h.type !== "pin") showTip(h, p.x, p.y); act(h, p.y); } drag = null; pinch = null; }
      else if (Object.keys(ptrs).length === 1) { pinch = null; var id = Object.keys(ptrs)[0]; drag = { x: e.clientX, left: S.left }; moved = 99; }
    }
    cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
    cv.addEventListener("pointerleave", function () { tip.hidden = true; });
    cv.addEventListener("wheel", function (e) {
      // V2.9.9: the wheel scrolls the page; sideways (or Shift) pans; Ctrl/⌘ + wheel or a pinch zooms
      if (!D || (!e.ctrlKey && !e.metaKey && !e.shiftKey && Math.abs(e.deltaX) <= Math.abs(e.deltaY))) return;
      e.preventDefault(); cancelAnimationFrame(raf); anim = null;
      var p = pos(e), unit = e.deltaMode === 1 ? 32 : 1;
      if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) panBy((e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * unit);
      else zoomAt(p.x, Math.exp(-e.deltaY * unit * (e.ctrlKey ? 0.012 : 0.0022)));
      tip.hidden = true;
    }, { passive: false });
    cv.addEventListener("dblclick", function (e) { var p = pos(e); if (!hitAt(p.x, p.y)) zoomAt(p.x, 2.2); });
    cv.addEventListener("keydown", function (e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return; var k = e.key;
      if (k === "ArrowLeft" || k === "ArrowRight") { panBy((k === "ArrowLeft" ? -1 : 1) * S.W * (e.shiftKey ? 0.8 : 0.2)); }
      else if (k === "+" || k === "=" || k === "ArrowUp") zoomAt(S.W / 2, 1.6);
      else if (k === "-" || k === "_" || k === "ArrowDown") zoomAt(S.W / 2, 1 / 1.6);
      else if (k === "Home") fit(true);
      else if (k === "t" || k === "T") go({ center: dn(D.today) + (S.mode === "future" ? 1 : -1) * (S.W / 2 / S.ppd - 20 / S.ppd) }, true);
      else if (k === "Enter" || k === " ") { var c = ds(Math.floor(dayAt(S.W / 2))); if (P.levelOf(S.ppd) === "week") { if (o.onDay) o.onDay(c); } else level(P.levelOf(S.ppd) === "life" ? "year" : "week"); }
      else return;
      e.preventDefault();
    });
    var ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(function () { if (Math.floor(wrap.clientWidth) !== S.W) resize(); }) : null;
    if (ro) ro.observe(wrap);

    function setData(d) {
      D = d; D.months = {}; D.monthMax = 0;
      Object.keys(D.days || {}).forEach(function (k) { var m = D.months[k.slice(0, 7)] = D.months[k.slice(0, 7)] || { total: 0, planned: 0 }; m.total += D.days[k].total; m.planned += D.days[k].planned; });
      Object.keys(D.months).forEach(function (k) { var m = D.months[k]; D.monthMax = Math.max(D.monthMax, m.total + m.planned); });
      readColours(); if (!S.W) resize(); else { layout(); var dpr = Math.min(3, window.devicePixelRatio || 1); cv.width = Math.round(S.W * dpr); cv.height = Math.round(S.H * dpr); cv.style.height = S.H + "px"; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); if (!S.ready) first(); else clamp(); draw(); }
    }
    return {
      setData: setData,
      setMode: function (m) { if (S.mode === m && S.ready) return; S.mode = m; S.sel = null; if (D && S.W) { S.ready = false; resize(); } },
      level: level, range: range, fit: fit,
      zoomBy: function (f) { go({ ppd: S.ppd * f, center: dayAt(S.W / 2) }, true); },
      focus: function (date, lv) { level(lv || "week", dn(date) + 0.5); },
      select: function (id) { S.sel = id; draw(); },
      theme: function () { readColours(); draw(); },
      view: view, state: function () { return { ppd: S.ppd, left: S.left, W: S.W, H: S.H, level: P.levelOf(S.ppd), hits: S.hits.length, mode: S.mode, anim: !!anim }; },
      hits: function () { return S.hits.slice(); },
      destroy: function () { if (ro) ro.disconnect(); cancelAnimationFrame(raf); }
    };
  };
})();
