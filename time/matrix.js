/* The Year Time Matrix (Time › Past › Year): one year as a calendar grid, 12 months of day rectangles.
   All: each day split into strips, one per pillar, the strip's width its share of the day's hours, its height how
   full the day was; no colour mixing; empty days stay plain. A pillar layer: every day in that pillar's colour, its
   strength the day's score (full = good, faded = quiet), red = a bad day, hatched = no data (never "bad"). Money runs
   from yellow (received) to red (spent). Mood and Energy are extra views on the same grid.
   Hover and focus show the numbers, so colour is never the only cue. Arrow keys move between days; Enter opens the day.
   Narrow screens show one month at a time (‹ › or swipe).
   Dec: every day is the same rectangle (strips always full height; a day with fewer hours is lighter), there is more
   space between months than between days, no day-number row, and with o.fit the 12 rows fill the height left on screen.
   Other pages reuse the grid (Spirit's Mood year): o.cell(day, info) may return { cls, style, label, inner } for a
   day, and o.afterMonth(year, month) may return one extra row drawn under that month (a thin band). */
(function () {
  var X = window.PPMatrix = {};
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var MON = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  var PAD = function (n) { return (n < 10 ? "0" : "") + n; };
  var ORDER = ["work", "admin", "health", "people", "spirit", "money", "time", "skills", "none"];
  var NAME = { health: "Health", money: "Money", time: "Time and Place", work: "Work", people: "People", spirit: "Spirit", skills: "Skills", admin: "Admin", planner: "Admin", none: "No pillar", mood: "Mood", energy: "Energy" };
  var h1 = function (min) { var h = Math.round(min / 6) / 10; return String(h).replace(".", ",") + " h"; };
  var dim = function (y, m) { return new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); };

  X.mount = function (el, o) {
    var S = { year: o.year, layer: o.layer || "all", data: null, today: o.today, focus: null, month: +String(o.today).slice(5, 7) - 1, narrow: false };
    el.innerHTML = '<div class="mx-grid-wrap"></div><div class="mx-tip" role="tooltip" hidden></div>';
    var box = el.querySelector(".mx-grid-wrap"), tip = el.querySelector(".mx-tip");
    function dayOf(y, m, d) { return y + "-" + PAD(m + 1) + "-" + PAD(d); }
    function cellStyle(day) {
      var L = S.layer, info = S.data.days[day];
      if (o.cell) { var cx = o.cell(day, info); if (cx) return cx; }
      if (L === "places") {   // V2.3: home all day / around Berlin / travelling, from the location history
        var pd = S.data.places && S.data.places[day];
        if (info && info.future) return { cls: "plain" };
        if (!pd) return { cls: "none" };
        return pd.state === "away" ? { cls: "good", style: "--c:var(--p-people);--o:1" } : pd.state === "around" ? { cls: "good", style: "--c:var(--p-time);--o:0.7" } : { cls: "quiet", style: "--c:var(--p-time);--o:0.25" };
      }
      if (!info || info.future) return { cls: "plain" };
      if (L === "all") return { cls: info.total ? "mix" : "plain" };
      var sc = info.scores[L];
      if (sc == null) return { cls: "none" };
      if (sc.bad) return { cls: "bad" };
      var col = L === "money" ? "color-mix(in srgb, var(--p-bad) " + Math.round((sc.dir || 0) * 100) + "%, var(--p-money))" : L === "mood" ? "var(--p-spirit)" : L === "energy" ? "var(--p-health)" : "var(--p-" + L + ")";
      return { cls: sc.v >= 0.6 ? "good" : sc.v > 0.02 ? "quiet" : "zero", style: "--c:" + col + ";--o:" + (0.14 + 0.86 * sc.v).toFixed(2) };
    }
    function strips(info) {
      var hrs = foldSkills(info.hours), keys = ORDER.filter(function (k) { return hrs[k] > 0; }), tot = keys.reduce(function (a, k) { return a + hrs[k]; }, 0);
      if (!tot) return "";
      var full = Math.min(1, tot / 720);   // 12 hours fills the rectangle
      return '<span class="st" style="opacity:' + (0.45 + 0.55 * full).toFixed(2) + '">' + keys.map(function (k) { return '<i style="flex:' + hrs[k] + ";background:var(--p-" + k + ')"></i>'; }).join("") + "</span>";
    }
    function label(day) {
      if (o.cell) { var lc = o.cell(day, S.data.days[day]); if (lc && lc.label) return lc.label; }
      var info = S.data.days[day], d = new Date(day + "T12:00:00"), head = d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
      if (S.layer === "places") {
        var pd = S.data.places && S.data.places[day];
        if (info && info.future) return head + ": ahead";
        if (!pd) return head + ": no location data";
        var km = String(Math.round(pd.maxKm)) + " km";
        return head + ": " + (pd.state === "away" ? "travelling, up to " + km + " from Home" + (pd.awayHours ? ", " + String(pd.awayHours).replace(".", ",") + " h away" : "") : pd.state === "around" ? "around Berlin, up to " + km + " from Home" : "home all day");
      }
      if (!info || info.future) return head + (info && info.future ? ": ahead" : ": no data");
      var parts = [];
      if (S.layer === "all") {
        var hrs = foldSkills(info.hours), keys = ORDER.filter(function (k) { return hrs[k] > 0; });
        parts.push(keys.length ? keys.map(function (k) { return NAME[k] + " " + h1(hrs[k]); }).join(", ") : "nothing recorded");
      } else {
        var sc = info.scores[S.layer];
        parts.push(NAME[S.layer] + ": " + (sc == null ? "no data" : sc.bad ? "bad day, " + sc.why : (sc.v >= 0.6 ? "strong day" : sc.v > 0.02 ? "quiet day" : "nothing") + (sc.why ? ", " + sc.why : "")));
      }
      if (info.assumed) parts.push(info.assumed + (info.assumed === 1 ? " task's date assumed" : " tasks' dates assumed") + " (no finish time recorded)");
      return head + ": " + parts.join(". ");
    }
    function render() {
      S.narrow = el.clientWidth < 620;
      var y = S.year, h = "";
      var months = S.narrow ? [S.month] : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
      if (S.narrow) {
        h += '<div class="mx-mhead"><button type="button" class="pp-btn icon" data-mm="-1" aria-label="Previous month">‹</button><b>' + MON[S.month] + " " + y + '</b><button type="button" class="pp-btn icon" data-mm="1" aria-label="Next month">›</button></div>';
        h += '<div class="mx-cal" role="grid" aria-label="' + esc(MON[S.month] + " " + y) + '"><div class="mx-dow" role="row">' + ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(function (d) { return '<span role="columnheader">' + d + "</span>"; }).join("") + "</div><div class=\"mx-cal-days\" role=\"row\">";
        var lead = (new Date(Date.UTC(y, S.month, 1)).getUTCDay() + 6) % 7; for (var i = 0; i < lead; i++) h += '<span class="mx-pad"></span>';
        for (var d = 1; d <= dim(y, S.month); d++) h += cell(dayOf(y, S.month, d), d);
        h += "</div></div>";
      } else {
        h += '<div class="mx-year" role="grid" aria-label="' + y + '">';
        months.forEach(function (m) {
          h += '<div class="mx-row" role="row"><span class="mx-mlab" role="rowheader">' + MON[m].slice(0, 3) + "</span>";
          for (var dd = 1; dd <= 31; dd++) h += dd <= dim(y, m) ? cell(dayOf(y, m, dd), dd) : '<span class="mx-pad" aria-hidden="true"></span>';
          h += "</div>";
          if (o.afterMonth) h += o.afterMonth(y, m) || "";
        });
        h += "</div>";
      }
      box.innerHTML = h; fit();
      var f = S.focus && box.querySelector('[data-day="' + S.focus + '"]'); if (f) f.tabIndex = 0; else { var first = box.querySelector('[data-day="' + S.today + '"]') || box.querySelector("[data-day]"); if (first) first.tabIndex = 0; }
    }
    /* the 12 rows share the height left on screen (o.fit returns what must stay free under the grid) */
    function fit() {
      if (!o.fit || S.narrow) { box.style.removeProperty("--mx-h"); return; }
      var yr = box.querySelector(".mx-year"); if (!yr) return;
      var top = yr.getBoundingClientRect().top + ((document.scrollingElement || document.documentElement).scrollTop || 0), gap = 9;
      var hgt = Math.floor((window.innerHeight - top - o.fit() - 11 * gap) / 12);
      box.style.setProperty("--mx-h", Math.max(18, Math.min(52, hgt)) + "px");
    }
    var onWin = function () { if (S.data) fit(); }; window.addEventListener("resize", onWin);
    function foldSkills(h) { h = h || {}; if (!h.skills) return h; var o2 = Object.assign({}, h); o2.work = (o2.work || 0) + o2.skills; delete o2.skills; return o2; }   // Skills is parked: its hours count as Work
    function cell(day, n) {
      var st = cellStyle(day), info = S.data.days[day], isT = day === S.today;
      return '<button type="button" role="gridcell" tabindex="-1" class="mx-d ' + st.cls + (isT ? " today" : "") + '" data-day="' + day + '"' + (st.style ? ' style="' + st.style + '"' : "") + ' aria-label="' + esc(label(day)) + '">' + (S.layer === "all" && info && !info.future ? strips(info) : "") + (st.inner || "") + (S.narrow ? '<span class="mx-dn">' + n + "</span>" : "") + "</button>";
    }
    function showTip(b) {
      tip.textContent = b.getAttribute("aria-label"); tip.hidden = false;
      var r = b.getBoundingClientRect(), hr = el.getBoundingClientRect(), x = r.left - hr.left + r.width / 2, w = tip.offsetWidth;
      tip.style.left = Math.max(4, Math.min(hr.width - w - 4, x - w / 2)) + "px"; tip.style.top = (r.top - hr.top - tip.offsetHeight - 8) + "px";
    }
    el.addEventListener("pointerover", function (e) { var b = e.target.closest("[data-day]"); if (b) showTip(b); });
    el.addEventListener("pointerout", function (e) { if (e.target.closest("[data-day]")) tip.hidden = true; });
    el.addEventListener("focusin", function (e) { var b = e.target.closest("[data-day]"); if (b) { S.focus = b.dataset.day; showTip(b); } });
    el.addEventListener("focusout", function () { tip.hidden = true; });
    el.addEventListener("click", function (e) {
      var mm = e.target.closest("[data-mm]"); if (mm) { S.month = (S.month + +mm.dataset.mm + 12) % 12; if (o.onMonthWrap && ((S.month === 0 && +mm.dataset.mm > 0) || (S.month === 11 && +mm.dataset.mm < 0))) o.onMonthWrap(+mm.dataset.mm); else render(); return; }
      var b = e.target.closest("[data-day]"); if (b && o.onDay) o.onDay(b.dataset.day);
    });
    el.addEventListener("keydown", function (e) {
      var b = e.target.closest("[data-day]"); if (!b) return;
      var d = new Date(b.dataset.day + "T12:00:00Z"), step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: S.narrow ? -7 : null, ArrowDown: S.narrow ? 7 : null }[e.key];
      if (e.key === "ArrowUp" && !S.narrow) { d.setUTCMonth(d.getUTCMonth() - 1); }
      else if (e.key === "ArrowDown" && !S.narrow) { d.setUTCMonth(d.getUTCMonth() + 1); }
      else if (step) d.setUTCDate(d.getUTCDate() + step);
      else if (e.key === "Home") d = new Date(Date.UTC(S.year, 0, 1, 12));
      else if (e.key === "End") d = new Date(Date.UTC(S.year, 11, 31, 12));
      else return;
      e.preventDefault();
      var nd = d.toISOString().slice(0, 10); if (+nd.slice(0, 4) !== S.year) return;
      if (S.narrow && +nd.slice(5, 7) - 1 !== S.month) { S.month = +nd.slice(5, 7) - 1; S.focus = nd; render(); }
      var nb = box.querySelector('[data-day="' + nd + '"]'); if (nb) { b.tabIndex = -1; nb.tabIndex = 0; nb.focus(); }
    });
    // swipe between months on a phone
    var sx = null; el.addEventListener("pointerdown", function (e) { if (S.narrow) sx = e.clientX; });
    el.addEventListener("pointerup", function (e) { if (S.narrow && sx != null && Math.abs(e.clientX - sx) > 60) { S.month = (S.month + (e.clientX < sx ? 1 : -1) + 12) % 12; render(); } sx = null; });
    var ro = window.ResizeObserver ? new ResizeObserver(function () { if (S.data && (el.clientWidth < 620) !== S.narrow) render(); }) : null; if (ro) ro.observe(el);
    return {
      set: function (p) { if (p.data) S.data = p.data; if (p.year) S.year = p.year; if (p.layer) S.layer = p.layer; if (p.month != null) S.month = p.month; render(); },
      state: function () { return { year: S.year, layer: S.layer, month: S.month, narrow: S.narrow }; },
      refit: fit, destroy: function () { window.removeEventListener("resize", onWin); if (ro) ro.disconnect(); el.innerHTML = ""; }
    };
  };
})();
